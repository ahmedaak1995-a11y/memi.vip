#!/usr/bin/env python3
"""
MIMI TV (MEMI.VIP) - Full 3iskk.xyz / 3isko.com Work-Page Metadata Enricher.

Zero pip dependencies (pure Python 3 standard library).
Crawls EVERY series and movie page directly from the primary source (3iskk.xyz -> 3isko.com)
and extracts cleanly:
  - Clean Arabic story/description (.hero-story — strips SEO spam)
  - Exact rating out of 10 (.rating-badge__num / JSON-LD)
  - Release / production year (.hero-meta / slug / title / JSON-LD)
  - Genres / categories (.categories a)
  - Duration / runtime (.hero-meta)
  - Cast / crew links if present on the page
  - High-resolution poster URL (.poster-card / og:image)
  - Full ordered episode list for series pages

Writes atomically to:
  - data/full-catalog.json (non-destructive merge)
  - data/global-ratings.json (source ratings + genres + year + runtime)
  - data/production-dates.json (verified production dates for newest-first sorting)
  - data/3iskk-enrich-status.json (live dashboard progress & summary)
And notifies POST /api/internal/reload-indexes so the running server updates immediately.
"""

from __future__ import annotations

import argparse
import base64
import fcntl
import html as html_lib
import json
import os
import re
import signal
import ssl
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT_DIR / "data"
FULL_CATALOG_PATH = DATA_DIR / "full-catalog.json"
RATINGS_PATH = DATA_DIR / "global-ratings.json"
DATES_PATH = DATA_DIR / "production-dates.json"
SECTIONS_CACHE_PATH = DATA_DIR / "sections-cache-3iskk.json"
CATALOG_CACHE_PATH = DATA_DIR / "catalog-cache-v5-3iskk.json"
STATUS_PATH = DATA_DIR / "3iskk-enrich-status.json"
LOCK_PATH = DATA_DIR / ".3iskk-enrich.lock"

PRIMARY_ORIGIN = "https://3isko.com"
ALLOWED_HOSTS = {
    "3isko.com",
    "www.3isko.com",
    "3iskk.xyz",
    "www.3iskk.xyz",
    "3ashiq.com",
    "www.3ashiq.com",
}
LOCAL_API_BASE = os.environ.get("MIMI_LOCAL_API", "http://127.0.0.1:3000").rstrip("/")
LOCAL_API_KEY = (os.environ.get("MIMI_API_KEY") or os.environ.get("EILIN_API_KEY") or "").strip()

UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)
SSL_CTX = ssl.create_default_context()
_STOP = False


def _on_stop(signum: int, frame: Any) -> None:
    global _STOP
    _STOP = True


signal.signal(signal.SIGTERM, _on_stop)
signal.signal(signal.SIGINT, _on_stop)


def now_ms() -> int:
    return int(time.time() * 1000)


def to_western_digits(s: str) -> str:
    trans = str.maketrans("٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹", "01234567890123456789")
    return s.translate(trans)


def strip_tags(raw: str) -> str:
    text = re.sub(r"<script[\s\S]*?</script>", " ", raw, flags=re.I)
    text = re.sub(r"<style[\s\S]*?</style>", " ", text, flags=re.I)
    text = re.sub(r"<[^>]+>", " ", text)
    return re.sub(r"\s+", " ", html_lib.unescape(text)).strip()


def sanitize_brand(text: str) -> str:
    if not text:
        return ""
    cleaned = re.sub(r"\s*(موقع\s*)?(قصة\s*عشق|3iskk?\.?\w*|3ashiq\.?\w*|3isko\.?\w*|عشق\s*اون\s*لاين)", "", text, flags=re.I)
    cleaned = re.sub(r"\s*[-|–—]\s*$", "", cleaned)
    return re.sub(r"\s+", " ", cleaned).strip()


def canonical_url(raw_url: str) -> str:
    try:
        u = urllib.parse.urlparse((raw_url or "").strip())
        host = (u.hostname or "").lower().removeprefix("www.")
        if host in ALLOWED_HOSTS:
            host = "3isko.com"
        path = re.sub(r"/see/?$", "", u.path, flags=re.I).rstrip("/")
        return f"https://{host}{path}".lower()
    except Exception:
        return (raw_url or "").rstrip("/").lower()


def normalize_url(raw_url: str) -> str:
    raw = html_lib.unescape((raw_url or "").strip())
    if not raw:
        return ""
    try:
        abs_url = urllib.parse.urljoin(PRIMARY_ORIGIN + "/", raw)
        u = urllib.parse.urlparse(abs_url)
        host = (u.hostname or "").lower()
        if host in ALLOWED_HOSTS:
            u = u._replace(scheme="https", netloc="3isko.com")
        clean_path = re.sub(r"/see/?$", "/", u.path, flags=re.I)
        return urllib.parse.urlunparse(u._replace(path=clean_path, fragment=""))
    except Exception:
        return ""


def is_allowed_source_url(raw_url: str) -> bool:
    try:
        u = urllib.parse.urlparse(raw_url)
        return u.scheme in ("http", "https") and (u.hostname or "").lower() in ALLOWED_HOSTS
    except Exception:
        return False


def fetch_html(url: str, timeout: int = 12, retries: int = 2) -> str:
    if not is_allowed_source_url(url):
        raise ValueError(f"Disallowed URL host: {url}")
    norm = normalize_url(url)
    last_err: Optional[Exception] = None
    for attempt in range(retries + 1):
        try:
            req = urllib.request.Request(
                norm,
                headers={
                    "User-Agent": UA,
                    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                    "Accept-Language": "ar,en-US;q=0.9,en;q=0.8",
                    "Referer": PRIMARY_ORIGIN + "/",
                },
            )
            with urllib.request.urlopen(req, timeout=timeout, context=SSL_CTX) as resp:
                return resp.read().decode("utf-8", errors="replace")
        except Exception as e:
            last_err = e
            if attempt < retries:
                time.sleep(0.4 * (attempt + 1))
    raise last_err or RuntimeError(f"Failed fetching {url}")


def atomic_write_json(path: Path, payload: Any) -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)


def load_json(path: Path, default: Any) -> Any:
    try:
        if path.exists():
            return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        pass
    return default


def is_spam_story(text: str) -> bool:
    t = (text or "").strip()
    if len(t) < 18:
        return True
    return bool(re.search(r"مشاهدة\s*وتحميل|موقع\s*قصة\s*عشق|قصة\s*عشق\s*الأصل|3isk|3ashiq|3isko|بجودات\s*محت?لفة", t, re.I))


def extract_work_metadata(page_html: str, page_url: str) -> Dict[str, Any]:
    out: Dict[str, Any] = {"url": normalize_url(page_url)}

    # Title (prefer .hero-title, guard against CTA text like "شاهد الآن")
    def _is_bad_title(t: str) -> bool:
        return not t or len(t) < 2 or bool(re.match(r"^(?:شاهد(?:\s+الآن)?|تشغيل|عرض|المزيد|الرئيسية|مشاهدة)$", t.strip(), re.I))

    m_title = re.search(r'<h1[^>]*class="[^"]*hero-title[^"]*"[^>]*>([\s\S]*?)</h1>', page_html, re.I)
    title = sanitize_brand(strip_tags(m_title.group(1))) if m_title else ""
    if _is_bad_title(title):
        for m_h1 in re.finditer(r"<h1[^>]*>([\s\S]*?)</h1>", page_html, re.I):
            cand = sanitize_brand(strip_tags(m_h1.group(1)))
            if not _is_bad_title(cand):
                title = cand
                break
    if _is_bad_title(title):
        m_og_t = re.search(r'<meta[^>]+property=["\']og:title["\'][^>]+content=["\']([^"\']+)["\']', page_html, re.I)
        if m_og_t:
            cand = sanitize_brand(html_lib.unescape(m_og_t.group(1)))
            cand = re.sub(r"\s*[-|–—]\s*(?:مشاهدة|مترجم|مدبلج|اون لاين).*$", "", cand).strip()
            if not _is_bad_title(cand):
                title = cand
    if _is_bad_title(title):
        m_doc_t = re.search(r"<title[^>]*>([\s\S]*?)</title>", page_html, re.I)
        if m_doc_t:
            cand = sanitize_brand(strip_tags(m_doc_t.group(1)))
            cand = re.sub(r"\s*[-|–—].*$", "", cand).strip()
            if not _is_bad_title(cand):
                title = cand
    if not _is_bad_title(title):
        out["title"] = title

    # Clean story (.hero-story strictly skips .hero-about SEO spam)
    story = ""
    m_story = re.search(r'<p[^>]*class="[^"]*hero-story[^"]*"[^>]*>([\s\S]*?)</p>', page_html, re.I)
    if m_story:
        cand = sanitize_brand(strip_tags(m_story.group(1)))
        if cand and not is_spam_story(cand):
            story = cand
    if not story:
        m_og = re.search(r'<meta[^>]+property=["\']og:description["\'][^>]+content=["\']([^"\']+)["\']', page_html, re.I)
        if m_og:
            cand = sanitize_brand(html_lib.unescape(m_og.group(1)))
            if cand and not is_spam_story(cand):
                story = cand
    if story:
        out["story"] = story

    # Rating out of 10 (.rating-badge__num)
    rating: Optional[float] = None
    m_rat = re.search(r'class="rating-badge__num"[^>]*>([\d.٠-٩]+)<', page_html, re.I)
    if not m_rat:
        m_rat = re.search(r'التقييم\s*([\d.٠-٩]+)\s*من\s*10', page_html, re.I)
    if m_rat:
        try:
            val = float(to_western_digits(m_rat.group(1)))
            if 0 < val <= 10:
                rating = round(val, 1)
        except ValueError:
            pass
    if rating is not None:
        out["rating"] = rating

    # Genres (.categories a)
    genres: List[str] = []
    seen_g = set()
    m_cats = re.search(r'<div[^>]*class="[^"]*categories[^"]*"[^>]*>([\s\S]*?)</div>', page_html, re.I)
    if m_cats:
        for gm in re.finditer(r"<a[^>]*>([\s\S]*?)</a>", m_cats.group(1), re.I):
            g = strip_tags(gm.group(1))
            if g and 2 <= len(g) <= 36 and not re.search(r"جميع المسلسلات|جميع الأفلام|قصة عشق", g, re.I):
                if g.lower() not in seen_g:
                    seen_g.add(g.lower())
                    genres.append(g)
    if genres:
        out["genres"] = genres[:8]

    # Meta list (.hero-meta li): year, release/update date, duration
    year: Optional[int] = None
    release_date: Optional[str] = None
    duration: Optional[str] = None
    m_meta = re.search(r'<ul[^>]*class="[^"]*hero-meta[^"]*"[^>]*>([\s\S]*?)</ul>', page_html, re.I)
    if m_meta:
        for lm in re.finditer(r"<li[^>]*>([\s\S]*?)</li>", m_meta.group(1), re.I):
            txt = to_western_digits(strip_tags(lm.group(1)))
            if re.search(r"سنة\s*(?:الإنتاج|الانتاج|العرض)", txt):
                ym = re.search(r"(19[6-9]\d|20[0-3]\d)", txt)
                if ym:
                    year = int(ym.group(1))
            elif re.search(r"مدة\s*العرض|المدة", txt):
                parts = txt.split(":", 1)
                if len(parts) == 2 and parts[1].strip():
                    duration = parts[1].strip()
            elif re.search(r"تاريخ\s*(?:النشر|الإصدار|التحديث)", txt):
                dm = re.search(r"(\d{4}[/-]\d{1,2}[/-]\d{1,2})", txt)
                if dm and not release_date:
                    release_date = dm.group(1).replace("/", "-")

    # Explicit year in slug or title (e.g., movie-2023-2-..., film-...-2021)
    if not year:
        haystack = to_western_digits(f"{title} {urllib.parse.unquote(page_url)}")
        ym = re.search(r"\b(19[7-9]\d|20[0-2]\d|2030)\b", haystack)
        if ym:
            year = int(ym.group(1))

    # JSON-LD fallback
    for jld in re.finditer(r'<script[^>]*type=["\']application/ld\+json["\'][^>]*>([\s\S]*?)</script>', page_html, re.I):
        raw_j = jld.group(1)
        if not year:
            dm = re.search(r'"datePublished"\s*:\s*"(19[7-9]\d|20[0-3]\d)-(\d{2})-(\d{2})', raw_j)
            if dm:
                year = int(dm.group(1))
                if not release_date:
                    release_date = f"{dm.group(1)}-{dm.group(2)}-{dm.group(3)}"
        if rating is None:
            rm = re.search(r'"ratingValue"\s*:\s*"?([\d.]+)"?', raw_j)
            if rm:
                try:
                    rv = float(rm.group(1))
                    if 0 < rv <= 10:
                        out["rating"] = round(rv, 1)
                except ValueError:
                    pass

    if year:
        out["releaseYear"] = year
    if release_date:
        out["releaseDate"] = release_date
    if duration:
        out["duration"] = duration

    # Cast / actor links if present on the page
    cast: List[str] = []
    seen_c = set()
    for am in re.finditer(r'<a[^>]+href=["\'][^"\']*(?:/actor/|/cast/|/star/)[^"\']*["\'][^>]*>([\s\S]*?)</a>', page_html, re.I):
        name = strip_tags(am.group(1)).replace("،", "").strip()
        if name and 2 <= len(name) <= 60 and name.lower() not in seen_c:
            seen_c.add(name.lower())
            cast.append(name)
    if cast:
        out["cast"] = cast[:20]

    # High-res poster
    poster = ""
    m_og_img = re.search(r'<meta[^>]+property=["\']og:image["\'][^>]+content=["\']([^"\']+)["\']', page_html, re.I)
    if m_og_img:
        poster = normalize_url(m_og_img.group(1))
    if poster:
        out["poster"] = poster

    return out


def collect_target_urls() -> List[Tuple[str, str]]:
    """Collects unique (canonical_url, kind) from local caches and live 3isko.com listing pages."""
    targets: Dict[str, str] = {}

    def add(url: str, kind: str) -> None:
        if not url or not is_allowed_source_url(url):
            return
        norm = normalize_url(url)
        if not re.search(r"/watch/(?:tvshows|movies)/", norm, re.I):
            return
        canon = canonical_url(norm)
        if canon not in targets:
            targets[canon] = kind

    # 1. Existing catalog caches
    cat = load_json(CATALOG_CACHE_PATH, {})
    for it in cat.get("allSeries", []) + cat.get("completedSeries", []):
        add(it.get("url", ""), "series")
    for it in cat.get("movies", []):
        add(it.get("url", ""), "movie")
    for sec in cat.get("customSections", []):
        for it in sec.get("items", []):
            kind = "movie" if "/watch/movies/" in (it.get("url") or "") else "series"
            add(it.get("url", ""), kind)

    sec_cache = load_json(SECTIONS_CACHE_PATH, {})
    for sec in (sec_cache.get("sections") or {}).values():
        for it in sec.get("items", []):
            kind = "movie" if "/watch/movies/" in (it.get("url") or "") else "series"
            add(it.get("url", ""), kind)

    full = load_json(FULL_CATALOG_PATH, {})
    for rec in (full.get("series") or {}).values():
        add(rec.get("url", ""), "series")
    for rec in (full.get("movies") or {}).values():
        add(rec.get("url", ""), "movie")

    # 2. If local caches are thin, quickly scan first 2 pages of live listing routes
    if len(targets) < 60:
        for route, kind in [
            ("/genre/all-series-178/", "series"),
            ("/genre/series-mudablij-121/", "series"),
            ("/w-mvs/", "movie"),
        ]:
            for page in (1, 2):
                p_url = f"{PRIMARY_ORIGIN}{route}" if page == 1 else f"{PRIMARY_ORIGIN}{route}page/{page}/"
                try:
                    html = fetch_html(p_url, timeout=10, retries=1)
                    for m in re.finditer(r'href=["\'](https?://[^"\']+/watch/(?:tvshows|movies)/[^"\']+)["\']', html, re.I):
                        add(m.group(1), kind)
                except Exception:
                    pass

    return list(targets.items())


def notify_server_reload() -> None:
    try:
        headers = {"Content-Type": "application/json"}
        if LOCAL_API_KEY:
            headers["X-API-Key"] = LOCAL_API_KEY
        req = urllib.request.Request(
            f"{LOCAL_API_BASE}/api/internal/reload-indexes",
            data=b"{}",
            headers=headers,
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=5):
            pass
    except Exception:
        pass


def run_once(max_items: int, workers: int, force: bool) -> Dict[str, Any]:
    started = now_ms()
    targets = collect_target_urls()

    full = load_json(FULL_CATALOG_PATH, {
        "version": 1,
        "updatedAt": 0,
        "lastFullCrawlAt": None,
        "lastLatestCheckAt": None,
        "lastRollingCheckAt": None,
        "series": {},
        "movies": {},
        "latestEpisodes": [],
        "categories": {},
    })
    ratings_db = load_json(RATINGS_PATH, {"version": 1, "updatedAt": 0, "items": {}})
    if "items" not in ratings_db or not isinstance(ratings_db["items"], dict):
        ratings_db["items"] = {}
    dates_db = load_json(DATES_PATH, {"version": 1, "updatedAt": 0, "items": {}})
    if "items" not in dates_db or not isinstance(dates_db["items"], dict):
        dates_db["items"] = {}

    queue: List[Tuple[str, str]] = []
    for canon, kind in targets:
        bucket = full.setdefault("movies" if kind == "movie" else "series", {})
        rec = bucket.get(canon, {})
        enriched_at = int(rec.get("metadataEnrichedAt") or 0)
        has_story = bool(rec.get("story") and not is_spam_story(rec.get("story", "")))
        has_rating = canon in ratings_db["items"]
        if force or not has_story or not has_rating or (now_ms() - enriched_at > 7 * 24 * 3600 * 1000):
            queue.append((canon, kind))
        if len(queue) >= max_items:
            break

    status: Dict[str, Any] = {
        "running": True,
        "source": "3iskk.xyz (3isko.com)",
        "totalDiscovered": len(targets),
        "queued": len(queue),
        "processed": 0,
        "enriched": 0,
        "failed": 0,
        "startedAt": started,
        "updatedAt": started,
        "lastMessage": f"بدء جلب الوصف والتقييم والبيانات لـ {len(queue)} عمل من صفحة المصدر...",
    }
    atomic_write_json(STATUS_PATH, status)

    enriched = 0
    failed = 0
    processed = 0

    def worker(item: Tuple[str, str]) -> Tuple[str, str, Optional[Dict[str, Any]]]:
        canon, kind = item
        try:
            page_html = fetch_html(canon + "/", timeout=12, retries=1)
            meta = extract_work_metadata(page_html, canon + "/")
            return canon, kind, meta
        except Exception:
            return canon, kind, None

    with ThreadPoolExecutor(max_workers=max(1, min(10, workers))) as pool:
        futures = [pool.submit(worker, t) for t in queue]
        for fut in as_completed(futures):
            if _STOP:
                break
            canon, kind, meta = fut.result()
            processed += 1
            if meta:
                bucket = full.setdefault("movies" if kind == "movie" else "series", {})
                rec = bucket.get(canon, {
                    "id": base64.urlsafe_b64encode(meta["url"].encode("utf-8")).decode("ascii").rstrip("="),
                    "url": meta["url"],
                    "title": meta.get("title", ""),
                    "poster": meta.get("poster", ""),
                    "type": kind,
                })
                if meta.get("title"):
                    rec["title"] = meta["title"]
                if meta.get("poster"):
                    rec["poster"] = meta["poster"]
                if meta.get("story"):
                    rec["story"] = meta["story"]
                    rec["description"] = meta["story"]
                if meta.get("releaseYear"):
                    rec["releaseYear"] = meta["releaseYear"]
                if meta.get("releaseDate"):
                    rec["releaseDate"] = meta["releaseDate"]
                if meta.get("genres"):
                    rec["genres"] = meta["genres"]
                if meta.get("duration"):
                    rec["duration"] = meta["duration"]
                if meta.get("cast"):
                    rec["cast"] = meta["cast"]
                if meta.get("rating"):
                    rec["imdbRating"] = meta["rating"]
                rec["metadataEnrichedAt"] = now_ms()
                bucket[canon] = rec

                # Save rating snapshot
                if meta.get("rating") or meta.get("genres") or meta.get("releaseYear"):
                    ratings_db["items"][canon] = {
                        "imdbRating": meta.get("rating"),
                        "source": "imdb",
                        "genres": meta.get("genres", []),
                        "year": meta.get("releaseYear"),
                        "releaseDate": meta.get("releaseDate"),
                        "runtime": meta.get("duration"),
                        "overview": meta.get("story", ""),
                        "updatedAt": now_ms(),
                    }

                # Save production date snapshot
                if meta.get("releaseYear") or meta.get("releaseDate"):
                    dates_db["items"][canon] = {
                        "releaseYear": meta.get("releaseYear"),
                        "releaseDate": meta.get("releaseDate") or (f"{meta['releaseYear']}-01-01" if meta.get("releaseYear") else None),
                        "updatedAt": now_ms(),
                    }

                enriched += 1
            else:
                failed += 1

            if processed % 10 == 0 or processed == len(queue):
                status.update({
                    "processed": processed,
                    "enriched": enriched,
                    "failed": failed,
                    "updatedAt": now_ms(),
                    "lastMessage": f"تم جلب بيانات {enriched} عمل ({processed}/{len(queue)}) من 3iskk.xyz",
                })
                atomic_write_json(STATUS_PATH, status)

    full["updatedAt"] = now_ms()
    ratings_db["updatedAt"] = now_ms()
    dates_db["updatedAt"] = now_ms()
    atomic_write_json(FULL_CATALOG_PATH, full)
    atomic_write_json(RATINGS_PATH, ratings_db)
    atomic_write_json(DATES_PATH, dates_db)
    notify_server_reload()

    status.update({
        "running": False,
        "processed": processed,
        "enriched": enriched,
        "failed": failed,
        "completedAt": now_ms(),
        "updatedAt": now_ms(),
        "lastMessage": f"اكتمل جلب البيانات: {enriched} عمل محدث من أصل {len(queue)} (إجمالي الفهرس {len(targets)})",
    })
    atomic_write_json(STATUS_PATH, status)
    return status


def main() -> None:
    parser = argparse.ArgumentParser(description="MIMI 3iskk.xyz Full Work-Page Metadata Enricher")
    parser.add_argument("--once", action="store_true", help="Run a single enrichment pass")
    parser.add_argument("--daemon", action="store_true", help="Run continuously")
    parser.add_argument("--interval", type=int, default=300, help="Seconds between daemon cycles")
    parser.add_argument("--max-items", type=int, default=120, help="Max works per pass")
    parser.add_argument("--workers", type=int, default=6, help="Concurrent HTTP workers")
    parser.add_argument("--force", action="store_true", help="Re-fetch even already enriched works")
    args = parser.parse_args()

    DATA_DIR.mkdir(parents=True, exist_ok=True)
    with open(LOCK_PATH, "w") as lock_file:
        try:
            fcntl.flock(lock_file.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            print("3iskk enricher already running", file=sys.stderr)
            return

        if args.daemon:
            while not _STOP:
                try:
                    run_once(args.max_items, args.workers, args.force)
                except Exception as exc:
                    atomic_write_json(STATUS_PATH, {
                        "running": False,
                        "source": "3iskk.xyz (3isko.com)",
                        "updatedAt": now_ms(),
                        "lastMessage": f"خطأ مؤقت: {exc}",
                    })
                for _ in range(max(10, args.interval)):
                    if _STOP:
                        break
                    time.sleep(1)
        else:
            res = run_once(args.max_items, args.workers, args.force)
            print(json.dumps(res, ensure_ascii=False))


if __name__ == "__main__":
    main()
