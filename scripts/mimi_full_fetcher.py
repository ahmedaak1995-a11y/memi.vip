#!/usr/bin/env python3
"""
MIMI TV - Autonomous Full Content Fetcher & Auto Episode Updater (Python 3 Stdlib).

Features:
- Zero pip dependencies (pure Python 3 standard library).
- Strict URL host allowlist & private/loopback IP protection before fetching upstream.
- Retries with exponential backoff, proper browser headers, and timeout guards.
- Non-destructive canonical merge into data/full-catalog.json (never deletes existing
  stories, cast, ratings, or episodes).
- Atomic writes strictly inside data/ (temp file + fsync + os.replace).
- Single-instance lock via fcntl so concurrent runs never corrupt JSON stores.
- Enters new & stale series pages to fetch ALL episodes & seasons sorted cleanly.
- Pings POST /api/internal/reload-indexes (with optional X-API-Key) so Node + SSE +
  Android Mobile/Tablet/TV apps update live immediately after new content arrives.
- Runs every 60 seconds in --daemon mode or once with --once.
"""

from __future__ import annotations

import argparse
import base64
import fcntl
import html as html_lib
import ipaddress
import json
import os
import re
import signal
import socket
import ssl
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT_DIR / "data"
FULL_CATALOG_PATH = DATA_DIR / "full-catalog.json"
STATUS_PATH = DATA_DIR / "python-full-sync-status.json"
LOCK_PATH = DATA_DIR / ".python-full-sync.lock"

SOURCE_ORIGIN = "https://shooflive.vip"
ALLOWED_UPSTREAM_HOSTS = {"shooflive.vip", "www.shooflive.vip"}
LOCAL_API_BASE = os.environ.get("MIMI_LOCAL_API", "http://127.0.0.1:3000").rstrip("/")
LOCAL_API_KEY = (os.environ.get("MIMI_API_KEY") or os.environ.get("EILIN_API_KEY") or "").strip()

USER_AGENT = (
    "Mozilla/5.0 (Linux; Android 14; Mobile) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"
)
SSL_CTX = ssl.create_default_context()

_STOP_REQUESTED = False


def _handle_stop(signum: int, frame: Any) -> None:
    global _STOP_REQUESTED
    _STOP_REQUESTED = True


signal.signal(signal.SIGTERM, _handle_stop)
signal.signal(signal.SIGINT, _handle_stop)


def now_ms() -> int:
    return int(time.time() * 1000)


def encode_url_id(raw_url: str) -> str:
    return base64.urlsafe_b64encode(raw_url.encode("utf-8")).decode("ascii").rstrip("=")


def normalize_url(raw_url: str) -> str:
    raw = html_lib.unescape((raw_url or "").strip())
    if not raw:
        return ""
    if raw.startswith("//"):
        raw = "https:" + raw
    elif raw.startswith("/"):
        raw = SOURCE_ORIGIN + raw
    parsed = urllib.parse.urlparse(raw)
    if parsed.scheme not in ("http", "https"):
        return ""
    host = (parsed.hostname or "").lower()
    if host not in ALLOWED_UPSTREAM_HOSTS:
        return ""
    path = parsed.path or "/"
    if not path.endswith("/"):
        path += "/"
    return urllib.parse.urlunparse(("https", "shooflive.vip", path, "", "", ""))


def is_safe_upstream_url(raw_url: str) -> bool:
    try:
        parsed = urllib.parse.urlparse(raw_url)
        if parsed.scheme not in ("http", "https"):
            return False
        host = (parsed.hostname or "").lower()
        if host not in ALLOWED_UPSTREAM_HOSTS:
            return False
        for info in socket.getaddrinfo(host, 443, proto=socket.IPPROTO_TCP):
            ip_str = info[4][0]
            ip = ipaddress.ip_address(ip_str)
            if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_multicast:
                return False
        return True
    except Exception:
        return False


def safe_resolve_data_path(target: Path) -> Path:
    resolved_root = DATA_DIR.resolve()
    resolved_target = target.resolve()
    if resolved_root not in resolved_target.parents and resolved_target != resolved_root:
        raise ValueError(f"Refusing path outside data/: {target}")
    return resolved_target


def atomic_write_json(target: Path, payload: Any) -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    safe_target = safe_resolve_data_path(target)
    tmp_path = safe_target.with_name(f".{safe_target.name}.{os.getpid()}.tmp")
    data = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    with open(tmp_path, "w", encoding="utf-8") as fh:
        fh.write(data)
        fh.flush()
        os.fsync(fh.fileno())
    os.replace(tmp_path, safe_target)


def load_catalog() -> Dict[str, Any]:
    if FULL_CATALOG_PATH.exists():
        try:
            with open(FULL_CATALOG_PATH, "r", encoding="utf-8") as fh:
                data = json.load(fh)
            if isinstance(data, dict):
                data.setdefault("version", 2)
                data.setdefault("series", {})
                data.setdefault("movies", {})
                data.setdefault("latestEpisodes", [])
                data.setdefault("categories", {})
                return data
        except Exception:
            pass
    return {
        "version": 2,
        "updatedAt": now_ms(),
        "lastFullCrawlAt": None,
        "lastLatestCheckAt": None,
        "lastRollingCheckAt": None,
        "series": {},
        "movies": {},
        "latestEpisodes": [],
        "categories": {},
    }


def fetch_html(url: str, timeout: int = 16, retries: int = 2) -> str:
    if not is_safe_upstream_url(url):
        raise ValueError(f"Blocked non-allowlisted URL: {url}")
    last_err: Optional[Exception] = None
    for attempt in range(retries + 1):
        try:
            req = urllib.request.Request(
                url,
                headers={
                    "User-Agent": USER_AGENT,
                    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                    "Accept-Language": "ar,en-US;q=0.9,en;q=0.8",
                    "Referer": f"{SOURCE_ORIGIN}/",
                },
            )
            with urllib.request.urlopen(req, timeout=timeout, context=SSL_CTX) as resp:
                raw = resp.read(3_500_000)
                return raw.decode("utf-8", errors="ignore")
        except (urllib.error.URLError, TimeoutError, OSError) as err:
            last_err = err
            if attempt < retries:
                time.sleep(0.8 * (2 ** attempt))
    raise last_err or RuntimeError(f"Failed fetching {url}")


def strip_tags(text: str) -> str:
    cleaned = re.sub(r"<[^>]+>", " ", text or "")
    cleaned = html_lib.unescape(cleaned)
    return re.sub(r"\s+", " ", cleaned).strip()


def extract_ep_number(title: str, url: str = "") -> str:
    for pattern in (
        r"(?:الحلقة|حلقة|Episode|EP|Ep)\s*[:\-]?\s*(\d{1,4})",
        r"-(\d{1,4})-(?:مترجم|مترجمة|مدبلج)",
        r"/(\d{1,4})/?$",
    ):
        m = re.search(pattern, f"{title} {urllib.parse.unquote(url)}", re.IGNORECASE)
        if m:
            return str(int(m.group(1)))
    return ""


def extract_season_number(title: str, url: str = "") -> int:
    text = f"{title} {urllib.parse.unquote(url)}"
    m = re.search(r"(?:الموسم|موسم|Season)\s*[:\-]?\s*(\d{1,2})", text, re.IGNORECASE)
    if m:
        return max(1, min(30, int(m.group(1))))
    return 1


def extract_poster_from_block(block: str) -> str:
    for attr in ("data-src", "data-lazy-src", "data-original", "src"):
        m = re.search(rf'{attr}=["\']([^"\']+\.(?:webp|jpg|jpeg|png)(?:\?[^"\']*)?)["\']', block, re.IGNORECASE)
        if m:
            val = html_lib.unescape(m.group(1).strip())
            if val.startswith("//"):
                val = "https:" + val
            elif val.startswith("/"):
                val = SOURCE_ORIGIN + val
            if val.startswith(("http://", "https://")) and "logo" not in val.lower():
                return val
    return ""


def parse_listing_items(page_html: str) -> List[Dict[str, str]]:
    """Extracts canonical media cards (series, episodes, movies) from any listing HTML."""
    results: List[Dict[str, str]] = []
    seen: set[str] = set()

    # Capture anchor blocks referencing /series/, /tvshows/, /episode/, /movies/, /films/
    pattern = re.compile(
        r'<a\b[^>]*href=["\'](https?://(?:www\.)?shooflive\.vip/(?:series|tvshows|episode|episodes|movies|films)/[^"\'#?]+/?)["\'][^>]*>(.*?)</a>',
        re.IGNORECASE | re.DOTALL,
    )
    for match in pattern.finditer(page_html):
        href = normalize_url(match.group(1))
        if not href or href in seen:
            continue
        inner = match.group(2)
        title_attr = ""
        m_title = re.search(r'title=["\']([^"\']{2,180})["\']', match.group(0), re.IGNORECASE)
        if m_title:
            title_attr = strip_tags(m_title.group(1))
        alt_title = ""
        m_alt = re.search(r'alt=["\']([^"\']{2,180})["\']', inner, re.IGNORECASE)
        if m_alt:
            alt_title = strip_tags(m_alt.group(1))
        inner_text = strip_tags(inner)
        title = title_attr or alt_title or inner_text
        if not title or len(title) < 2:
            continue
        # Remove noisy watch prefixes
        title = re.sub(r"^(?:مشاهدة|تحميل)\s+", "", title).strip()
        if title in ("المزيد", "عرض الكل", "الرئيسية"):
            continue

        poster = extract_poster_from_block(inner)
        if not poster:
            # Look slightly around anchor for sibling img poster
            start = max(0, match.start() - 400)
            end = min(len(page_html), match.end() + 260)
            poster = extract_poster_from_block(page_html[start:end])

        lower_href = href.lower()
        if "/episode/" in lower_href:
            kind = "episode"
        elif "/movies/" in lower_href or "/films/" in lower_href:
            kind = "movie"
        elif "/series/" in lower_href or "/tvshows/" in lower_href:
            kind = "series"
        else:
            continue

        seen.add(href)
        results.append({
            "url": href,
            "title": title[:160],
            "poster": poster,
            "type": kind,
            "episodeNumber": extract_ep_number(title, href) if kind == "episode" else "",
        })
    return results


def parse_series_episodes(series_url: str, page_html: str, fallback_poster: str = "") -> Tuple[List[Dict[str, Any]], str]:
    episodes: List[Dict[str, Any]] = []
    seen: set[str] = set()
    story = ""

    m_desc = re.search(r'<meta\b[^>]*name=["\']description["\'][^>]*content=["\']([^"\']{20,600})["\']', page_html, re.IGNORECASE)
    if m_desc:
        story = strip_tags(m_desc.group(1))

    ep_pattern = re.compile(
        r'<a\b[^>]*href=["\'](https?://(?:www\.)?shooflive\.vip/episode/[^"\'#?]+/?)["\'][^>]*>(.*?)</a>',
        re.IGNORECASE | re.DOTALL,
    )
    for match in ep_pattern.finditer(page_html):
        ep_url = normalize_url(match.group(1))
        if not ep_url or ep_url in seen:
            continue
        inner = match.group(2)
        m_title = re.search(r'title=["\']([^"\']{2,180})["\']', match.group(0), re.IGNORECASE)
        title = strip_tags(m_title.group(1)) if m_title else strip_tags(inner)
        title = re.sub(r"^(?:مشاهدة|تحميل)\s+", "", title).strip()
        if not title:
            continue
        ep_num = extract_ep_number(title, ep_url)
        season = extract_season_number(title, ep_url)
        poster = extract_poster_from_block(inner) or fallback_poster
        seen.add(ep_url)
        episodes.append({
            "id": encode_url_id(ep_url),
            "title": title[:160],
            "url": ep_url,
            "poster": poster,
            "type": "episode",
            "episodeNumber": ep_num,
            "sourceName": "ميمي",
            "season": season,
            "seasonLabel": f"الموسم {season}",
        })

    def ep_sort_key(item: Dict[str, Any]) -> Tuple[int, int, str]:
        s = int(item.get("season") or 1)
        try:
            n = int(str(item.get("episodeNumber") or "0"))
        except ValueError:
            n = 0
        return (s, n, str(item.get("url") or ""))

    episodes.sort(key=ep_sort_key)
    return episodes, story


def notify_node_reload() -> bool:
    if not LOCAL_API_BASE.startswith(("http://127.0.0.1", "http://localhost")):
        return False
    url = f"{LOCAL_API_BASE}/api/internal/reload-indexes"
    headers = {"Content-Type": "application/json"}
    if LOCAL_API_KEY:
        headers["X-API-Key"] = LOCAL_API_KEY
    req = urllib.request.Request(url, data=b"{}", headers=headers, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=8) as resp:
            return 200 <= resp.status < 300
    except Exception:
        return False


def run_sync_cycle(max_pages: int = 3, max_series: int = 10, dry_run: bool = False) -> Dict[str, Any]:
    started_ms = now_ms()
    catalog = load_catalog()
    series_map: Dict[str, Dict[str, Any]] = catalog["series"]
    movies_map: Dict[str, Dict[str, Any]] = catalog["movies"]
    latest_list: List[Dict[str, Any]] = catalog["latestEpisodes"]

    stats: Dict[str, Any] = {
        "running": True,
        "startedAt": started_ms,
        "pagesScanned": 0,
        "seriesChecked": 0,
        "newSeries": 0,
        "newMovies": 0,
        "newEpisodes": 0,
        "errors": 0,
        "reloadedNode": False,
        "dryRun": dry_run,
    }

    target_urls: List[str] = [
        f"{SOURCE_ORIGIN}/",
        f"{SOURCE_ORIGIN}/episodes/",
        f"{SOURCE_ORIGIN}/tvshows/",
        f"{SOURCE_ORIGIN}/films/",
    ]
    for p in range(2, max(1, max_pages) + 1):
        target_urls.append(f"{SOURCE_ORIGIN}/episodes/page/{p}/")
        target_urls.append(f"{SOURCE_ORIGIN}/tvshows/page/{p}/")

    existing_latest_urls = {normalize_url(str(x.get("url", ""))) for x in latest_list if isinstance(x, dict)}
    new_latest_front: List[Dict[str, Any]] = []
    discovered_series_to_check: List[str] = []
    changed = False

    for list_url in target_urls:
        if _STOP_REQUESTED:
            break
        try:
            page_html = fetch_html(list_url, timeout=14, retries=1)
            stats["pagesScanned"] += 1
            items = parse_listing_items(page_html)
            for item in items:
                u = item["url"]
                kind = item["type"]
                if kind == "movie":
                    if u not in movies_map:
                        movies_map[u] = {
                            "id": encode_url_id(u),
                            "title": item["title"],
                            "url": u,
                            "poster": item["poster"],
                            "type": "movie",
                            "sourceName": "ميمي",
                        }
                        stats["newMovies"] += 1
                        changed = True
                elif kind == "series":
                    if u not in series_map:
                        series_map[u] = {
                            "url": u,
                            "title": item["title"],
                            "poster": item["poster"],
                            "story": "",
                            "cast": [],
                            "castLinks": [],
                            "episodes": [],
                            "seasons": [],
                            "episodeCount": 0,
                            "lastEpisodeNumber": "",
                            "lastEpisodeUrl": "",
                            "categoryIds": [],
                            "discoveredAt": now_ms(),
                            "episodesFetchedAt": 0,
                            "lastCheckedAt": 0,
                        }
                        stats["newSeries"] += 1
                        changed = True
                        discovered_series_to_check.append(u)
                    elif not series_map[u].get("poster") and item["poster"]:
                        series_map[u]["poster"] = item["poster"]
                        changed = True
                elif kind == "episode":
                    if u not in existing_latest_urls:
                        entry = {
                            "id": encode_url_id(u),
                            "title": item["title"],
                            "url": u,
                            "poster": item["poster"],
                            "type": "episode",
                            "episodeNumber": item["episodeNumber"],
                            "sourceName": "ميمي",
                        }
                        new_latest_front.append(entry)
                        existing_latest_urls.add(u)
                        stats["newEpisodes"] += 1
                        changed = True
        except Exception:
            stats["errors"] += 1

    if new_latest_front:
        catalog["latestEpisodes"] = (new_latest_front + latest_list)[:240]

    # Pick series with missing episodes OR oldest lastCheckedAt for rolling full episode sync
    stale_candidates = sorted(
        series_map.keys(),
        key=lambda k: (
            0 if not series_map[k].get("episodes") else 1,
            int(series_map[k].get("lastCheckedAt") or 0),
        ),
    )
    check_queue: List[str] = []
    for s_url in discovered_series_to_check + stale_candidates:
        if s_url not in check_queue:
            check_queue.append(s_url)
        if len(check_queue) >= max_series:
            break

    for s_url in check_queue:
        if _STOP_REQUESTED:
            break
        rec = series_map.get(s_url)
        if not rec:
            continue
        try:
            s_html = fetch_html(s_url, timeout=14, retries=1)
            stats["seriesChecked"] += 1
            fetched_eps, story = parse_series_episodes(s_url, s_html, str(rec.get("poster") or ""))
            rec["lastCheckedAt"] = now_ms()
            if story and not rec.get("story"):
                rec["story"] = story
                changed = True
            if fetched_eps:
                existing_eps = rec.get("episodes") if isinstance(rec.get("episodes"), list) else []
                merged_map: Dict[str, Dict[str, Any]] = {}
                for ep in existing_eps:
                    eu = normalize_url(str(ep.get("url") or ""))
                    if eu:
                        merged_map[eu] = ep
                added_here = 0
                for ep in fetched_eps:
                    eu = ep["url"]
                    if eu not in merged_map:
                        merged_map[eu] = ep
                        added_here += 1
                if added_here > 0:
                    merged_eps = sorted(
                        merged_map.values(),
                        key=lambda x: (
                            int(x.get("season") or 1),
                            int(x["episodeNumber"]) if str(x.get("episodeNumber") or "").isdigit() else 0,
                            str(x.get("url") or ""),
                        ),
                    )
                    rec["episodes"] = merged_eps
                    rec["episodeCount"] = len(merged_eps)
                    rec["episodesFetchedAt"] = now_ms()
                    rec["seasons"] = sorted({int(x.get("season") or 1) for x in merged_eps})
                    last_ep = merged_eps[-1]
                    rec["lastEpisodeNumber"] = str(last_ep.get("episodeNumber") or "")
                    rec["lastEpisodeUrl"] = str(last_ep.get("url") or "")
                    stats["newEpisodes"] += added_here
                    changed = True
        except Exception:
            stats["errors"] += 1

    catalog["lastLatestCheckAt"] = now_ms()
    catalog["lastRollingCheckAt"] = now_ms()
    if changed:
        catalog["updatedAt"] = now_ms()

    if not dry_run and changed:
        atomic_write_json(FULL_CATALOG_PATH, catalog)
        stats["reloadedNode"] = notify_node_reload()

    finished_ms = now_ms()
    stats.update({
        "running": False,
        "finishedAt": finished_ms,
        "durationMs": finished_ms - started_ms,
        "totalSeries": len(series_map),
        "totalMovies": len(movies_map),
        "totalLatestEpisodes": len(catalog.get("latestEpisodes") or []),
        "totalEpisodesIndexed": sum(
            len(s.get("episodes") or []) for s in series_map.values() if isinstance(s, dict)
        ),
        "changed": changed,
        "ok": True,
    })

    if not dry_run:
        atomic_write_json(STATUS_PATH, stats)
    return stats


def main() -> int:
    parser = argparse.ArgumentParser(description="MIMI Autonomous Full Content Fetcher")
    parser.add_argument("--daemon", action="store_true", help="Run continuously on interval")
    parser.add_argument("--interval", type=int, default=60, help="Daemon interval in seconds")
    parser.add_argument("--once", action="store_true", help="Run one sync cycle and exit")
    parser.add_argument("--dry-run", action="store_true", help="Fetch and report without writing disk")
    parser.add_argument("--max-pages", type=int, default=2, help="Max pagination pages per listing")
    parser.add_argument("--max-series", type=int, default=8, help="Max series pages checked per cycle")
    args = parser.parse_args()

    DATA_DIR.mkdir(parents=True, exist_ok=True)
    lock_file = open(LOCK_PATH, "w", encoding="utf-8")
    try:
        fcntl.flock(lock_file.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        print(json.dumps({"ok": True, "skipped": True, "reason": "already-running"}))
        return 0

    try:
        interval = max(30, args.interval)
        if args.once or not args.daemon:
            result = run_sync_cycle(
                max_pages=max(1, args.max_pages),
                max_series=max(1, args.max_series),
                dry_run=args.dry_run,
            )
            print(json.dumps(result, ensure_ascii=False))
            return 0

        while not _STOP_REQUESTED:
            try:
                run_sync_cycle(
                    max_pages=max(1, args.max_pages),
                    max_series=max(1, args.max_series),
                    dry_run=args.dry_run,
                )
            except Exception as err:
                try:
                    atomic_write_json(
                        STATUS_PATH,
                        {
                            "ok": False,
                            "running": False,
                            "error": str(err)[:200],
                            "finishedAt": now_ms(),
                        },
                    )
                except Exception:
                    pass
            # Sleep in 1s chunks for responsive shutdown
            for _ in range(interval):
                if _STOP_REQUESTED:
                    break
                time.sleep(1)
        return 0
    finally:
        try:
            fcntl.flock(lock_file.fileno(), fcntl.LOCK_UN)
            lock_file.close()
        except Exception:
            pass


if __name__ == "__main__":
    raise SystemExit(main())
