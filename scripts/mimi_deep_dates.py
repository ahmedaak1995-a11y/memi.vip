#!/usr/bin/env python3
"""
MIMI TV - Deep Production Date Researcher & Newest-First Indexer.

Pure Python 3 standard library (zero pip dependencies).
Performs multi-source deep research for the REAL production/release date of
every series and movie across:
  1. Source page structured metadata (JSON-LD releaseDate/copyrightYear,
     taxonomy /release-year/ links, Arabic info rows, story/title hints)
  2. TVMaze API (exact premiered YYYY-MM-DD for series)
  3. IMDb Suggestion + Cinemeta API (exact released YYYY-MM-DD & year)
  4. Existing global-ratings.json & full-catalog.json records

Strictly non-destructive: never removes items, never downgrades an exact
YYYY-MM-DD date to bare YYYY-01-01, writes all files atomically, and signals
the running Express server to hot-reload.

Usage:
  python3 scripts/mimi_deep_dates.py --once --workers 6
  python3 scripts/mimi_deep_dates.py --daemon --interval 300 --workers 5
"""

from __future__ import annotations

import argparse
import concurrent.futures
import datetime as dt
import fcntl
import html as html_lib
import json
import os
import re
import signal
import ssl
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT_DIR / "data"
FULL_CATALOG_PATH = DATA_DIR / "full-catalog.json"
SECTIONS_CACHE_PATH = DATA_DIR / "sections-cache.json"
GLOBAL_RATINGS_PATH = DATA_DIR / "global-ratings.json"
PROD_DATES_PATH = DATA_DIR / "production-dates.json"
STATUS_PATH = DATA_DIR / "deep-dates-status.json"
LOCK_PATH = DATA_DIR / ".deep-dates.lock"

LOCAL_API_BASE = os.environ.get("MIMI_LOCAL_API", "http://127.0.0.1:3000").rstrip("/")
USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
)
SSL_CTX = ssl.create_default_context()
CURRENT_YEAR = dt.date.today().year
MIN_YEAR = 1960
MAX_YEAR = CURRENT_YEAR + 1

# Curated Arabic -> Turkish/Original series & movie title mappings
KNOWN_AR_TO_TR: Dict[str, str] = {
    "اشرف تيك": "Esref Ruya",
    "حلم اشرف": "Esref Ruya",
    "اشرف رويا": "Esref Ruya",
    "منكشه": "Menekse",
    "طائر الرفراف": "Yali Capkini",
    "فريد": "Yali Capkini",
    "شراب التوت": "Kizilcik Serbeti",
    "شراب التوت البري": "Kizilcik Serbeti",
    "المؤسس عثمان": "Kurulus Osman",
    "قيامة عثمان": "Kurulus Osman",
    "عثمان": "Kurulus Osman",
    "محمد الفاتح": "Mehmed Fetihler Sultani",
    "سلطان الفتوحات": "Mehmed Fetihler Sultani",
    "البراعم الحمراء": "Kizil Goncalar",
    "ليلى": "Leyla Hayat Ask Adalet",
    "المدينة البعيدة": "Uzak Sehir",
    "المدينه البعيده": "Uzak Sehir",
    "عبقري": "Deha",
    "دها": "Deha",
    "المنظمة": "Teskilat",
    "قلب اسود": "Siyah Kalp",
    "القلب الاسود": "Siyah Kalp",
    "جبل جونول": "Gonul Dagi",
    "بهار": "Bahar",
    "الحفرة": "Cukur",
    "حب للايجار": "Kiralik Ask",
    "الخائن": "Sadakatsiz",
    "التفاح الحرام": "Yasak Elma",
    "الازهار الحزينة": "Kirgin Cicekler",
    "من اجل عائلتي": "Kardeslerim",
    "الامانة": "Emanet",
    "اليمين": "Yemin",
    "رامو": "Ramo",
    "المعلم": "Ogretmen",
    "القرن العظيم": "Muhtesem Yuzyil",
    "حريم السلطان": "Muhtesem Yuzyil",
    "الشمال والجنوب": "Kuzey Guney",
    "العشق الاسود": "Kara Para Ask",
    "العشق الممنوع": "Ask i Memnu",
    "انت اطرق بابي": "Sen Cal Kapimi",
    "الطائر المبكر": "Erkenci Kus",
    "ابنة السفير": "Sefirin Kizi",
    "وادي الذئاب": "Kurtlar Vadisi",
    "قيامة ارطغرل": "Dirilis Ertugrul",
    "نهضة السلاجقة": "Uyanis Buyuk Selcuklu",
    "الب ارسلان": "Alparslan Buyuk Selcuklu",
    "شوارع اسطنبول": "Arka Sokaklar",
    "الازقة الخلفية": "Arka Sokaklar",
    "المتوحش": "Yabani",
    "بدون حدود": "Hudutsuz Sevda",
    "حب بلا حدود": "Hudutsuz Sevda",
    "الغدار": "Gaddar",
    "العائلة": "Aile",
    "شخص اخر": "Bambaska Biri",
    "القضاء": "Yargi",
    "اسمي فرح": "Adim Farah",
    "الغراب": "Kuzgun",
    "نجمة الشمال": "Kuzey Yildizi",
    "حكاية جزيرة": "Ada Masali",
    "الفناء": "Avlu",
    "الطبيب المعجزة": "Mucize Doktor",
    "ثلاثة قروش": "Uc Kurus",
    "حكاية ليلة": "Bir Gece Masali",
    "الورود والذنوب": "Guller ve Gunahlar",
    "زهرة الثالوث": "Hercai",
    "حياة جديدة": "Yeni Hayat",
    "سلة الغسيل": "Kirli Sepeti",
    "السلة المتسخة": "Kirli Sepeti",
    "السجين": "Mahkum",
    "امرأة": "Kadin",
    "الغرفة الحمراء": "Kirmizi Oda",
    "حب اعمى": "Kara Sevda",
    "جسور والجميلة": "Cesur ve Guzel",
    "في الداخل": "Icerde",
    "ايزيل": "Ezel",
    "بويراز كارايل": "Poyraz Karayel",
    "حبات اللؤلؤ": "Inci Taneleri",
    "عمر": "Omer",
    "صلاح الدين الايوبي": "Kudus Fatihi Selahaddin Eyyubi",
    "حب ودموع": "Ask ve Gozyasi",
    "عائلة شاكر باشا": "Sakir Pasa Ailesi",
    "المشردون": "Sahipsizler",
    "بلا مأوى": "Sahipsizler",
    "ألف ليلة وليلة": "Binbir Gece",
    "زهر الدم": "Kan Cicekleri",
    "الاسير": "Esaret",
    "تحت الارض": "Yeralti",
    "المراسل": "Muhabir",
    "السوق": "Piyasa",
}

MONTH_MAP: Dict[str, int] = {
    # English
    "jan": 1, "january": 1, "feb": 2, "february": 2, "mar": 3, "march": 3,
    "apr": 4, "april": 4, "may": 5, "jun": 6, "june": 6,
    "jul": 7, "july": 7, "aug": 8, "august": 8, "sep": 9, "sept": 9, "september": 9,
    "oct": 10, "october": 10, "nov": 11, "november": 11, "dec": 12, "december": 12,
    # Turkish
    "ocak": 1, "subat": 2, "şubat": 2, "mart": 3, "nisan": 4, "mayis": 5, "mayıs": 5,
    "haziran": 6, "temmuz": 7, "agustos": 8, "ağustos": 8, "eylul": 9, "eylül": 9,
    "ekim": 10, "kasim": 11, "kasım": 11, "aralik": 12, "aralık": 12,
    # Arabic
    "يناير": 1, "فبراير": 2, "مارس": 3, "ابريل": 4, "أبريل": 4, "مايو": 5,
    "يونيو": 6, "يوليو": 7, "اغسطس": 8, "أغسطس": 8, "سبتمبر": 9, "اكتوبر": 10,
    "أكتوبر": 10, "نوفمبر": 11, "ديسمبر": 12, "شباط": 2, "اذار": 3, "آذار": 3,
    "نيسان": 4, "ايار": 5, "أيار": 5, "حزيران": 6, "تموز": 7, "اب": 8, "آب": 8,
    "ايلول": 9, "أيلول": 9,
}

_STOP_REQUESTED = False
_CACHE_LOCK = threading.Lock()
_TVMAZE_CACHE: Dict[str, Optional[Dict[str, Any]]] = {}
_IMDB_CACHE: Dict[str, List[Dict[str, Any]]] = {}
_CINEMETA_CACHE: Dict[str, Optional[Dict[str, Any]]] = {}


def _handle_stop(signum: int, frame: Any) -> None:
    global _STOP_REQUESTED
    _STOP_REQUESTED = True


signal.signal(signal.SIGTERM, _handle_stop)
signal.signal(signal.SIGINT, _handle_stop)


def load_json(path: Path, default: Any) -> Any:
    try:
        if not path.exists():
            return default
        with path.open("r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return default


def atomic_save_json(path: Path, data: Any, indent: Optional[int] = 2) -> bool:
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix(path.suffix + f".{os.getpid()}.tmp")
        with tmp.open("w", encoding="utf-8") as f:
            if indent is None:
                json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
            else:
                json.dump(data, f, ensure_ascii=False, indent=indent)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, path)
        return True
    except Exception:
        return False


def http_get_text(url: str, timeout: float = 9.0) -> Optional[str]:
    try:
        req = urllib.request.Request(
            url,
            headers={
                "User-Agent": USER_AGENT,
                "Accept": "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
                "Accept-Language": "ar,en-US;q=0.8,en;q=0.7",
            },
        )
        with urllib.request.urlopen(req, timeout=timeout, context=SSL_CTX) as resp:
            if resp.status < 200 or resp.status >= 300:
                return None
            return resp.read().decode("utf-8", errors="ignore")
    except Exception:
        return None


def http_get_json(url: str, timeout: float = 8.0) -> Optional[Any]:
    try:
        req = urllib.request.Request(
            url,
            headers={
                "User-Agent": USER_AGENT,
                "Accept": "application/json",
                "Accept-Language": "en-US,en;q=0.9,ar;q=0.8",
            },
        )
        with urllib.request.urlopen(req, timeout=timeout, context=SSL_CTX) as resp:
            if resp.status < 200 or resp.status >= 300:
                return None
            raw = resp.read().decode("utf-8", errors="ignore")
            return json.loads(raw)
    except Exception:
        return None


def http_post_local(path: str, timeout: float = 5.0) -> Optional[int]:
    try:
        req = urllib.request.Request(
            f"{LOCAL_API_BASE}{path}",
            method="POST",
            data=b"{}",
            headers={"Content-Type": "application/json"},
        )
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return int(resp.status)
    except Exception:
        return None


def canonical_url(url: str) -> str:
    s = str(url or "").strip().lower()
    s = re.sub(r"^https?://(www\.)?", "", s)
    s = re.sub(r"/(yeni-show|show)/", "/series/", s)
    s = re.sub(r"/(yeni-movie|movie)/", "/movies/", s)
    return s.rstrip("/")


def normalize_text(raw: str) -> str:
    s = str(raw or "").lower()
    s = re.sub(r"[،,.;:()\[\]{}\"'«»]", " ", s)
    s = re.sub(r"[أإآٱ]", "ا", s)
    s = s.replace("ة", "ه").replace("ى", "ي")
    s = s.replace("ç", "c").replace("ğ", "g").replace("ı", "i")
    s = s.replace("ö", "o").replace("ş", "s").replace("ü", "u")
    s = re.sub(r"[\u064B-\u065F\u0670]", "", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def normalize_title_key(raw: str) -> str:
    s = str(raw or "")
    s = re.sub(r"^\s*(مسلسل|فيلم|انمي|أنمي|كرتون|برنامج)\s+", "", s, flags=re.I)
    s = re.sub(r"الحلقة\s*\d+.*$", "", s, flags=re.I)
    s = re.sub(r"حلقة\s*\d+.*$", "", s, flags=re.I)
    s = re.sub(r"(الموسم|الجزء)\s*[\u0600-\u06FF\d]+.*$", "", s, flags=re.I)
    s = re.sub(
        r"\b(مدبلج|مدبلجة|مترجم|مترجمة|كامل|كاملة|اون\s*لاين|أون\s*لاين|hd|4k|uhd|web-?dl|bluray|1080p|720p)\b",
        " ",
        s,
        flags=re.I,
    )
    s = re.sub(r"\b(19|20)\d{2}\b", " ", s)
    s = normalize_text(s)
    s = re.sub(r"[^\w\s\u0600-\u06FF]", " ", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def token_overlap_score(a: str, b: str) -> float:
    na = normalize_text(a)
    nb = normalize_text(b)
    if not na or not nb:
        return 0.0
    if na == nb:
        return 1.0
    if na in nb or nb in na:
        return 0.86
    ta = set(t for t in na.split() if len(t) >= 2)
    tb = set(t for t in nb.split() if len(t) >= 2)
    if not ta or not tb:
        return 0.0
    return len(ta & tb) / max(len(ta), len(tb))


def make_date_candidate(
    year: int,
    month: int = 1,
    day: int = 1,
    exact: bool = False,
    confidence: int = 70,
    source: str = "unknown",
) -> Optional[Dict[str, Any]]:
    if year < MIN_YEAR or year > MAX_YEAR:
        return None
    m = max(1, min(12, int(month or 1)))
    d = max(1, min(28 if m == 2 else 30 if m in (4, 6, 9, 11) else 31, int(day or 1)))
    ts = year * 10000 + m * 100 + d
    date_str = f"{year:04d}-{m:02d}-{d:02d}" if exact else f"{year:04d}-01-01"
    return {
        "year": int(year),
        "date": date_str,
        "timestamp": int(ts),
        "exact": bool(exact),
        "confidence": int(confidence),
        "source": source,
    }


def parse_iso_or_text_date(raw: Any, confidence: int, source: str) -> Optional[Dict[str, Any]]:
    s = str(raw or "").strip()
    if not s:
        return None
    # YYYY-MM-DD (or full ISO timestamp)
    m = re.search(r"\b((?:19|20)\d{2})-(\d{1,2})-(\d{1,2})\b", s)
    if m:
        return make_date_candidate(int(m.group(1)), int(m.group(2)), int(m.group(3)), True, confidence, source)
    # DD Month YYYY (English / Turkish / Arabic)
    m = re.search(r"\b(\d{1,2})\s+([\w\u0600-\u06FF]+)\s+((?:19|20)\d{2})\b", s, flags=re.U)
    if m:
        mn = m.group(2).lower().strip()
        if mn in MONTH_MAP:
            return make_date_candidate(int(m.group(3)), MONTH_MAP[mn], int(m.group(1)), True, confidence, source)
    # Month DD, YYYY
    m = re.search(r"\b([A-Za-z]+)\s+(\d{1,2}),?\s+((?:19|20)\d{2})\b", s)
    if m:
        mn = m.group(1).lower().strip()
        if mn in MONTH_MAP:
            return make_date_candidate(int(m.group(3)), MONTH_MAP[mn], int(m.group(2)), True, confidence, source)
    # Bare YYYY
    m = re.search(r"\b((?:19[6-9]\d)|(?:20[0-2]\d))\b", s)
    if m:
        return make_date_candidate(int(m.group(1)), 1, 1, False, confidence, source)
    return None


def strip_html(raw: str) -> str:
    txt = re.sub(r"<br\s*/?>", " ", str(raw or ""), flags=re.I)
    txt = re.sub(r"<[^>]+>", " ", txt)
    txt = html_lib.unescape(txt)
    return re.sub(r"\s+", " ", txt).strip()


def slug_candidates_from_url(url: str) -> List[str]:
    out: List[str] = []
    try:
        path = urllib.parse.urlparse(url).path
        parts = [p for p in path.split("/") if p]
        if not parts:
            return out
        slug = urllib.parse.unquote(parts[-1])
        slug = re.sub(r"\.html?$", "", slug, flags=re.I)
        if re.search(r"[a-zA-Z]{3,}", slug):
            cleaned = re.sub(r"[-_]+", " ", slug)
            cleaned = re.sub(
                r"\b(mosalsal|moslsal|series|tvshow|tv|watch|online|hd|4k|turk|turkish|arabic|madblj|madblag|mudablaj|modablaj|mdblj|mutarjam|mtrjm|motarjam|full|kamel|kamil|episode|ep|season|part|s\d+|20\d{2}|19\d{2}|film|movie|arabic-sub)\b",
                " ",
                cleaned,
                flags=re.I,
            )
            cleaned = re.sub(r"\b\d+\b", " ", cleaned)
            cleaned = re.sub(r"\s+", " ", cleaned).strip()
            if len(cleaned) >= 3:
                out.append(cleaned)
    except Exception:
        pass
    return out


def title_candidates(title: str, url: str, story: str = "") -> List[str]:
    cands: List[str] = []
    # 1. Extract Latin original title from story first (e.g. "تدور قصة فيلم ... Felicidades 2026")
    for phrase in re.findall(
        r"\b([A-Z][A-Za-zÇĞİÖŞÜçğıöşü']+(?:\s+[A-Za-z0-9ÇĞİÖŞÜçğıöşü']+){0,4})\b",
        str(story or ""),
    ):
        cleaned = re.sub(r"\b(Netflix|Disney|Amazon|Hulu|IMDb|MIMI|HBO|Apple|TV|HD|4K|UHD)\b", "", phrase, flags=re.I).strip()
        if len(cleaned) >= 4:
            cands.append(cleaned)

    # 2. Known Arabic -> Turkish mapping
    t_key = normalize_title_key(title)
    for ar_k, tr_v in KNOWN_AR_TO_TR.items():
        kn = normalize_title_key(ar_k)
        if kn and (t_key == kn or t_key.startswith(kn + " ") or kn in t_key):
            cands.insert(0, tr_v)
            break

    # 3. Latin phrase directly inside title
    for phrase in re.findall(r"[A-Za-z][A-Za-z0-9\s:'\-]{2,45}", str(title or "")):
        cleaned = re.sub(
            r"\b(HD|4K|UHD|WEB|DL|Ep|Episode|Season|Part|S\d+|1080p|720p|BluRay|Sub|Dub)\b",
            "",
            phrase,
            flags=re.I,
        ).strip()
        cleaned = re.sub(r"\b(19|20)\d{2}\b", "", cleaned).strip()
        if len(cleaned) >= 3:
            cands.append(cleaned)

    # 4. URL slug
    cands.extend(slug_candidates_from_url(url))

    # 5. Cleaned Arabic title fallback
    if len(t_key) >= 3:
        cands.append(t_key)

    seen = set()
    uniq: List[str] = []
    for c in cands:
        k = normalize_text(c)
        if k and len(k) >= 3 and k not in seen:
            seen.add(k)
            uniq.append(c)
    return uniq


def fetch_tvmaze_cached(query: str) -> Optional[Dict[str, Any]]:
    key = normalize_text(query)
    with _CACHE_LOCK:
        if key in _TVMAZE_CACHE:
            return _TVMAZE_CACHE[key]
    hits = http_get_json(f"https://api.tvmaze.com/search/shows?q={urllib.parse.quote(query)}", timeout=7.0)
    best: Optional[Dict[str, Any]] = None
    best_score = 0.0
    if isinstance(hits, list):
        for h in hits[:5]:
            show = h.get("show") or {}
            sc = token_overlap_score(query, show.get("name") or "")
            if sc > best_score:
                best_score = sc
                best = show
    res = best if (best and best_score >= 0.72) else None
    with _CACHE_LOCK:
        _TVMAZE_CACHE[key] = res
    return res


def fetch_imdb_suggest_cached(query: str) -> List[Dict[str, Any]]:
    q = str(query or "").strip()
    first = re.sub(r"[^a-z0-9]", "", q.lower())
    if len(q) < 2 or not first:
        return []
    key = normalize_text(q)
    with _CACHE_LOCK:
        if key in _IMDB_CACHE:
            return _IMDB_CACHE[key]
    url = f"https://v3.sg.media-imdb.com/suggestion/{first[0]}/{urllib.parse.quote(q)}.json"
    data = http_get_json(url, timeout=7.0)
    res = data["d"] if isinstance(data, dict) and isinstance(data.get("d"), list) else []
    with _CACHE_LOCK:
        _IMDB_CACHE[key] = res
    return res


def fetch_cinemeta_cached(imdb_id: str, is_movie: bool) -> Optional[Dict[str, Any]]:
    kind = "movie" if is_movie else "series"
    key = f"{kind}:{imdb_id}"
    with _CACHE_LOCK:
        if key in _CINEMETA_CACHE:
            return _CINEMETA_CACHE[key]
    data = http_get_json(f"https://v3-cinemeta.strem.io/meta/{kind}/{urllib.parse.quote(imdb_id)}.json", timeout=7.0)
    meta = data["meta"] if isinstance(data, dict) and isinstance(data.get("meta"), dict) else None
    with _CACHE_LOCK:
        _CINEMETA_CACHE[key] = meta
    return meta


def extract_dates_from_source_page(url: str) -> Tuple[List[Dict[str, Any]], Optional[str]]:
    """Scrapes shooflive.vip detail page for structured production year, dates & full story."""
    cands: List[Dict[str, Any]] = []
    if not url or "shooflive" not in url.lower():
        return cands, None
    page_html = http_get_text(url, timeout=10.0)
    if not page_html:
        return cands, None

    # 1. Structured taxonomy /release-year/YYYY/ or /year/YYYY/ links (very reliable!)
    for m in re.finditer(r"/(?:release-?year|year|سنة|y)/((?:19[6-9]\d)|(?:20[0-2]\d))/?", page_html, flags=re.I):
        c = make_date_candidate(int(m.group(1)), 1, 1, False, 88, "source_year_tax")
        if c:
            cands.append(c)

    # 2. Explicit Arabic/English info labels (e.g. "سنة الإنتاج: 2024", "تاريخ العرض: 2025-10-12")
    plain_text = strip_html(page_html)
    for pat in (
        r"(?:سنة الإنتاج|سنة الانتاج|سنة الإصدار|سنة الاصدار|سنة العرض|عام الإنتاج|انتاج عام|إنتاج عام|release\s*year|production\s*year)\s*[:\-–]?\s*([0-9\u0660-\u0669]{4})",
        r"(?:تاريخ الإصدار|تاريخ الاصدار|تاريخ العرض|العرض الأول|release\s*date|first\s*aired|premiered)\s*[:\-–]?\s*([^\n|•]{4,28})",
    ):
        for m in re.finditer(pat, plain_text, flags=re.I):
            raw = m.group(1)
            # Convert Arabic-Indic digits
            raw = raw.translate(str.maketrans("٠١٢٣٤٥٦٧٨٩", "0123456789"))
            c = parse_iso_or_text_date(raw, 89, "source_info_label")
            if c:
                cands.append(c)

    # 3. Shooflive compact metadata badges (.yr, .year, .date, .meta-year, etc.)
    for pat in (
        r'class=["\'][^"\']*\b(?:year|yr|release-?year|meta-?year)\b[^"\']*["\'][^>]*>([\s\S]{1,40}?)</',
        r'itemprop=["\'](?:dateCreated|copyrightYear|releaseDate)["\'][^>]*content=["\']([^"\']+)["\']',
    ):
        for m in re.finditer(pat, page_html, flags=re.I):
            val = strip_html(m.group(1))
            c = parse_iso_or_text_date(val, 85, "source_badge")
            if c:
                cands.append(c)

    # 4. JSON-LD releaseDate / copyrightYear (high conf) vs datePublished/uploadDate (low conf: site upload time)
    for m in re.finditer(r'"(releaseDate|copyrightYear|startDate)"\s*:\s*"?([^",}\]]{4,32})"?', page_html, flags=re.I):
        c = parse_iso_or_text_date(m.group(2), 90, f"source_jsonld_{m.group(1)}")
        if c:
            cands.append(c)
    for m in re.finditer(r'"(datePublished|uploadDate)"\s*:\s*"([^"]{8,32})"', page_html, flags=re.I):
        c = parse_iso_or_text_date(m.group(2), 35, f"source_jsonld_{m.group(1)}")
        if c:
            cands.append(c)

    # 5. HTML meta tags
    for m in re.finditer(
        r'<meta[^>]+(?:property|name)=["\'](og:release_date|video:release_date|article:published_time)["\'][^>]+content=["\']([^"\']+)["\']',
        page_html,
        flags=re.I,
    ):
        tag = m.group(1).lower()
        conf = 84 if "release_date" in tag else 32
        c = parse_iso_or_text_date(m.group(2), conf, f"source_meta_{tag}")
        if c:
            cands.append(c)

    # 6. Full story snippet (helps extract Latin original title & explicit production year!)
    story_out: Optional[str] = None
    for pat in (
        r'id=["\']kz-story["\'][^>]*>([\s\S]{30,3500}?)</div>',
        r'class=["\'][^"\']*\bwp-st\b[^"\']*["\'][^>]*>([\s\S]{30,3500}?)</div>',
    ):
        m = re.search(pat, page_html, flags=re.I)
        if m:
            cleaned = strip_html(m.group(1))
            cleaned = re.sub(r"(?:تابعوا|اشترك|اقرأ المزيد).*$", "", cleaned, flags=re.I).strip()
            if len(cleaned) >= 40:
                story_out = cleaned
                break

    # 7. Grab <title> / <h1> year if embedded (e.g. "مسلسل ... 2025")
    h1_m = re.search(r"<h1[^>]*>([\s\S]{2,200}?)</h1>", page_html, flags=re.I)
    if h1_m:
        h1_txt = strip_html(h1_m.group(1))
        ym = re.search(r"\b((?:19[7-9]\d)|(?:20[0-2]\d))\b", h1_txt)
        if ym:
            c = make_date_candidate(int(ym.group(1)), 1, 1, False, 80, "source_h1_year")
            if c:
                cands.append(c)

    return cands, story_out


def choose_best_date(candidates: List[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    valid = [c for c in candidates if isinstance(c, dict) and MIN_YEAR <= int(c.get("year") or 0) <= MAX_YEAR]
    if not valid:
        return None
    # Sort by: confidence DESC, exact YYYY-MM-DD DESC, year DESC (tie-break)
    valid.sort(
        key=lambda c: (
            int(c.get("confidence") or 0),
            1 if c.get("exact") else 0,
            int(c.get("timestamp") or 0),
        ),
        reverse=True,
    )
    best = dict(valid[0])
    # Upgrade bare year to an exact YYYY-MM-DD from the same year if a decent candidate exists
    if not best.get("exact"):
        best_year = int(best["year"])
        for c in valid[1:]:
            if int(c["year"]) == best_year and c.get("exact") and int(c.get("confidence") or 0) >= 30:
                # Only use uploadDate exact month/day for same year if conf >= 35
                best["date"] = c["date"]
                best["timestamp"] = c["timestamp"]
                best["exact"] = True
                break
    return best


def research_single_work(
    task: Dict[str, Any],
    existing_rating: Optional[Dict[str, Any]],
    deep_source_fetch: bool = True,
) -> Dict[str, Any]:
    title = str(task.get("title") or "").strip()
    url = str(task.get("url") or "").strip()
    story = str(task.get("story") or "").strip()
    is_movie = bool(task.get("isMovie"))
    cands: List[Dict[str, Any]] = []
    discovered_rating_meta: Dict[str, Any] = {}

    # 1. Existing exact record inside catalog
    if task.get("existingDate"):
        ec = parse_iso_or_text_date(task["existingDate"], int(task.get("existingConf") or 75), str(task.get("existingSource") or "catalog"))
        if ec:
            cands.append(ec)
    elif task.get("existingYear"):
        ec = make_date_candidate(int(task["existingYear"]), 1, 1, False, int(task.get("existingConf") or 70), str(task.get("existingSource") or "catalog"))
        if ec:
            cands.append(ec)

    # 2. Existing verified global-ratings entry
    if isinstance(existing_rating, dict):
        if existing_rating.get("releaseDate"):
            rc = parse_iso_or_text_date(existing_rating["releaseDate"], 92, "global_rating_date")
            if rc:
                cands.append(rc)
        elif existing_rating.get("year"):
            rc = make_date_candidate(int(existing_rating["year"]), 1, 1, False, 88, "global_rating_year")
            if rc:
                cands.append(rc)

    # 3. Title embedded year (e.g. "فيلم Crappy Birthday to You 2026 مترجم")
    tm = re.search(r"\b((?:19[7-9]\d)|(?:20[0-2]\d))\b", title)
    if tm:
        tc = make_date_candidate(int(tm.group(1)), 1, 1, False, 78, "title_year")
        if tc:
            cands.append(tc)

    # 4. Story embedded explicit production year (e.g. "إنتاج عام 2024", "لعام 2025", "Felicidades 2026")
    if story:
        sm = re.search(r"(?:عام|سنة|إنتاج|انتاج|في)\s*((?:19[7-9]\d)|(?:20[0-2]\d))", story)
        if sm:
            sc = make_date_candidate(int(sm.group(1)), 1, 1, False, 72, "story_year")
            if sc:
                cands.append(sc)
        else:
            sm2 = re.search(r"[A-Za-z]{3,}\s+((?:19[89]\d)|(?:20[0-2]\d))", story)
            if sm2:
                sc2 = make_date_candidate(int(sm2.group(1)), 1, 1, False, 72, "story_year")
                if sc2:
                    cands.append(sc2)

    # 5. Deep source page scrape (shooflive.vip)
    if deep_source_fetch and url and "shooflive" in url.lower():
        src_cands, fetched_story = extract_dates_from_source_page(url)
        cands.extend(src_cands)
        if fetched_story and len(fetched_story) > len(story):
            story = fetched_story

    # 6. External authoritative APIs (TVMaze for series, IMDb + Cinemeta for both!)
    query_list = title_candidates(title, url, story)
    imdb_id: Optional[str] = (existing_rating or {}).get("imdbId") if isinstance(existing_rating, dict) else None
    has_high_exact = any(c["confidence"] >= 92 and c["exact"] for c in cands)

    if not has_high_exact and query_list:
        for q in query_list[:3]:
            if _STOP_REQUESTED:
                break
            # TVMaze for series (gives exact YYYY-MM-DD premiered!)
            if not is_movie:
                show = fetch_tvmaze_cached(q)
                if show:
                    prem = show.get("premiered")
                    tc = parse_iso_or_text_date(prem, 96, "tvmaze")
                    if tc:
                        cands.append(tc)
                    ext = show.get("externals") or {}
                    if ext.get("imdb") and not imdb_id:
                        imdb_id = str(ext["imdb"])
                    avg = (show.get("rating") or {}).get("average")
                    if isinstance(avg, (int, float)) and 0 < avg <= 10:
                        discovered_rating_meta["tvmazeRating"] = round(float(avg), 1)
                    if show.get("id"):
                        discovered_rating_meta["tvmazeId"] = int(show["id"])
                    if show.get("name"):
                        discovered_rating_meta["matchedTitle"] = str(show["name"])
                    if prem:
                        break

            # IMDb Suggest for movies & series missing exact date
            if not imdb_id:
                hits = fetch_imdb_suggest_cached(q)
                for item in hits[:4]:
                    iid = str(item.get("id") or "")
                    if not iid.startswith("tt"):
                        continue
                    qtype = str(item.get("q") or "").lower()
                    if is_movie and "series" in qtype:
                        continue
                    if not is_movie and qtype in ("feature", "short", "movie"):
                        continue
                    label = str(item.get("l") or "")
                    if token_overlap_score(q, label) >= 0.65:
                        imdb_id = iid
                        if isinstance(item.get("y"), int):
                            ic = make_date_candidate(int(item["y"]), 1, 1, False, 86, "imdb_suggest")
                            if ic:
                                cands.append(ic)
                        discovered_rating_meta.setdefault("matchedTitle", label)
                        break

            if imdb_id:
                break

    # 7. Cinemeta exact released date (YYYY-MM-DD) & IMDb rating
    if imdb_id and not any(c["confidence"] >= 94 and c["exact"] for c in cands):
        meta = fetch_cinemeta_cached(imdb_id, is_movie=is_movie)
        if meta:
            rel_c = parse_iso_or_text_date(meta.get("released"), 95, "cinemeta")
            if rel_c:
                cands.append(rel_c)
            elif meta.get("year") or meta.get("releaseInfo"):
                yc = parse_iso_or_text_date(meta.get("year") or meta.get("releaseInfo"), 90, "cinemeta_year")
                if yc:
                    cands.append(yc)
            raw_r = meta.get("imdbRating")
            try:
                rv = float(raw_r)
                if 0 < rv <= 10:
                    discovered_rating_meta["imdbRating"] = round(rv, 1)
            except Exception:
                pass
            discovered_rating_meta["imdbId"] = imdb_id
            if meta.get("name"):
                discovered_rating_meta.setdefault("matchedTitle", str(meta["name"]))

    best = choose_best_date(cands)
    return {
        "canon": task["canon"],
        "url": url,
        "title": title,
        "type": "movie" if is_movie else "series",
        "best": best,
        "story": story if story and len(story) > len(str(task.get("story") or "")) + 15 else None,
        "ratingMeta": discovered_rating_meta if discovered_rating_meta else None,
    }


def collect_work_tasks(
    catalog: Dict[str, Any],
    sections_cache: Dict[str, Any],
    force: bool = False,
) -> List[Dict[str, Any]]:
    tasks_by_canon: Dict[str, Dict[str, Any]] = {}
    now_ms = int(time.time() * 1000)
    recheck_ms = 7 * 24 * 3600 * 1000

    def maybe_add(entry: Dict[str, Any], is_movie: bool, from_catalog: bool) -> None:
        url = str(entry.get("url") or "").strip()
        title = str(entry.get("title") or "").strip()
        if not url or not title:
            return
        ck = canonical_url(url)
        if not ck:
            return
        if ck in tasks_by_canon:
            return
        existing_year = entry.get("releaseYear")
        existing_date = entry.get("releaseDate")
        existing_conf = int(entry.get("releaseDateConfidence") or 0)
        checked_at = int(entry.get("releaseDateCheckedAt") or 0)
        # Skip already high-confidence exact dates checked within last 7 days unless --force
        if not force and existing_year and existing_date and existing_conf >= 88 and (now_ms - checked_at < recheck_ms):
            return
        tasks_by_canon[ck] = {
            "canon": ck,
            "url": url,
            "title": title,
            "story": str(entry.get("story") or entry.get("description") or ""),
            "isMovie": is_movie,
            "fromCatalog": from_catalog,
            "existingYear": existing_year,
            "existingDate": existing_date,
            "existingConf": existing_conf,
            "existingSource": entry.get("releaseDateSource"),
        }

    for entry in (catalog.get("series") or {}).values():
        if isinstance(entry, dict):
            maybe_add(entry, is_movie=False, from_catalog=True)
    for entry in (catalog.get("movies") or {}).values():
        if isinstance(entry, dict):
            maybe_add(entry, is_movie=True, from_catalog=True)

    # Include extra movies/series present in sections-cache.json so /api/section sorts EVERY item!
    sections = sections_cache.get("sections") if isinstance(sections_cache, dict) else {}
    if isinstance(sections, dict):
        for sec in sections.values():
            if not isinstance(sec, dict):
                continue
            grp = str(sec.get("group") or "")
            if grp not in ("series", "movies"):
                continue
            for item in sec.get("items") or []:
                if isinstance(item, dict):
                    it_type = str(item.get("type") or "")
                    is_mov = grp == "movies" or it_type == "movie"
                    maybe_add(item, is_movie=is_mov, from_catalog=False)

    return list(tasks_by_canon.values())


def run_pass(
    workers: int = 5,
    max_items: int = 0,
    force: bool = False,
    skip_local_http: bool = False,
) -> Dict[str, Any]:
    started_at = time.time()
    now_ms = int(started_at * 1000)

    catalog = load_json(FULL_CATALOG_PATH, {"series": {}, "movies": {}, "latestEpisodes": []})
    sections_cache = load_json(SECTIONS_CACHE_PATH, {"sections": {}})
    ratings_store = load_json(GLOBAL_RATINGS_PATH, {"version": 1, "updatedAt": 0, "byUrl": {}, "byTitle": {}})
    prod_store = load_json(PROD_DATES_PATH, {"version": 1, "updatedAt": 0, "byUrl": {}, "byTitle": {}, "newestFirst": []})

    by_rating_url = ratings_store.setdefault("byUrl", {})
    by_rating_title = ratings_store.setdefault("byTitle", {})
    by_prod_url = prod_store.setdefault("byUrl", {})
    by_prod_title = prod_store.setdefault("byTitle", {})

    tasks = collect_work_tasks(catalog, sections_cache, force=force)
    if max_items > 0:
        # Prioritize catalog works first, then extra section works
        tasks.sort(key=lambda t: (0 if t["fromCatalog"] else 1, 0 if not t["existingYear"] else 1))
        tasks = tasks[:max_items]

    updated_count = 0
    exact_count = 0
    ratings_updated = 0
    catalog_dirty = False
    ratings_dirty = False
    prod_dirty = False

    series_map = catalog.setdefault("series", {})
    movies_map = catalog.setdefault("movies", {})
    series_key_by_canon = {
        canonical_url(v.get("url") or k): k
        for k, v in series_map.items()
        if isinstance(v, dict)
    }
    movie_key_by_canon = {
        canonical_url(v.get("url") or k): k
        for k, v in movies_map.items()
        if isinstance(v, dict)
    }

    with concurrent.futures.ThreadPoolExecutor(max_workers=max(1, min(8, workers))) as pool:
        future_map = {}
        for t in tasks:
            if _STOP_REQUESTED:
                break
            er = by_rating_url.get(t["canon"]) or by_rating_title.get(normalize_title_key(t["title"]))
            fut = pool.submit(research_single_work, t, er, True)
            future_map[fut] = t

        for fut in concurrent.futures.as_completed(future_map):
            if _STOP_REQUESTED:
                break
            t = future_map[fut]
            try:
                res = fut.result()
            except Exception:
                continue

            ck = res["canon"]
            best = res.get("best")
            title_key = normalize_title_key(res["title"])

            # Update catalog record (non-destructive) using canonical key map
            target_map = movies_map if res["type"] == "movie" else series_map
            key_lookup = movie_key_by_canon if res["type"] == "movie" else series_key_by_canon
            real_key = key_lookup.get(ck)
            cat_rec = target_map.get(real_key) if real_key is not None else None
            if isinstance(cat_rec, dict):
                cat_rec["releaseDateCheckedAt"] = now_ms
                if res.get("story"):
                    if res["type"] == "series":
                        cat_rec["story"] = res["story"]
                    else:
                        cat_rec["description"] = res["story"]
                        cat_rec["story"] = res["story"]
                    catalog_dirty = True

            if best:
                prev_prod = by_prod_url.get(ck)
                prev_conf = int(prev_prod.get("confidence") or 0) if isinstance(prev_prod, dict) else 0
                prev_exact = bool(prev_prod.get("exact")) if isinstance(prev_prod, dict) else False

                should_replace = (
                    not prev_prod
                    or int(best["confidence"]) > prev_conf
                    or (int(best["confidence"]) == prev_conf and best["exact"] and not prev_exact)
                )

                entry_payload = {
                    "url": res["url"],
                    "title": res["title"],
                    "type": res["type"],
                    "year": int(best["year"]),
                    "date": str(best["date"]),
                    "timestamp": int(best["timestamp"]),
                    "exact": bool(best["exact"]),
                    "confidence": int(best["confidence"]),
                    "source": str(best["source"]),
                    "updatedAt": now_ms,
                }

                if should_replace:
                    by_prod_url[ck] = entry_payload
                    if title_key:
                        by_prod_title[title_key] = entry_payload
                    prod_dirty = True
                    updated_count += 1
                    if best["exact"]:
                        exact_count += 1

                    if isinstance(cat_rec, dict):
                        cat_rec["releaseYear"] = int(best["year"])
                        cat_rec["releaseDate"] = str(best["date"])
                        cat_rec["releaseTimestamp"] = int(best["timestamp"])
                        cat_rec["releaseDateSource"] = str(best["source"])
                        cat_rec["releaseDateConfidence"] = int(best["confidence"])
                        catalog_dirty = True

                # Keep global-ratings aligned when we discover new rating or year
                rm = res.get("ratingMeta") or {}
                existing_r = by_rating_url.get(ck)
                if rm and (rm.get("imdbRating") or rm.get("tvmazeRating")):
                    merged_r = dict(existing_r) if isinstance(existing_r, dict) else {"updatedAt": now_ms}
                    for k, v in rm.items():
                        if v is not None:
                            merged_r[k] = v
                    merged_r["year"] = int(best["year"])
                    merged_r["releaseDate"] = str(best["date"])
                    merged_r["source"] = "imdb" if merged_r.get("imdbRating") else "tvmaze"
                    merged_r["updatedAt"] = now_ms
                    by_rating_url[ck] = merged_r
                    if title_key:
                        by_rating_title[title_key] = merged_r
                    ratings_dirty = True
                    ratings_updated += 1
                elif isinstance(existing_r, dict) and (not existing_r.get("year") or not existing_r.get("releaseDate")):
                    existing_r["year"] = int(best["year"])
                    existing_r["releaseDate"] = str(best["date"])
                    ratings_dirty = True

    # Sort newestFirst list cleanly (newest -> oldest by YYYYMMDD timestamp)
    all_entries = [v for v in by_prod_url.values() if isinstance(v, dict) and v.get("timestamp")]
    all_entries.sort(
        key=lambda x: (
            int(x.get("timestamp") or 0),
            1 if x.get("exact") else 0,
            int(x.get("confidence") or 0),
        ),
        reverse=True,
    )

    # Also ensure full-catalog series/movies reflect everything in by_prod_url
    for k, rec in series_map.items():
        if not isinstance(rec, dict):
            continue
        ck = canonical_url(rec.get("url") or k)
        if ck in by_prod_url and (not rec.get("releaseYear") or not rec.get("releaseDate")):
            p = by_prod_url[ck]
            rec["releaseYear"] = int(p["year"])
            rec["releaseDate"] = str(p["date"])
            rec["releaseTimestamp"] = int(p["timestamp"])
            rec["releaseDateSource"] = str(p["source"])
            rec["releaseDateConfidence"] = int(p["confidence"])
            catalog_dirty = True
    for k, rec in movies_map.items():
        if not isinstance(rec, dict):
            continue
        ck = canonical_url(rec.get("url") or k)
        if ck in by_prod_url and (not rec.get("releaseYear") or not rec.get("releaseDate")):
            p = by_prod_url[ck]
            rec["releaseYear"] = int(p["year"])
            rec["releaseDate"] = str(p["date"])
            rec["releaseTimestamp"] = int(p["timestamp"])
            rec["releaseDateSource"] = str(p["source"])
            rec["releaseDateConfidence"] = int(p["confidence"])
            catalog_dirty = True

    series_dated = sum(1 for v in series_map.values() if isinstance(v, dict) and v.get("releaseYear"))
    movies_dated = sum(1 for v in movies_map.values() if isinstance(v, dict) and v.get("releaseYear"))

    prod_store["updatedAt"] = now_ms
    prod_store["stats"] = {
        "totalIndexed": len(all_entries),
        "exactDates": sum(1 for e in all_entries if e.get("exact")),
        "seriesTotal": len(series_map),
        "seriesDated": series_dated,
        "moviesTotal": len(movies_map),
        "moviesDated": movies_dated,
    }
    prod_store["newestFirst"] = all_entries

    if prod_dirty or not PROD_DATES_PATH.exists():
        atomic_save_json(PROD_DATES_PATH, prod_store, indent=None)
    if ratings_dirty:
        ratings_store["updatedAt"] = now_ms
        atomic_save_json(GLOBAL_RATINGS_PATH, ratings_store, indent=2)
    if catalog_dirty:
        catalog["updatedAt"] = now_ms
        atomic_save_json(FULL_CATALOG_PATH, catalog, indent=None)

    reloaded = False
    if not skip_local_http and (prod_dirty or catalog_dirty or ratings_dirty):
        code = http_post_local("/api/internal/reload-indexes", timeout=6.0)
        reloaded = code == 200

    summary = {
        "ok": True,
        "startedAt": now_ms,
        "completedAt": int(time.time() * 1000),
        "durationMs": int((time.time() - started_at) * 1000),
        "processed": len(tasks),
        "updated": updated_count,
        "exactDatesUpdated": exact_count,
        "ratingsUpdated": ratings_updated,
        "reloadedServer": reloaded,
        "stats": prod_store["stats"],
        "newestPreview": [
            {
                "title": e["title"],
                "type": e["type"],
                "date": e["date"],
                "year": e["year"],
                "source": e["source"],
            }
            for e in all_entries[:12]
        ],
    }
    atomic_save_json(STATUS_PATH, summary, indent=2)
    return summary


def main() -> int:
    parser = argparse.ArgumentParser(description="MIMI TV Deep Production Date Researcher")
    parser.add_argument("--daemon", action="store_true", help="Continuously research & refresh dates")
    parser.add_argument("--once", action="store_true", help="Run a single deep pass and exit")
    parser.add_argument("--interval", type=int, default=300, help="Daemon interval in seconds (default: 300)")
    parser.add_argument("--workers", type=int, default=5, help="Parallel worker threads (default: 5)")
    parser.add_argument("--max-items", type=int, default=0, help="Limit items processed per pass (0 = all due)")
    parser.add_argument("--force", action="store_true", help="Re-research even high-confidence cached works")
    parser.add_argument("--skip-local-http", action="store_true", help="Do not call local server reload")
    args = parser.parse_args()

    DATA_DIR.mkdir(parents=True, exist_ok=True)
    lock_file = LOCK_PATH.open("w")
    try:
        fcntl.flock(lock_file.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        print(json.dumps({"ok": True, "skipped": "already_running"}))
        return 0

    try:
        if args.once or not args.daemon:
            res = run_pass(
                workers=args.workers,
                max_items=args.max_items,
                force=args.force,
                skip_local_http=args.skip_local_http,
            )
            print(json.dumps(res, ensure_ascii=False))
            return 0

        interval = max(120, args.interval)
        while not _STOP_REQUESTED:
            try:
                run_pass(
                    workers=args.workers,
                    max_items=args.max_items or 40,
                    force=False,
                    skip_local_http=args.skip_local_http,
                )
            except Exception as exc:
                atomic_save_json(
                    STATUS_PATH,
                    {
                        "ok": False,
                        "error": str(exc)[:240],
                        "completedAt": int(time.time() * 1000),
                    },
                )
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
