#!/usr/bin/env python3
"""
MIMI TV - Advanced Autonomous Catalog Auditor, Episode Healer,
Non-Destructive Deduplicator, Global Ratings & Real Actor Photo Enricher.

Pure Python 3 standard library (zero pip dependencies).
Runs every 60 seconds in --daemon mode or executes a single pass with --once.
Never deletes unique works or episodes; all disk writes are atomic.
"""

from __future__ import annotations

import argparse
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
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT_DIR / "data"
FULL_CATALOG_PATH = DATA_DIR / "full-catalog.json"
ACTOR_INDEX_PATH = DATA_DIR / "actor-index.json"
GLOBAL_RATINGS_PATH = DATA_DIR / "global-ratings.json"
STATUS_PATH = DATA_DIR / "python-healer-status.json"
LOCK_PATH = DATA_DIR / ".python-healer.lock"

LOCAL_API_BASE = os.environ.get("MIMI_LOCAL_API", "http://127.0.0.1:3000").rstrip("/")
LOCAL_API_KEY = (os.environ.get("MIMI_API_KEY") or os.environ.get("EILIN_API_KEY") or "").strip()
USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
)
SSL_CTX = ssl.create_default_context()

ALLOWED_IMAGE_HOSTS = {
    "m.media-amazon.com",
    "static.tvmaze.com",
    "upload.wikimedia.org",
    "thumb.wikimedia.org",
    "3ashiq.com",
    "www.3ashiq.com",
}

# Verified Arabic -> Turkish/Original series & movie title hints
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
    "المنظمه": "Teskilat",
    "قلب اسود": "Siyah Kalp",
    "القلب الاسود": "Siyah Kalp",
    "جبل جونول": "Gonul Dagi",
    "بهار": "Bahar",
    "الربيع": "Bahar",
    "الحفرة": "Cukur",
    "الحفره": "Cukur",
    "الثقب": "Cukur",
    "حب للايجار": "Kiralik Ask",
    "الخائن": "Sadakatsiz",
    "عديم الولاء": "Sadakatsiz",
    "التفاح الحرام": "Yasak Elma",
    "التفاحه الحرام": "Yasak Elma",
    "الازهار الحزينة": "Kirgin Cicekler",
    "من اجل عائلتي": "Kardeslerim",
    "الامانة": "Emanet",
    "اليمين": "Yemin",
    "رامو": "Ramo",
    "المعلم": "Ogretmen",
    "القرن العظيم": "Muhtesem Yuzyil",
    "حريم السلطان": "Muhtesem Yuzyil",
    "الشمال والجنوب": "Kuzey Guney",
    "عودة مهند": "Kuzey Guney",
    "العشق الاسود": "Kara Para Ask",
    "العشق الممنوع": "Ask i Memnu",
    "انت اطرق بابي": "Sen Cal Kapimi",
    "الطائر المبكر": "Erkenci Kus",
    "ابنة السفير": "Sefirin Kizi",
    "ابنه السفير": "Sefirin Kizi",
    "وادي الذئاب": "Kurtlar Vadisi",
    "قيامة ارطغرل": "Dirilis Ertugrul",
    "نهضة السلاجقة": "Uyanis Buyuk Selcuklu",
    "الب ارسلان": "Alparslan Buyuk Selcuklu",
    "شوارع اسطنبول": "Arka Sokaklar",
    "الازقة الخلفية": "Arka Sokaklar",
    "الازقه الخلفيه": "Arka Sokaklar",
    "المتوحش": "Yabani",
    "بدون حدود": "Hudutsuz Sevda",
    "حب بلا حدود": "Hudutsuz Sevda",
    "الغدار": "Gaddar",
    "العائلة": "Aile",
    "العائله": "Aile",
    "شخص اخر": "Bambaska Biri",
    "القضاء": "Yargi",
    "اسمي فرح": "Adim Farah",
    "الغراب": "Kuzgun",
    "نجمة الشمال": "Kuzey Yildizi",
    "حكاية جزيرة": "Ada Masali",
    "الفناء": "Avlu",
    "الطبيب المعجزة": "Mucize Doktor",
    "الثلاثة": "Uc Kurus",
    "ثلاثة قروش": "Uc Kurus",
    "المضطرب": "Ariza",
    "اريزو": "Ariza",
    "حكاية ليلة": "Bir Gece Masali",
    "حكايه ليله": "Bir Gece Masali",
    "الورود والذنوب": "Guller ve Gunahlar",
    "ميراث": "Emanet",
    "زهرة الثالوث": "Hercai",
    "زهره الثالوث": "Hercai",
    "حياة جديدة": "Yeni Hayat",
    "الحلم": "Ruya",
    "الماضي العزيز": "Sevgili Gecmis",
    "المفقود": "Kayip",
    "الانتقام": "Intikam",
    "حلم": "Ruya",
    "سلة الغسيل": "Kirli Sepeti",
    "السلة المتسخة": "Kirli Sepeti",
    "السجين": "Mahkum",
    "الوحش": "Yabani",
    "أمي": "Anne",
    "امي": "Anne",
    "امرأة": "Kadin",
    "امراة": "Kadin",
    "غرفة حمراء": "Kirmizi Oda",
    "الغرفة الحمراء": "Kirmizi Oda",
    "حب اعمى": "Kara Sevda",
    "العشق": "Kara Sevda",
    "جسور والجميلة": "Cesur ve Guzel",
    "في الداخل": "Icerde",
    "الداخل": "Icerde",
    "ايزيل": "Ezel",
    "بويراز كارايل": "Poyraz Karayel",
    "حبات اللؤلؤ": "Inci Taneleri",
    "عمر": "Omer",
    "صلاح الدين الايوبي": "Kudus Fatihi Selahaddin Eyyubi",
    "العميل": "Icerde",
    "حب ودموع": "Ask ve Gozyasi",
    "عائلة شاكر باشا": "Sakir Pasa Ailesi",
    "المشردون": "Sahipsizler",
    "بلا مأوى": "Sahipsizler",
    "ألف ليلة وليلة": "Binbir Gece",
    "سوق السمك": "Piyasa",
    "التوأم": "Ikizler",
    "سندباد": "Sefirin Kizi",
    "زهر الدم": "Kan Cicekleri",
    "اسير": "Esaret",
    "الاسير": "Esaret",
    "تحت الارض": "Yeralti",
    "تحت الأرض": "Yeralti",
}

# Verified Arabic -> Latin names for well-known Turkish actors (improves instant photo hits)
AR_ACTOR_MAP: Dict[str, str] = {
    "شاتاي أولوسوي": "Cagatay Ulusoy",
    "شاتاي اولوسوي": "Cagatay Ulusoy",
    "جاغتاي أولوسوي": "Cagatay Ulusoy",
    "ديميت أوزديمير": "Demet Ozdemir",
    "ديميت اوزديمير": "Demet Ozdemir",
    "بوراك أوزجيفيت": "Burak Ozcivit",
    "بوراك اوزجيفيت": "Burak Ozcivit",
    "كيفانش تاتليتوغ": "Kivanc Tatlitug",
    "كيفانج تاتليتوغ": "Kivanc Tatlitug",
    "أراس بولوت إينيملي": "Aras Bulut Iynemli",
    "اراس بولوت اينيملي": "Aras Bulut Iynemli",
    "عفراء ساراتش أوغلو": "Afra Saracoglu",
    "مارت رمضان دمير": "Mert Ramazan Demir",
    "ميرت رمضان ديمير": "Mert Ramazan Demir",
    "هاندا أرتشيل": "Hande Ercel",
    "هاندا ارتشيل": "Hande Ercel",
    "كرم بورسين": "Kerem Bursin",
    "جان يامان": "Can Yaman",
    "إنجين أكيوريك": "Engin Akyurek",
    "انجين اكيوريك": "Engin Akyurek",
    "نسليهان أتاغول": "Neslihan Atagul",
    "سيريناي ساريكايا": "Serenay Sarikaya",
    "بوراك دينيز": "Burak Deniz",
    "بينار دنيز": "Pinar Deniz",
    "بينار دينيز": "Pinar Deniz",
    "كان أورغانجي أوغلو": "Kaan Urgancioglu",
    "بيرين سات": "Beren Saat",
    "توبا بويوك أوستون": "Tuba Buyukustun",
    "أوزجي تورير": "Ozge Torer",
    "باريش أردوتش": "Baris Arduc",
    "إلتشين سانغو": "Elcin Sangu",
    "مراد يلدريم": "Murat Yildirim",
    "فهرية أفجين": "Fahriye Evcen",
    "بشرى ديفيلي": "Busra Develi",
    "نجيب ميميلي": "Necip Memili",
    "أوزان أكبابا": "Ozan Akbaba",
    "سينم أونسال": "Sinem Unsal",
    "إبراهيم تشيليكول": "Ibrahim Celikkol",
    "خالد أرغنتش": "Halit Ergenc",
    "نورغول يشيلتشاي": "Nurgul Yesilcay",
    "سيلا ترك أوغلو": "Sila Turkoglu",
    "دوغوكان غونغور": "Dogukan Gungor",
    "إيفريم ألاسيا": "Evrim Alasya",
    "باريش كيليتش": "Baris Kilic",
    "أوزجان دنيز": "Ozcan Deniz",
    "أوزجو نامال": "Ozgu Namal",
    "ألب نافروز": "Alp Navruz",
    "أكين أكينوزو": "Akin Akinozu",
    "إبرو شاهين": "Ebru Sahin",
    "إسراء بيلجيتش": "Esra Bilgic",
    "تولغا ساريتاش": "Tolga Saritas",
    "آيبوكي بوسات": "Aybuke Pusat",
    "ديميت إيفجار": "Demet Evgar",
    "محمد غونسور": "Mehmet Gunsur",
    "بوجرا جولسوي": "Bugra Gulsoy",
    "خاليد أوزغور ساري": "Halit Ozgur Sari",
    "سيماي بارلاس": "Simay Barlas",
    "مرت يازيجي أوغلو": "Mert Yazicioglu",
    "بيرتان أسلاني": "Bertan Asllani",
    "أوزجي أوزبرينتشجي": "Ozge Ozpirincci",
    "دنيز بايسال": "Deniz Baysal",
    "تشاغلار أرطغرل": "Caglar Ertugrul",
    "سركان تشاي أوغلو": "Serkan Cayoglu",
    "ألينا بوز": "Alina Boz",
    "أويكو كارايل": "Oyku Karayel",
    "يلدز تشاغري أتيكسوي": "Yildiz Cagri Atiksoy",
    "تامر قره داغلي": "Tamer Karadagli",
    "بيرسين ألتونطاش": "Birsen Altuntas",
    "فرح زينب عبدالله": "Farah Zeynep Abdullah",
    "جوكهان ألكان": "Gokhan Alkan",
    "بيرك أتان": "Berk Atan",
    "شكران أوفالي": "Sukran Ovali",
    "سيفال سام": "Sevval Sam",
    "إيدا إيجي": "Eda Ece",
    "أونور تونا": "Onur Tuna",
    "توفانا توركاي": "Tuvana Turkay",
    "أراس أيدن": "Aras Aydin",
    "حفصة نور سانجاكتوتان": "Hafsanur Sancaktutan",
    "ليلى تانلار": "Leyla Tanlar",
    "إسراء أوغور": "Esra Ugur",
    "أكين كوتش": "Ekin Koc",
    "جيمري بايسل": "Cemre Baysel",
    "ألبرين دويماز": "Alperen Duymaz",
    "مليسا باموك": "Melisa Pamuk",
    "شوكرو أوزيلديز": "Sukru Ozyildiz",
    "آسلي إنفر": "Asli Enver",
    "ميرفي ديزدار": "Merve Dizdar",
    "أوزان جوفين": "Ozan Guven",
    "بيركاي أتيش": "Berkay Ates",
    "جانسو ديري": "Cansu Dere",
    "جيم يلماز": "Cem Yilmaz",
    "كنان إميرزالي أوغلو": "Kenan Imirzalioglu",
    "هازال كايا": "Hazal Kaya",
    "براق توزكوباران": "Burak Tozkoparan",
}

# Arabic character phonetic transliteration fallback for Turkish/foreign names
AR_CHAR_TO_LATIN: Dict[str, str] = {
    "ا": "a", "أ": "a", "إ": "i", "آ": "a", "ٱ": "a",
    "ب": "b", "پ": "p", "ت": "t", "ث": "s", "ج": "c", "چ": "c",
    "ح": "h", "خ": "h", "د": "d", "ذ": "z", "ر": "r", "ز": "z",
    "ژ": "j", "س": "s", "ش": "s", "ص": "s", "ض": "d", "ط": "t",
    "ظ": "z", "ع": "a", "غ": "g", "ف": "f", "ڤ": "v", "ق": "k",
    "ك": "k", "گ": "g", "ل": "l", "م": "m", "ن": "n", "ه": "e",
    "ة": "e", "و": "o", "ؤ": "o", "ي": "i", "ى": "a", "ئ": "i",
    "ء": "", "ـ": "",
}

_STOP_REQUESTED = False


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


def atomic_save_json(path: Path, data: Any) -> bool:
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix(path.suffix + f".{os.getpid()}.tmp")
        with tmp.open("w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=2)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, path)
        return True
    except Exception:
        return False


def http_get_text(url: str, timeout: float = 10.0) -> Optional[str]:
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


def strip_html(raw: str) -> str:
    txt = re.sub(r"<br\s*/?>", " ", str(raw or ""), flags=re.I)
    txt = re.sub(r"<[^>]+>", " ", txt)
    txt = html_lib.unescape(txt)
    txt = re.sub(r"\s+", " ", txt).strip()
    return txt


def is_truncated_or_bad_story(raw: str) -> bool:
    t = str(raw or "").strip()
    if len(t) < 45:
        return True
    if t.endswith("…") or t.endswith("..."):
        return True
    bad_markers = ("شوف لايف", "قصة عشق", "3isk", "3ashiq", "تحميل حصريا", "مشاهدة وتحميل")
    return any(b in t for b in bad_markers) and len(t) < 200


def fetch_full_arabic_story_from_source(url: str) -> Optional[str]:
    if not url or "shooflive" not in url.lower():
        return None
    page_html = http_get_text(url, timeout=10.0)
    if not page_html:
        return None
    candidates: List[str] = []
    # 1. Primary full-length story containers on shooflive.vip (#kz-story / .wp-st / .st-bx)
    for pat in (
        r'id=["\']kz-story["\'][^>]*>([\s\S]{30,3500}?)</div>',
        r'class=["\'][^"\']*\bwp-st\b[^"\']*["\'][^>]*>([\s\S]{30,3500}?)</div>',
        r'class=["\'][^"\']*\bst-bx\b[^"\']*["\'][^>]*>([\s\S]{30,3500}?)</div>',
    ):
        for m in re.finditer(pat, page_html, flags=re.I):
            cleaned = strip_html(m.group(1))
            cleaned = re.sub(r"(?:تابعوا|اشترك|اقرأ المزيد).*$", "", cleaned, flags=re.I).strip()
            cleaned = cleaned.replace("شوف لايف", "ميمي").replace("قصة عشق", "ميمي")
            if len(cleaned) >= 45:
                candidates.append(cleaned)
    # 2. JSON-LD description
    for jm in re.finditer(r'"description"\s*:\s*"((?:\\.|[^"\\]){40,2000})"', page_html):
        try:
            desc = strip_html(json.loads(f'"{jm.group(1)}"'))
            if len(desc) >= 45:
                candidates.append(desc)
        except Exception:
            pass
    if not candidates:
        return None
    candidates.sort(key=lambda s: (1 if (s.endswith("…") or s.endswith("...")) else 0, -len(s)))
    return candidates[0]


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
        url = f"{LOCAL_API_BASE}{path}"
        req = urllib.request.Request(url, method="POST", data=b"{}", headers={"Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return int(resp.status)
    except Exception:
        return None


def http_get_local(path: str, timeout: float = 15.0) -> Optional[int]:
    try:
        url = f"{LOCAL_API_BASE}{path}"
        req = urllib.request.Request(url, headers={"User-Agent": "MimiPythonHealer/1.0"})
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            resp.read(2048)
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
    s = re.sub(r"\b(مدبلج|مدبلجة|مترجم|مترجمة|كامل|كاملة|اون\s*لاين|أون\s*لاين|hd|4k|uhd|web-?dl|bluray)\b", " ", s, flags=re.I)
    s = normalize_text(s)
    s = re.sub(r"[^\w\s\u0600-\u06FF]", " ", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def is_valid_image_url(url: str) -> bool:
    if not url or not isinstance(url, str):
        return False
    try:
        parsed = urllib.parse.urlparse(url)
        if parsed.scheme != "https":
            return False
        host = (parsed.hostname or "").lower()
        if host not in ALLOWED_IMAGE_HOSTS:
            return False
        pl = parsed.path.lower()
        if pl.endswith(".svg") or any(x in pl for x in ("nopicture", "no_image", "placeholder", "flag_of", "commons-logo")):
            return False
        return True
    except Exception:
        return False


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
                r"\b(mosalsal|moslsal|series|tvshow|tv|watch|online|hd|4k|turk|turkish|arabic|madblj|madblag|mudablaj|modablaj|mdblj|mutarjam|mtrjm|motarjam|full|kamel|kamil|episode|ep|season|part|s\d+|20\d{2}|film|movie|arabic-sub)\b",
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


def title_candidates_for_work(title: str, url: str) -> List[str]:
    cands: List[str] = []
    # 1. Exact known Arabic -> Turkish mapping
    t_key = normalize_title_key(title)
    for ar_k, tr_v in KNOWN_AR_TO_TR.items():
        kn = normalize_title_key(ar_k)
        if kn and (t_key == kn or t_key.startswith(kn + " ") or kn in t_key):
            cands.append(tr_v)
            break
    # 2. Extract any Latin phrase in title
    latin_in_title = re.findall(r"[A-Za-z][A-Za-z0-9\s:'\-]{2,40}", title or "")
    for phrase in latin_in_title:
        cleaned = re.sub(r"\b(HD|4K|UHD|WEB|DL|Ep|Episode|Season|Part|S\d+)\b", "", phrase, flags=re.I).strip()
        if len(cleaned) >= 3:
            cands.append(cleaned)
    # 3. Extract slug from URL
    cands.extend(slug_candidates_from_url(url))
    # 4. Arabic cleaned title as last resort (works for some IMDb entries)
    if t_key and len(t_key) >= 3:
        cands.append(t_key)
    seen = set()
    uniq: List[str] = []
    for c in cands:
        k = normalize_text(c)
        if k and k not in seen:
            seen.add(k)
            uniq.append(c)
    return uniq


def actor_search_queries(name: str) -> List[str]:
    cands: List[str] = []
    clean = str(name or "").strip()
    if not clean or len(clean) < 3:
        return cands
    # Pure Latin name already
    if re.search(r"^[A-Za-zÇĞİÖŞÜçğıöşü\s.\-']+$", clean):
        return [clean]
    norm = normalize_text(clean)
    # Check curated map
    for ar_k, lat_v in AR_ACTOR_MAP.items():
        if normalize_text(ar_k) == norm:
            return [lat_v]
    # Also try raw Arabic (IMDb occasionally indexes Arabic aliases)
    cands.append(clean)
    # Basic phonetic transliteration for Turkish/foreign names
    trans = []
    for ch in clean:
        if ch in AR_CHAR_TO_LATIN:
            trans.append(AR_CHAR_TO_LATIN[ch])
        elif ch.isascii() and (ch.isalpha() or ch == " "):
            trans.append(ch)
    latin_guess = re.sub(r"\s+", " ", "".join(trans)).strip()
    if len(latin_guess) >= 4 and len(latin_guess.split()) >= 2:
        cands.append(latin_guess)
    return cands


def token_overlap_score(a: str, b: str) -> float:
    na = normalize_text(a)
    nb = normalize_text(b)
    if not na or not nb:
        return 0.0
    if na == nb:
        return 1.0
    if na in nb or nb in na:
        return 0.85
    ta = set(t for t in na.split() if len(t) >= 2)
    tb = set(t for t in nb.split() if len(t) >= 2)
    if not ta or not tb:
        return 0.0
    inter = len(ta & tb)
    return inter / max(len(ta), len(tb))


def imdb_suggest_search(query: str) -> List[Dict[str, Any]]:
    q = str(query or "").strip()
    if len(q) < 2:
        return []
    first = re.sub(r"[^a-z0-9]", "", q.lower())
    if not first:
        return []
    c = first[0]
    encoded = urllib.parse.quote(q)
    url = f"https://v3.sg.media-imdb.com/suggestion/{c}/{encoded}.json"
    data = http_get_json(url, timeout=7.0)
    if isinstance(data, dict) and isinstance(data.get("d"), list):
        return data["d"]
    return []


def fetch_cinemeta_rating(imdb_id: str, is_movie: bool) -> Optional[Dict[str, Any]]:
    kind = "movie" if is_movie else "series"
    url = f"https://v3-cinemeta.strem.io/meta/{kind}/{urllib.parse.quote(imdb_id)}.json"
    data = http_get_json(url, timeout=7.0)
    if isinstance(data, dict) and isinstance(data.get("meta"), dict):
        return data["meta"]
    return None


def fetch_tvmaze_show_and_cast(query: str) -> Optional[Dict[str, Any]]:
    encoded = urllib.parse.quote(query)
    hits = http_get_json(f"https://api.tvmaze.com/search/shows?q={encoded}", timeout=7.0)
    if not isinstance(hits, list) or not hits:
        return None
    best_show = None
    best_score = 0.0
    for h in hits[:5]:
        show = h.get("show") or {}
        name = show.get("name") or ""
        score = token_overlap_score(query, name)
        if score > best_score:
            best_score = score
            best_show = show
    if not best_show or best_score < 0.72:
        return None
    sid = best_show.get("id")
    if not sid:
        return best_show
    full = http_get_json(f"https://api.tvmaze.com/shows/{sid}?embed=cast", timeout=7.0)
    return full if isinstance(full, dict) else best_show


def fetch_actor_photo_remote(name: str) -> Optional[str]:
    queries = actor_search_queries(name)
    for q in queries:
        # 1. Try IMDb Suggestion (best high-res portraits for Turkish actors)
        hits = imdb_suggest_search(q)
        for item in hits[:4]:
            iid = str(item.get("id") or "")
            if not iid.startswith("nm"):
                continue
            label = str(item.get("l") or "")
            if token_overlap_score(q, label) >= 0.6:
                img = (item.get("i") or {}).get("imageUrl") or ""
                if is_valid_image_url(img):
                    # Convert huge raw Amazon images to crisp 360px portrait thumbnail for fast mobile loads
                    if "m.media-amazon.com" in img and "._V1_" in img:
                        img = re.sub(r"\._V1_.*?\.(jpg|png|jpeg)$", r"._V1_UY440_CR0,0,320,440_AL_.\1", img, flags=re.I)
                    return img
        # 2. Try TVMaze people search
        encoded = urllib.parse.quote(q)
        people = http_get_json(f"https://api.tvmaze.com/search/people?q={encoded}", timeout=6.0)
        if isinstance(people, list):
            for entry in people[:4]:
                p = entry.get("person") or {}
                pname = str(p.get("name") or "")
                if token_overlap_score(q, pname) >= 0.6:
                    img = ((p.get("image") or {}).get("medium") or (p.get("image") or {}).get("original") or "")
                    if is_valid_image_url(img):
                        return img
        time.sleep(0.08)
    return None


def dedupe_catalog_non_destructive(catalog: Dict[str, Any]) -> Tuple[int, int]:
    """Merges duplicate series/movies/episodes without losing ANY episodes, cast, story, or photos."""
    series_map = catalog.get("series")
    movies_map = catalog.get("movies")
    latest_list = catalog.get("latestEpisodes")
    removed = 0
    healed_eps = 0

    if isinstance(series_map, dict):
        merged_series: Dict[str, Dict[str, Any]] = {}
        for k, entry in list(series_map.items()):
            if not isinstance(entry, dict):
                continue
            ck = canonical_url(entry.get("url") or k)
            if not ck:
                continue
            if ck not in merged_series:
                merged_series[ck] = entry
            else:
                removed += 1
                keep = merged_series[ck]
                # Merge episodes by canonical URL (non-destructive)
                ep_map: Dict[str, Dict[str, Any]] = {}
                for ep in (keep.get("episodes") or []) + (entry.get("episodes") or []):
                    if isinstance(ep, dict) and ep.get("url"):
                        ek = canonical_url(ep["url"])
                        if ek not in ep_map:
                            ep_map[ek] = ep
                if len(ep_map) > len(keep.get("episodes") or []):
                    keep["episodes"] = list(ep_map.values())
                    keep["episodeCount"] = len(keep["episodes"])
                    healed_eps += 1
                # Keep richest story, poster, castLinks
                if len(str(entry.get("story") or "")) > len(str(keep.get("story") or "")):
                    keep["story"] = entry["story"]
                if not keep.get("poster") and entry.get("poster"):
                    keep["poster"] = entry["poster"]
                if len(entry.get("castLinks") or []) > len(keep.get("castLinks") or []):
                    keep["castLinks"] = entry["castLinks"]
                    keep["cast"] = [c.get("name") for c in entry["castLinks"] if isinstance(c, dict) and c.get("name")]
        if removed > 0:
            catalog["series"] = merged_series

    if isinstance(movies_map, dict):
        seen_m: Dict[str, Dict[str, Any]] = {}
        for k, entry in list(movies_map.items()):
            if not isinstance(entry, dict):
                continue
            ck = canonical_url(entry.get("url") or k)
            if not ck:
                continue
            if ck not in seen_m:
                seen_m[ck] = entry
            else:
                removed += 1
                keep = seen_m[ck]
                if not keep.get("poster") and entry.get("poster"):
                    keep["poster"] = entry["poster"]
                if len(str(entry.get("story") or "")) > len(str(keep.get("story") or "")):
                    keep["story"] = entry["story"]
        catalog["movies"] = seen_m

    if isinstance(latest_list, list):
        seen_l = set()
        new_latest = []
        for ep in latest_list:
            if not isinstance(ep, dict) or not ep.get("url"):
                continue
            ek = canonical_url(ep["url"])
            if ek in seen_l:
                removed += 1
                continue
            seen_l.add(ek)
            new_latest.append(ep)
        catalog["latestEpisodes"] = new_latest

    return removed, healed_eps


def enrich_ratings_and_cast_for_work(
    title: str,
    url: str,
    is_movie: bool,
    ratings_store: Dict[str, Any],
    actor_index: Dict[str, Any],
    series_entry: Optional[Dict[str, Any]] = None,
) -> Tuple[bool, int]:
    """Returns (rating_added, actor_photos_added)."""
    ck = canonical_url(url)
    tk = normalize_title_key(title)
    now_ms = int(time.time() * 1000)

    cands = title_candidates_for_work(title, url)
    # Also extract Latin original title from the full Arabic story (e.g. "يروي مسلسل المراسل التركي Muhabir قصة...")
    story_txt = str((series_entry or {}).get("story") or (series_entry or {}).get("description") or "")
    for phrase in re.findall(r"\b([A-Z][A-Za-zÇĞİÖŞÜçğıöşü']+(?:\s+[A-Z0-9][A-Za-zÇĞİÖŞÜçğıöşü']+){0,4})\b", story_txt):
        if len(phrase) >= 4 and phrase.lower() not in ("netflix", "disney", "amazon", "hulu", "imdb", "mimi"):
            if phrase not in cands:
                cands.insert(0, phrase)
    if not cands:
        return False, 0

    imdb_id: Optional[str] = None
    tvmaze_rating: Optional[float] = None
    tvmaze_id: Optional[int] = None
    imdb_rating: Optional[float] = None
    genres: List[str] = []
    year: Optional[int] = None
    runtime: Optional[str] = None
    country: Optional[str] = None
    matched_title: Optional[str] = None
    overview: Optional[str] = None
    photos_added = 0

    for cand in cands[:4]:
        # 1. TVMaze (series only) — gives rating + imdb_id + summary + REAL CAST PHOTOS!
        if not is_movie:
            show = fetch_tvmaze_show_and_cast(cand)
            if show:
                tvmaze_id = show.get("id")
                matched_title = show.get("name") or matched_title
                avg = (show.get("rating") or {}).get("average")
                if isinstance(avg, (int, float)) and 0 < avg <= 10:
                    tvmaze_rating = round(float(avg), 1)
                if show.get("summary"):
                    ov = strip_html(show["summary"])
                    if len(ov) >= 35:
                        overview = ov
                ext = show.get("externals") or {}
                if ext.get("imdb"):
                    imdb_id = str(ext["imdb"])
                if isinstance(show.get("genres"), list) and show["genres"]:
                    genres = [str(g) for g in show["genres"][:5]]
                prem = str(show.get("premiered") or "")
                if len(prem) >= 4 and prem[:4].isdigit():
                    year = int(prem[:4])
                if show.get("averageRuntime"):
                    runtime = f"{show['averageRuntime']} د"
                net_c = ((show.get("network") or {}).get("country") or {}).get("name") or ""
                if net_c:
                    country = "تركيا" if net_c == "Turkey" else net_c
                # Attach REAL actor photos from TVMaze cast embed!
                embedded_cast = (show.get("_embedded") or {}).get("cast") or []
                if embedded_cast:
                    actors_map = actor_index.setdefault("actors", {})
                    for cm in embedded_cast:
                        person = cm.get("person") or {}
                        pname = str(person.get("name") or "").strip()
                        pimg = (person.get("image") or {}).get("medium") or (person.get("image") or {}).get("original") or ""
                        if not pname or not is_valid_image_url(pimg):
                            continue
                        pnorm = normalize_text(pname)
                        if pnorm in actors_map:
                            if not actors_map[pnorm].get("photoUrl"):
                                actors_map[pnorm]["photoUrl"] = pimg
                                actors_map[pnorm]["updatedAt"] = now_ms
                                photos_added += 1
                        # Also match inside series_entry castLinks by exact or fuzzy name
                        if series_entry and isinstance(series_entry.get("castLinks"), list):
                            for cl in series_entry["castLinks"]:
                                if not isinstance(cl, dict) or cl.get("photoUrl"):
                                    continue
                                cname = str(cl.get("name") or "")
                                lat_c = actor_search_queries(cname)
                                if any(token_overlap_score(lc, pname) >= 0.65 for lc in lat_c):
                                    cl["photoUrl"] = pimg
                                    photos_added += 1
                if imdb_id or tvmaze_rating:
                    break

        # 2. IMDb suggestion to find tt... ID if still missing
        if not imdb_id:
            hits = imdb_suggest_search(cand)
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
                if token_overlap_score(cand, label) >= 0.65:
                    imdb_id = iid
                    matched_title = matched_title or label
                    if not year and isinstance(item.get("y"), int):
                        year = item["y"]
                    break

        if imdb_id:
            break
        time.sleep(0.08)

    # 3. Fetch exact IMDb rating + full plot description from Cinemeta
    if imdb_id:
        meta = fetch_cinemeta_rating(imdb_id, is_movie=is_movie)
        if meta:
            raw_r = meta.get("imdbRating")
            try:
                rv = float(raw_r)
                if 0 < rv <= 10:
                    imdb_rating = round(rv, 1)
            except Exception:
                pass
            if not overview and meta.get("description"):
                ov = strip_html(meta["description"])
                if len(ov) >= 35:
                    overview = ov
            if not genres and isinstance(meta.get("genres"), list):
                genres = [str(g) for g in meta["genres"][:5]]
            if not year and meta.get("year"):
                m = re.search(r"(19|20)\d{2}", str(meta["year"]))
                if m:
                    year = int(m.group(0))
            if not runtime and meta.get("runtime"):
                runtime = str(meta["runtime"])
            if not country and meta.get("country"):
                cval = str(meta["country"])
                country = "تركيا" if "turkey" in cval.lower() else cval.split(",")[0].strip()
            matched_title = matched_title or str(meta.get("name") or "")

    if not imdb_rating and not tvmaze_rating:
        return False, photos_added

    info: Dict[str, Any] = {
        "source": "imdb" if imdb_rating else "tvmaze",
        "updatedAt": now_ms,
    }
    if imdb_rating:
        info["imdbRating"] = imdb_rating
    if imdb_id:
        info["imdbId"] = imdb_id
    if tvmaze_rating:
        info["tvmazeRating"] = tvmaze_rating
    if tvmaze_id:
        info["tvmazeId"] = tvmaze_id
    if genres:
        info["genres"] = genres
    if year:
        info["year"] = year
    if runtime:
        info["runtime"] = runtime
    if country:
        info["country"] = country
    if matched_title:
        info["matchedTitle"] = matched_title
    if overview:
        info["overview"] = overview

    ratings_store.setdefault("byUrl", {})[ck] = info
    if tk:
        ratings_store.setdefault("byTitle", {})[tk] = info
    if matched_title:
        mk = normalize_title_key(matched_title)
        if mk:
            ratings_store["byTitle"][mk] = info
    return True, photos_added


def run_cycle(
    max_heals: int = 6,
    max_ratings: int = 12,
    max_actors: int = 24,
    skip_local_http: bool = False,
) -> Dict[str, Any]:
    started_at = time.time()
    summary: Dict[str, Any] = {
        "ok": True,
        "startedAt": int(started_at * 1000),
        "completedAt": 0,
        "durationMs": 0,
        "serverHealthy": False,
        "seriesTotal": 0,
        "moviesTotal": 0,
        "latestEpisodesTotal": 0,
        "seriesMissingEpisodesBefore": 0,
        "episodesHealedRequests": 0,
        "duplicatesMerged": 0,
        "ratingsAdded": 0,
        "ratingsTotal": 0,
        "actorPhotosAdded": 0,
        "actorPhotosTotal": 0,
        "actorsTotal": 0,
        "errors": [],
    }

    # 1. Server health & fresh home sync trigger
    if not skip_local_http:
        code = http_get_local("/api/site-config", timeout=5.0)
        summary["serverHealthy"] = code == 200
        if summary["serverHealthy"]:
            http_get_local("/api/home?refresh=1", timeout=15.0)

    # 2. Load persistent JSON stores
    catalog = load_json(FULL_CATALOG_PATH, {"series": {}, "movies": {}, "latestEpisodes": []})
    actor_index = load_json(ACTOR_INDEX_PATH, {"version": 1, "updatedAt": 0, "actors": {}})
    ratings_store = load_json(GLOBAL_RATINGS_PATH, {"version": 1, "updatedAt": 0, "byUrl": {}, "byTitle": {}})

    catalog_dirty = False
    actors_dirty = False
    ratings_dirty = False

    # 3. Non-destructive deduplication
    removed, merged_eps = dedupe_catalog_non_destructive(catalog)
    if removed > 0 or merged_eps > 0:
        catalog_dirty = True
        summary["duplicatesMerged"] = removed

    series_dict = catalog.get("series") if isinstance(catalog.get("series"), dict) else {}
    movies_dict = catalog.get("movies") if isinstance(catalog.get("movies"), dict) else {}
    latest_list = catalog.get("latestEpisodes") if isinstance(catalog.get("latestEpisodes"), list) else []

    summary["seriesTotal"] = len(series_dict)
    summary["moviesTotal"] = len(movies_dict)
    summary["latestEpisodesTotal"] = len(latest_list)

    # 4. Detect and heal missing episodes via local server scraper
    missing_ep_series = [
        entry for entry in series_dict.values()
        if isinstance(entry, dict) and entry.get("url") and len(entry.get("episodes") or []) == 0
    ]
    summary["seriesMissingEpisodesBefore"] = len(missing_ep_series)
    if summary["serverHealthy"] and missing_ep_series:
        for entry in missing_ep_series[:max_heals]:
            if _STOP_REQUESTED:
                break
            surl = str(entry["url"])
            status = http_get_local(f"/api/series?url={urllib.parse.quote(surl, safe='')}", timeout=20.0)
            if status == 200:
                summary["episodesHealedRequests"] += 1
            time.sleep(0.25)

    # 4b. Continuously fetch full untruncated Arabic stories for BOTH series AND movies (#kz-story)
    #     Also rolls over older works every cycle without losing any existing richer story.
    stories_updated = 0
    story_checked = ratings_store.setdefault("_storyCheckedAt", {})
    now_ms = int(time.time() * 1000)
    story_retry_ms = 12 * 3600 * 1000
    story_queue: List[Tuple[str, Dict[str, Any]]] = []
    for k, entry in series_dict.items():
        if not isinstance(entry, dict) or not entry.get("url"):
            continue
        cur_story = str(entry.get("story") or "")
        if is_truncated_or_bad_story(cur_story) and (now_ms - int(story_checked.get(canonical_url(entry["url"])) or 0) > story_retry_ms):
            story_queue.append(("series", entry))
    for k, entry in movies_dict.items():
        if not isinstance(entry, dict) or not entry.get("url"):
            continue
        cur_story = str(entry.get("description") or entry.get("story") or "")
        if is_truncated_or_bad_story(cur_story) and (now_ms - int(story_checked.get(canonical_url(entry["url"])) or 0) > story_retry_ms):
            story_queue.append(("movie", entry))
    for kind, entry in story_queue[:10]:
        if _STOP_REQUESTED:
            break
        ck_s = canonical_url(str(entry["url"]))
        story_checked[ck_s] = now_ms
        ratings_dirty = True
        full_story = fetch_full_arabic_story_from_source(str(entry["url"]))
        if full_story:
            prev = str(entry.get("story") if kind == "series" else entry.get("description") or "")
            # Non-destructive: only update if fuller/non-truncated
            prev_trunc = prev.endswith("…") or prev.endswith("...")
            if not prev or (prev_trunc and not full_story.endswith("…")) or len(full_story) > len(prev) + 15:
                if kind == "series":
                    entry["story"] = full_story
                else:
                    entry["description"] = full_story
                    entry["story"] = full_story
                catalog_dirty = True
                stories_updated += 1
        time.sleep(0.15)
    summary["storiesUpdated"] = stories_updated

    # 4c. Rolling refresh of OLD series episodes/data so older works stay continuously updated
    if summary["serverHealthy"] and series_dict:
        old_series = sorted(
            [e for e in series_dict.values() if isinstance(e, dict) and e.get("url")],
            key=lambda e: int(e.get("lastCheckedAt") or 0),
        )
        for entry in old_series[:2]:
            if _STOP_REQUESTED:
                break
            surl = str(entry["url"])
            http_get_local(f"/api/series?url={urllib.parse.quote(surl, safe='')}", timeout=18.0)
            entry["lastCheckedAt"] = now_ms
            catalog_dirty = True
            time.sleep(0.2)

    # 5. Enrich global ratings (IMDb + TVMaze) + TVMaze cast portraits + full overviews
    stale_ms = 7 * 24 * 3600 * 1000
    by_url = ratings_store.setdefault("byUrl", {})
    by_title = ratings_store.setdefault("byTitle", {})

    work_queue: List[Tuple[bool, Dict[str, Any]]] = []
    for entry in series_dict.values():
        if not isinstance(entry, dict) or not entry.get("url") or not entry.get("title"):
            continue
        ck = canonical_url(entry["url"])
        existing = by_url.get(ck)
        if not existing or (now_ms - int(existing.get("updatedAt") or 0) > stale_ms):
            work_queue.append((False, entry))
    for entry in movies_dict.values():
        if not isinstance(entry, dict) or not entry.get("url") or not entry.get("title"):
            continue
        ck = canonical_url(entry["url"])
        existing = by_url.get(ck)
        if not existing or (now_ms - int(existing.get("updatedAt") or 0) > stale_ms):
            work_queue.append((True, entry))

    ratings_added = 0
    photos_added = 0
    for is_movie, entry in work_queue[:max_ratings]:
        if _STOP_REQUESTED:
            break
        try:
            r_ok, p_cnt = enrich_ratings_and_cast_for_work(
                title=str(entry.get("title") or ""),
                url=str(entry.get("url") or ""),
                is_movie=is_movie,
                ratings_store=ratings_store,
                actor_index=actor_index,
                series_entry=None if is_movie else entry,
            )
            if r_ok:
                ratings_added += 1
                ratings_dirty = True
            if p_cnt > 0:
                photos_added += p_cnt
                actors_dirty = True
                catalog_dirty = True
        except Exception as exc:
            summary["errors"].append(f"rating:{str(exc)[:80]}")
        time.sleep(0.12)

    # 6. Enrich REAL actor photos directly from IMDb & TVMaze for missing actors
    actors_map = actor_index.setdefault("actors", {})
    missing_actors: List[Tuple[int, str, Dict[str, Any]]] = []
    for akey, aentry in actors_map.items():
        if not isinstance(aentry, dict):
            continue
        if aentry.get("photoUrl"):
            continue
        aname = str(aentry.get("name") or "").strip()
        if not aname or len(aname) < 3:
            continue
        works_count = len(aentry.get("works") or [])
        missing_actors.append((works_count, akey, aentry))
    # Prioritize actors with the most works on the platform
    missing_actors.sort(key=lambda x: x[0], reverse=True)

    # Track already-checked actors in memory via a lightweight timestamp so we don't retry every 60s
    checked_actors = ratings_store.setdefault("_actorCheckedAt", {})
    actor_retry_ms = 6 * 3600 * 1000
    tried = 0
    for _wc, akey, aentry in missing_actors:
        if _STOP_REQUESTED or tried >= max_actors:
            break
        last_try = int(checked_actors.get(akey) or 0)
        if now_ms - last_try < actor_retry_ms:
            continue
        checked_actors[akey] = now_ms
        ratings_dirty = True
        tried += 1
        photo = fetch_actor_photo_remote(str(aentry.get("name") or ""))
        if photo:
            aentry["photoUrl"] = photo
            aentry["updatedAt"] = now_ms
            photos_added += 1
            actors_dirty = True
            # Also propagate to matching series castLinks inside full-catalog.json
            anorm = normalize_text(aentry.get("name") or "")
            for s_entry in series_dict.values():
                if not isinstance(s_entry, dict) or not isinstance(s_entry.get("castLinks"), list):
                    continue
                for cl in s_entry["castLinks"]:
                    if isinstance(cl, dict) and not cl.get("photoUrl") and normalize_text(cl.get("name") or "") == anorm:
                        cl["photoUrl"] = photo
                        catalog_dirty = True
        time.sleep(0.1)

    # 7. Atomically save updated files & notify server to hot-reload
    if ratings_dirty:
        ratings_store["updatedAt"] = now_ms
        atomic_save_json(GLOBAL_RATINGS_PATH, ratings_store)
    if actors_dirty:
        actor_index["updatedAt"] = now_ms
        atomic_save_json(ACTOR_INDEX_PATH, actor_index)
    if catalog_dirty:
        catalog["updatedAt"] = now_ms
        atomic_save_json(FULL_CATALOG_PATH, catalog)

    if not skip_local_http and summary["serverHealthy"] and (ratings_dirty or actors_dirty or catalog_dirty or summary["episodesHealedRequests"] > 0):
        http_post_local("/api/internal/reload-indexes", timeout=5.0)

    total_photos = sum(1 for a in actors_map.values() if isinstance(a, dict) and a.get("photoUrl"))
    summary["ratingsAdded"] = ratings_added
    summary["ratingsTotal"] = len(by_url)
    summary["actorPhotosAdded"] = photos_added
    summary["actorPhotosTotal"] = total_photos
    summary["actorsTotal"] = len(actors_map)
    summary["completedAt"] = int(time.time() * 1000)
    summary["durationMs"] = int((time.time() - started_at) * 1000)
    summary["errors"] = summary["errors"][:10]

    atomic_save_json(STATUS_PATH, summary)
    return summary


def main() -> int:
    parser = argparse.ArgumentParser(description="MIMI TV Autonomous Catalog Healer & Enricher")
    parser.add_argument("--daemon", action="store_true", help="Run continuously every --interval seconds")
    parser.add_argument("--once", action="store_true", help="Run a single audit/heal/enrich cycle and exit")
    parser.add_argument("--interval", type=int, default=60, help="Loop interval in seconds (default: 60)")
    parser.add_argument("--max-heals", type=int, default=6, help="Max missing-episode series healed per cycle")
    parser.add_argument("--max-ratings", type=int, default=14, help="Max works queried for global ratings per cycle")
    parser.add_argument("--max-actors", type=int, default=24, help="Max actors queried for real photos per cycle")
    parser.add_argument("--skip-local-http", action="store_true", help="Operate purely on local data files")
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
            res = run_cycle(
                max_heals=args.max_heals,
                max_ratings=args.max_ratings,
                max_actors=args.max_actors,
                skip_local_http=args.skip_local_http,
            )
            print(json.dumps(res, ensure_ascii=False))
            return 0

        interval = max(30, args.interval)
        while not _STOP_REQUESTED:
            try:
                run_cycle(
                    max_heals=args.max_heals,
                    max_ratings=args.max_ratings,
                    max_actors=args.max_actors,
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
