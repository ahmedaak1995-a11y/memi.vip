import fs from 'fs';
import path from 'path';
import type {CastMember, MediaItem} from '../src/types.ts';
import {
  getAllIndexedActors,
  getActorIndexStats,
  normalizeActorName,
  recordWorkCast,
  setActorPhotoByName,
} from './actorIndex.ts';
import {
  getIndexedSeriesListForEnrichment,
  saveFullCatalogToDisk,
  updateSeriesCastInIndex,
} from './fullCatalogCrawler.ts';

const ALLOWED_WIKI_HOSTS = new Set([
  'ar.wikipedia.org',
  'tr.wikipedia.org',
  'en.wikipedia.org',
  'www.wikidata.org',
  'commons.wikimedia.org',
]);

const ALLOWED_IMAGE_HOSTS = new Set([
  'upload.wikimedia.org',
  'thumb.wikimedia.org',
  'static.tvmaze.com',
  'm.media-amazon.com',
  '3ashiq.com',
  'www.3ashiq.com',
]);

const USER_AGENT = 'MimiTVPlatform/1.0 (https://mimi.tv; contact@mimi.tv)';

export interface ActorEnricherProgress {
  running: boolean;
  totalSeries: number;
  processedSeries: number;
  seriesEnriched: number;
  actorsAdded: number;
  photosResolved: number;
  currentSeries: string;
  lastMessage: string;
  startedAt: number | null;
  completedAt: number | null;
}

const enricherProgress: ActorEnricherProgress = {
  running: false,
  totalSeries: 0,
  processedSeries: 0,
  seriesEnriched: 0,
  actorsAdded: 0,
  photosResolved: 0,
  currentSeries: '',
  lastMessage: 'جاهز لإثراء أسماء الممثلين وصورهم من المصادر الموثوقة',
  startedAt: null,
  completedAt: null,
};

let activeEnrichPromise: Promise<ActorEnricherProgress> | null = null;

export function getActorEnricherStatus(): ActorEnricherProgress {
  return {...enricherProgress};
}

function isAllowedImageUrl(raw?: string): boolean {
  if (!raw || typeof raw !== 'string') return false;
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    if (!ALLOWED_IMAGE_HOSTS.has(host)) return false;
    const pathLower = u.pathname.toLowerCase();
    if (
      pathLower.endsWith('.svg') ||
      /commons-logo|flag_of|question_book|edit-clear|stub|no_image|placeholder/i.test(pathLower)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function fetchWikiJson(url: string, timeoutMs = 10000): Promise<Record<string, unknown> | null> {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' || !ALLOWED_WIKI_HOSTS.has(u.hostname.toLowerCase())) {
      return null;
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(u.toString(), {
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'application/json',
        },
        signal: ctrl.signal,
      });
      if (!res.ok) return null;
      return (await res.json()) as Record<string, unknown>;
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return null;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function cleanArabicSeriesQuery(title: string): string {
  return String(title || '')
    .replace(/^\s*(مسلسل|فيلم|انمي|أنمي|كرتون|برنامج)\s+/i, '')
    .replace(/\s+(مدبلج|مترجم|كامل|كاملة|اون\s*لاين|أون\s*لاين|HD|4K|جودة\s*عالية).*$/i, '')
    .replace(/\s*(الموسم|الجزء)\s+[\u0600-\u06FF\d]+.*$/i, '')
    .replace(/[\-|–—:()\[\]]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractLatinTitleFromUrlOrStory(seriesUrl: string, story?: string): string[] {
  const candidates: string[] = [];

  // 1. Check story/description for Latin titles (e.g. "Seviyor Sevmiyor" or "Ask ve Gozyasi")
  if (story) {
    const quotedMatches = story.match(/["""«»]([A-Za-zÇĞİÖŞÜçğıöşü][A-Za-zÇĞİÖŞÜçğıöşü0-9\s:'\-]{2,42})["""«»]/g) || [];
    for (const m of quotedMatches) {
      const clean = m.replace(/["""«»]/g, '').trim();
      if (clean.length >= 3 && !/http|www|3isk|3ashiq|mimi/i.test(clean)) {
        candidates.push(clean);
      }
    }
  }

  // 2. Decode slug from 3ashiq.com URL
  try {
    const u = new URL(seriesUrl);
    const parts = u.pathname.split('/').filter(Boolean);
    const rawSlug = decodeURIComponent(parts[parts.length - 1] || '');
    // Ignore pure-Arabic slugs here
    if (/[a-zA-Z]{3,}/.test(rawSlug)) {
      const cleaned = rawSlug
        .replace(/[-_]+/g, ' ')
        .replace(/\b(mosalsal|moslsal|series|tvshow|tv|watch|online|hd|turk|turkish|arabic|madblj|madblag|mudablaj|modablaj|mdblj|mutarjam|mtrjm|motarjam|full|kamel|kamil|episode|ep|season|part|s\d+|20\d{2})\b/gi, ' ')
        .replace(/\b\d+\b/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (cleaned.length >= 3 && !/^m\s*$/i.test(cleaned)) {
        candidates.push(cleaned);
      }
    }
  } catch {
    // Ignore malformed URL
  }

  return [...new Set(candidates)];
}

function normalizeForTitleMatch(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ç/g, 'c')
    .replace(/ğ/g, 'g')
    .replace(/ı/g, 'i')
    .replace(/ö/g, 'o')
    .replace(/ş/g, 's')
    .replace(/ü/g, 'u')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\b(مسلسل|فيلم|dizi|film|tv|series)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function titleMatchScore(queryTitle: string, candidatePageTitle: string): number {
  const q = normalizeForTitleMatch(queryTitle);
  const c = normalizeForTitleMatch(candidatePageTitle);
  if (!q || !c) return 0;
  if (q === c) return 100;
  if (c.startsWith(q) && c.length <= q.length + 14) return 88;
  if (q.startsWith(c) && q.length <= c.length + 14) return 80;

  const qTokens = q.split(' ').filter((t) => t.length >= 2);
  const cTokens = new Set(c.split(' ').filter((t) => t.length >= 2));
  if (qTokens.length === 0 || cTokens.size === 0) return 0;

  let overlap = 0;
  for (const tok of qTokens) {
    if (cTokens.has(tok)) overlap += 1;
  }
  const ratio = overlap / Math.max(qTokens.length, cTokens.size);
  if (overlap === qTokens.length && ratio >= 0.6) return 82;
  if (ratio >= 0.7) return Math.round(ratio * 85);
  return 0;
}

const KNOWN_AR_TO_TR_SERIES_MAP: Record<string, string> = {
  'فضيله خانم وبناتها': 'Fazilet Hanım ve Kızları',
  'الحفره': 'Çukur',
  'هل يحبني': 'Seviyor Sevmiyor',
  'الطائر الرفراف': 'Yalı Çapkını',
  'العائله': 'Aile',
  'الطبيب المعجزه': 'Mucize Doktor',
  'انت اطرق بابي': 'Sen Çal Kapımı',
  'القضاء': 'Yargı',
  'شراب التوت': 'Kızılcık Şerbeti',
  'شراب التوت البري': 'Kızılcık Şerbeti',
  'المدينة البعيدة': 'Uzak Şehir',
  'المدينه البعيده': 'Uzak Şehir',
  'القيامة ارطغرل': 'Diriliş: Ertuğrul',
  'قيامة ارطغرل': 'Diriliş: Ertuğrul',
  'المؤسس عثمان': 'Kuruluş: Osman',
  'حب اعمى': 'Kara Sevda',
  'ابنة السفير': 'Sefirin Kızı',
  'ابنه السفير': 'Sefirin Kızı',
  'اشرح ايها البحر الاسود': 'Sen Anlat Karadeniz',
  'وادي الذئاب': 'Kurtlar Vadisi',
  'حريم السلطان': 'Muhteşem Yüzyıl',
  'العشق الممنوع': 'Aşk-ı Memnu',
  'فاطمة': 'Fatmagül\'ün Suçu Ne?',
  'فاطمه': 'Fatmagül\'ün Suçu Ne?',
  'الطائر المبكر': 'Erkenci Kuş',
  'السيد الخطأ': 'Bay Yanlış',
  'لعبه الحظ': 'Baht Oyunu',
  'لعبة الحظ': 'Baht Oyunu',
  'اخوتي': 'Kardeşlerim',
  'اخواتي': 'Kardeşlerim',
  'المتوحش': 'Yabani',
  'الخبز الاسود': 'Kara Ekmek',
  'زهرة الثالوث': 'Hercai',
  'زهره الثالوث': 'Hercai',
  'عشق ودموع': 'Paramparça',
  'حطام': 'Paramparça',
  'السوري': 'Söz',
  'العهد': 'Söz',
  'في الداخل': 'İçerde',
  'الحب لا يفهم الكلام': 'Aşk Laftan Anlamaz',
  'الحب للايجار': 'Kiralık Aşk',
  'بنات الشمس': 'Güneşin Kızları',
  'نبضات قلب': 'Kalp Atışı',
  'السلطان عبد الحميد': 'Payitaht: Abdülhamid',
  'بويراز كارايل': 'Poyraz Karayel',
  'كاراداي': 'Karadayı',
  'ايزيل': 'Ezel',
  'جرح القلب': 'Kalp Yarası',
  'الاسيرة': 'Esaret',
  'الاسيره': 'Esaret',
  'زهور الدم': 'Kan Çiçekleri',
  'ليلى': 'Leyla: Hayat… Aşk… Adalet...',
  'العبقري': 'Deha',
  'رائحة الفراولة': 'Çilek Kokusu',
  'رائحه الفراوله': 'Çilek Kokusu',
  'موسم الكرز': 'Kiraz Mevsimi',
  'صدفة': 'Çilek Kokusu',
  'اسطنبول الظالمة': 'Zalim İstanbul',
  'عروس اسطنبول': 'İstanbullu Gelin',
  'الغرفة الحمراء': 'Kırmızı Oda',
  'شقة الابرياء': 'Masumlar Apartmanı',
  'شقه الابرياء': 'Masumlar Apartmanı',
  'الصيف الاخير': 'Son Yaz',
  'انت في كل مكان': 'Her Yerde Sen',
  'البراعم الحمراء': 'Kızıl Goncalar',
  'من اجل عائلتي': 'Kardeşlerim',
  'حلم اشرف': 'Eşref Rüya',
  'اشرف رويا': 'Eşref Rüya',
  'القرن العظيم': 'Muhteşem Yüzyıl',
  'الثالث': 'Üç Kuruş',
  'ثلاثة قروش': 'Üç Kuruş',
  'رامو': 'Ramo',
  'الثقب': 'Çukur',
  'المرآة': 'Ayna',
  'بهار': 'Bahar',
  'الخائن': 'Sadakatsiz',
  'عديم الولاء': 'Sadakatsiz',
  'الازهار الحزينة': 'Kırgın Çiçekler',
  'الازهار الحزينه': 'Kırgın Çiçekler',
  'المفقود': 'Kayıp',
  'الانتقام': 'İntikam',
  'حكاية جزيرة': 'Ada Masalı',
  'حكايه جزيره': 'Ada Masalı',
  'نجمة الشمال': 'Kuzey Yıldızı İlk Aşk',
  'نجمه الشمال': 'Kuzey Yıldızı İlk Aşk',
  'اليمين': 'Yemin',
  'الامانة': 'Emanet',
  'الامانه': 'Emanet',
  'التفاح الحرام': 'Yasak Elma',
  'التفاحه الحرام': 'Yasak Elma',
  'المؤسس': 'Kuruluş: Osman',
  'قلب اسود': 'Siyah Kalp',
  'القلب الاسود': 'Siyah Kalp',
  'المنظمة': 'Teşkilat',
  'المنظمه': 'Teşkilat',
  'الغراب': 'Kuzgun',
  'المعلم': 'Öğretmen',
  'اريزو': 'Arıza',
  'المضطرب': 'Arıza',
  'الهاوية': 'Uçurum',
  'العشق الاسود': 'Kara Para Aşk',
  'الماضي العزيز': 'Sevgili Geçmiş',
  'الحفرة الموسم': 'Çukur',
  'جبل جونول': 'Gönül Dağı',
  'الربيع': 'Bahar',
  'الفناء': 'Avlu',
  'الحياة حلوة احيانا': 'Hayat Bazen Tatlıdır',
  'حب للايجار': 'Kiralık Aşk',
  'الشمال والجنوب': 'Kuzey Güney',
  'عودة مهند': 'Kuzey Güney',
};

export function lookupKnownTrTitle(cleanAr: string): string | null {
  const norm = normalizeForTitleMatch(cleanAr);
  if (!norm) return null;
  if (KNOWN_AR_TO_TR_SERIES_MAP[norm]) return KNOWN_AR_TO_TR_SERIES_MAP[norm];
  for (const [arKey, trVal] of Object.entries(KNOWN_AR_TO_TR_SERIES_MAP)) {
    const keyNorm = normalizeForTitleMatch(arKey);
    if (keyNorm && (norm === keyNorm || norm.startsWith(`${keyNorm} `))) {
      return trVal;
    }
  }
  return null;
}

interface ParsedCastWikiEntry {
  wikiTitle: string;
  displayName: string;
}

function cleanWikiParamValue(raw: string): ParsedCastWikiEntry[] {
  const stripped = raw
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, '')
    .replace(/<ref[^/>]*\/>/gi, '')
    .replace(/\{\{(?:ubl|unbulleted list|plainlist|hlist|collapsible list|düzliste|liste)\s*\|/gi, '\n')
    .replace(/\{\{[^}]*\}\}/g, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?(small|big|b|i|span|div|center|u|sup|sub)[^>]*>/gi, '')
    .replace(/\u200e|\u200f|\u202a|\u202c/g, '');

  const results: ParsedCastWikiEntry[] = [];
  const seen = new Set<string>();

  const pushEntry = (wikiTitle: string, displayName: string) => {
    const cleanDisplay = displayName
      .replace(/\[\[|\]\]/g, '')
      .replace(/^\*+\s*/, '')
      .replace(/\s*\([^)]*\)\s*/g, ' ')
      .replace(/['"`]+/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    const cleanWiki = wikiTitle
      .replace(/\[\[|\]\]/g, '')
      .replace(/^\*+\s*/, '')
      .replace(/#.*$/, '')
      .trim();

    if (!cleanDisplay || cleanDisplay.length < 3 || cleanDisplay.length > 48) return;
    if (/^\d+$|^(المزيد|وآخرون|وغيرهم|قائمة|تصنيف|مخرج|مؤلف|تأليف|إخراج|انظر|see|list)/i.test(cleanDisplay)) {
      return;
    }
    if (/(مسلسل|فيلم|season|episode|category|تصنيف|file:|ملف:|dosya:|شخصية)/i.test(cleanWiki)) {
      return;
    }
    const key = normalizeActorName(cleanDisplay);
    if (!key || seen.has(key)) return;
    seen.add(key);
    results.push({wikiTitle: cleanWiki || cleanDisplay, displayName: cleanDisplay});
  };

  // First extract explicit [[WikiPage|Display]] or [[WikiPage]] links in order
  const linkRegex = /\[\[([^\[\]]+)\]\]/g;
  let m: RegExpExecArray | null;
  while ((m = linkRegex.exec(stripped)) !== null) {
    const inside = m[1].trim();
    const parts = inside.split('|');
    const target = parts[0].trim();
    const label = (parts[1] || parts[0]).trim();
    pushEntry(target, label);
    if (results.length >= 14) break;
  }

  // If no wiki links found, split by newline / Arabic comma / comma
  if (results.length === 0) {
    const parts = stripped.split(/[\n،,;•]+/);
    for (const part of parts) {
      const clean = part.replace(/^\s*[\-*]+\s*/, '').trim();
      if (clean.split(/\s+/).length >= 2 && clean.split(/\s+/).length <= 5) {
        pushEntry(clean, clean);
        if (results.length >= 12) break;
      }
    }
  }

  return results;
}

function extractCastFromInfobox(wikitext: string): ParsedCastWikiEntry[] {
  if (!wikitext) return [];
  const paramNames = ['oyuncular', 'başroller', 'بطولة', 'البطولة', 'طاقم التمثيل', 'starring', 'cast'];
  const lines = wikitext.split(/\r?\n/);

  for (const param of paramNames) {
    const startRegex = new RegExp(`^\\s*\\|\\s*${param}\\s*=\\s*(.*)$`, 'i');
    for (let i = 0; i < lines.length; i++) {
      const match = lines[i].match(startRegex);
      if (!match) continue;
      const chunks: string[] = [match[1] || ''];
      let braceDepth = (chunks[0].match(/\{\{/g) || []).length - (chunks[0].match(/\}\}/g) || []).length;
      for (let j = i + 1; j < lines.length && j < i + 30; j++) {
        const line = lines[j];
        if (braceDepth <= 0 && /^\s*\|\s*[^=\s]+\s*=/.test(line)) break;
        if (braceDepth <= 0 && /^\s*\}\}\s*$/.test(line)) break;
        chunks.push(line);
        braceDepth += (line.match(/\{\{/g) || []).length - (line.match(/\}\}/g) || []).length;
      }
      const parsed = cleanWikiParamValue(chunks.join('\n'));
      if (parsed.length > 0) return parsed;
    }
  }
  return [];
}

function isMediaWikitext(wikitext: string): boolean {
  return /(مسلسل|فيلم|درام|حلقات|بطولة|dizi|film|oyuncular|başroller|infobox\s+television|infobox\s+film|tv\s+series)/i.test(
    wikitext.slice(0, 2600),
  );
}

async function searchWikiAndGetCast(
  lang: 'tr' | 'ar' | 'en',
  query: string,
  expectedMatchTitle: string,
): Promise<{wikiLang: 'tr' | 'ar' | 'en'; pageTitle: string; cast: ParsedCastWikiEntry[]} | null> {
  if (!query || query.trim().length < 2) return null;
  const searchUrl =
    `https://${lang}.wikipedia.org/w/api.php?action=query&list=search&srsearch=` +
    `${encodeURIComponent(query)}&srlimit=6&format=json`;
  const searchData = await fetchWikiJson(searchUrl);
  const searchResults = (
    (searchData?.query as {search?: Array<{title: string; snippet?: string}>})?.search || []
  ).filter((r) => Boolean(r?.title));

  if (searchResults.length === 0) return null;

  // Rank candidates strictly by title similarity + TV/film hint in title/snippet
  const ranked = searchResults
    .map((r) => {
      let score = titleMatchScore(expectedMatchTitle, r.title);
      if (/\((?:dizi|مسلسل|film|فيلم|TV series)\)/i.test(r.title)) score += 16;
      if (/(dizi|مسلسل|فيلم|oyuncu|series|film)/i.test(r.snippet || '')) score += 6;
      // Penalize unrelated episode lists or soundtrack pages
      if (/(bölümleri|list of|episodes|soundtrack|شخصيات|قائمة حلقات)/i.test(r.title)) score -= 40;
      return {title: r.title, score};
    })
    .filter((r) => r.score >= 70)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  for (const cand of ranked) {
    const revUrl =
      `https://${lang}.wikipedia.org/w/api.php?action=query&prop=revisions&rvprop=content&rvslots=main&rvsection=0&titles=` +
      `${encodeURIComponent(cand.title)}&format=json&redirects=1`;
    const revData = await fetchWikiJson(revUrl);
    const pages = (revData?.query as {pages?: Record<string, {title?: string; revisions?: Array<{slots?: {main?: {'*'?: string}}}>}>})?.pages;
    if (!pages) continue;
    const pageObj = Object.values(pages)[0];
    const wikitext = pageObj?.revisions?.[0]?.slots?.main?.['*'] || '';
    if (!wikitext || !isMediaWikitext(wikitext)) continue;
    const cast = extractCastFromInfobox(wikitext);
    if (cast.length >= 2) {
      return {wikiLang: lang, pageTitle: pageObj.title || cand.title, cast};
    }
  }
  return null;
}

/**
 * Resolves Arabic display names (if from tr/en wiki) and real Wikimedia portrait URLs in a single batch call per language.
 */
async function resolveActorNamesAndPhotos(
  lang: 'tr' | 'ar' | 'en',
  entries: ParsedCastWikiEntry[],
): Promise<CastMember[]> {
  if (entries.length === 0) return [];
  const titlesParam = entries.map((e) => e.wikiTitle).join('|');
  const langLinksPart = lang !== 'ar' ? '&prop=pageimages|langlinks&lllang=ar&lllimit=50' : '&prop=pageimages';
  const apiUrl =
    `https://${lang}.wikipedia.org/w/api.php?action=query${langLinksPart}` +
    `&pithumbsize=400&pilimit=50&redirects=1&titles=${encodeURIComponent(titlesParam)}&format=json`;

  const data = await fetchWikiJson(apiUrl, 12000);
  const queryObj = (data?.query || {}) as {
    normalized?: Array<{from: string; to: string}>;
    redirects?: Array<{from: string; to: string}>;
    pages?: Record<
      string,
      {
        title?: string;
        missing?: string;
        thumbnail?: {source?: string};
        langlinks?: Array<{lang: string; '*': string}>;
      }
    >;
  };

  // Build redirect/normalization resolution map
  const redirectMap = new Map<string, string>();
  for (const n of queryObj.normalized || []) redirectMap.set(n.from, n.to);
  for (const r of queryObj.redirects || []) redirectMap.set(r.from, r.to);

  const pageByTitle = new Map<
    string,
    {title: string; thumb?: string; arName?: string}
  >();
  for (const p of Object.values(queryObj.pages || {})) {
    if (!p?.title || p.missing !== undefined) continue;
    const thumbRaw = p.thumbnail?.source;
    const thumb = isAllowedImageUrl(thumbRaw) ? thumbRaw : undefined;
    const arLink = (p.langlinks || []).find((ll) => ll.lang === 'ar')?.['*'];
    const arClean = arLink ? arLink.replace(/\s*\([^)]*\)\s*/g, ' ').trim() : undefined;
    pageByTitle.set(p.title, {title: p.title, thumb, arName: arClean});
  }

  const resolvePage = (rawTitle: string) => {
    let cur = rawTitle;
    for (let i = 0; i < 4; i++) {
      if (pageByTitle.has(cur)) return pageByTitle.get(cur);
      const next = redirectMap.get(cur);
      if (!next || next === cur) break;
      cur = next;
    }
    return pageByTitle.get(rawTitle);
  };

  // Also fetch missing portraits from English Wikipedia if any Turkish actor had no thumb
  const results: CastMember[] = [];
  const missingPhotoIndexes: Array<{idx: number; title: string}> = [];

  for (const entry of entries) {
    const resolved = resolvePage(entry.wikiTitle);
    const displayName = resolved?.arName || entry.displayName;
    const member: CastMember = {
      name: displayName,
      ...(resolved?.thumb ? {photoUrl: resolved.thumb} : {}),
    };
    const idx = results.length;
    results.push(member);
    if (!member.photoUrl) {
      missingPhotoIndexes.push({idx, title: resolved?.title || entry.wikiTitle});
    }
  }

  if (lang !== 'en' && missingPhotoIndexes.length > 0) {
    const enUrl =
      `https://en.wikipedia.org/w/api.php?action=query&prop=pageimages&pithumbsize=400&pilimit=30&redirects=1&titles=` +
      `${encodeURIComponent(missingPhotoIndexes.map((x) => x.title).join('|'))}&format=json`;
    const enData = await fetchWikiJson(enUrl, 9000);
    const enPages = (enData?.query as {
      pages?: Record<string, {title?: string; thumbnail?: {source?: string}}>;
    })?.pages;
    if (enPages) {
      const enThumbMap = new Map<string, string>();
      for (const p of Object.values(enPages)) {
        if (p?.title && isAllowedImageUrl(p.thumbnail?.source)) {
          enThumbMap.set(p.title.toLowerCase(), p.thumbnail!.source!);
        }
      }
      for (const miss of missingPhotoIndexes) {
        const hit = enThumbMap.get(miss.title.toLowerCase());
        if (hit) results[miss.idx].photoUrl = hit;
      }
    }
  }

  return results;
}

export async function fetchCastWithPhotosForWork(params: {
  title: string;
  url: string;
  story?: string;
  type: 'series' | 'movie';
}): Promise<CastMember[]> {
  const cleanAr = cleanArabicSeriesQuery(params.title);
  const latinCandidates = extractLatinTitleFromUrlOrStory(params.url, params.story);
  const knownTr = lookupKnownTrTitle(cleanAr);
  if (knownTr && !latinCandidates.includes(knownTr)) {
    latinCandidates.unshift(knownTr);
  }

  let match: {wikiLang: 'tr' | 'ar' | 'en'; pageTitle: string; cast: ParsedCastWikiEntry[]} | null = null;

  // 1. Try Turkish Wikipedia first (most accurate for Turkish dramas on 3ashiq.com!)
  for (const latin of latinCandidates) {
    match = await searchWikiAndGetCast(
      'tr',
      `${latin} ${params.type === 'movie' ? 'film' : 'dizi'}`,
      latin,
    );
    if (!match) {
      match = await searchWikiAndGetCast('tr', latin, latin);
    }
    if (match) break;
  }

  // 2. Try Arabic Wikipedia with strict title matching
  if (!match && cleanAr.length >= 2) {
    match = await searchWikiAndGetCast(
      'ar',
      `${cleanAr} ${params.type === 'movie' ? 'فيلم' : 'مسلسل'}`,
      cleanAr,
    );
    if (!match) {
      match = await searchWikiAndGetCast('ar', cleanAr, cleanAr);
    }
  }

  // 3. Fallback to English Wikipedia with Turkish/Latin title
  if (!match) {
    for (const latin of latinCandidates) {
      match = await searchWikiAndGetCast(
        'en',
        `${latin} ${params.type === 'movie' ? 'film' : 'TV series'}`,
        latin,
      );
      if (match) break;
    }
  }

  if (!match || match.cast.length === 0) return [];
  return resolveActorNamesAndPhotos(match.wikiLang, match.cast.slice(0, 12));
}

export async function enrichSingleSeriesCast(series: {
  url: string;
  title: string;
  poster: string;
  story?: string;
  episodeCount?: number;
  seasonCount?: number;
}): Promise<{cast: CastMember[]; photosCount: number}> {
  const cast = await fetchCastWithPhotosForWork({
    title: series.title,
    url: series.url,
    story: series.story,
    type: 'series',
  });
  if (cast.length === 0) return {cast: [], photosCount: 0};

  updateSeriesCastInIndex(series.url, cast);
  recordWorkCast(
    {
      id: Buffer.from(series.url).toString('base64url'),
      title: series.title,
      url: series.url,
      poster: series.poster,
      type: 'series',
      ...(series.episodeCount && series.episodeCount > 0 ? {episodeCount: series.episodeCount} : {}),
      ...(series.seasonCount && series.seasonCount > 0 ? {seasonCount: series.seasonCount} : {}),
    },
    cast,
  );
  return {cast, photosCount: cast.filter((c) => Boolean(c.photoUrl)).length};
}

const PERSON_HINT_RE =
  /(ممثل|ممثلة|مخرج|مؤلف|فنان|مغني|مغنية|عارض|إعلامي|oyuncu|aktör|aktris|yönetmen|şarkıcı|actor|actress|director|singer|model|film|television|series|turkish|egyptian|syrian|lebanese|korean|born|\d{4})/i;

const NON_PERSON_TITLE_RE =
  /(مسلسل|فيلم|حلقة|حلقات|موسم|قائمة|تصنيف|bölüm|dizi|film|season|episode|list of|soundtrack|disambiguation|توضيح)/i;

/**
 * Resolves a Wikimedia Commons file name (from Wikidata P18) to a verified HTTPS upload.wikimedia.org thumbnail URL.
 */
async function resolveCommonsThumbnail(fileName: string): Promise<string | undefined> {
  const cleanFile = String(fileName || '').replace(/^File:/i, '').trim();
  if (!cleanFile || /\.(svg|pdf|ogg|ogv|webm|djvu)$/i.test(cleanFile)) return undefined;
  const url =
    `https://commons.wikimedia.org/w/api.php?action=query&titles=File:${encodeURIComponent(cleanFile)}` +
    `&prop=imageinfo&iiprop=url&iiurlwidth=400&format=json`;
  const data = await fetchWikiJson(url, 8000);
  const pages = (data?.query as {
    pages?: Record<string, {imageinfo?: Array<{thumburl?: string; url?: string}>}>;
  })?.pages;
  if (!pages) return undefined;
  for (const p of Object.values(pages)) {
    const info = p?.imageinfo?.[0];
    const candidate = info?.thumburl || info?.url;
    if (candidate && isAllowedImageUrl(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

/**
 * Fetches portrait photo for a single actor title via Wikidata P18 claim.
 */
async function lookupActorPhotoViaWikidata(name: string): Promise<string | undefined> {
  const searchUrl =
    `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(name)}` +
    `&language=ar&uselang=en&type=item&limit=5&format=json`;
  const searchData = await fetchWikiJson(searchUrl, 8000);
  const hits = (searchData?.search || []) as Array<{
    id?: string;
    label?: string;
    description?: string;
  }>;
  if (hits.length === 0) return undefined;

  // Prefer hits whose description signals a human actor/artist/director
  const ranked = hits
    .filter((h) => h?.id && !NON_PERSON_TITLE_RE.test(h.description || ''))
    .sort((a, b) => {
      const aScore = PERSON_HINT_RE.test(a.description || '') ? 1 : 0;
      const bScore = PERSON_HINT_RE.test(b.description || '') ? 1 : 0;
      return bScore - aScore;
    })
    .slice(0, 3);

  for (const hit of ranked) {
    const entityUrl =
      `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${encodeURIComponent(hit.id!)}` +
      `&props=claims&format=json`;
    const entityData = await fetchWikiJson(entityUrl, 8000);
    const entity = (entityData?.entities as Record<
      string,
      {
        claims?: {
          P31?: Array<{mainsnak?: {datavalue?: {value?: {id?: string}}}}>;
          P18?: Array<{mainsnak?: {datavalue?: {value?: string}}}>;
        };
      }
    >)?.[hit.id!];
    if (!entity?.claims) continue;
    // Verify it is a human (Q5) if P31 is present
    const p31Ids = (entity.claims.P31 || [])
      .map((c) => c?.mainsnak?.datavalue?.value?.id)
      .filter(Boolean);
    if (p31Ids.length > 0 && !p31Ids.includes('Q5')) continue;

    const p18File = entity.claims.P18?.[0]?.mainsnak?.datavalue?.value;
    if (!p18File) continue;
    const thumb = await resolveCommonsThumbnail(p18File);
    if (thumb) return thumb;
  }
  return undefined;
}

/**
 * Fallback Wikipedia fuzzy search for Arabic transliterations (e.g. "تشاغاتاي أولوسوي" vs "شاتاي أولوسوي").
 */
async function lookupActorPhotoViaWikiSearch(name: string): Promise<string | undefined> {
  for (const lang of ['ar', 'tr', 'en'] as const) {
    const searchUrl =
      `https://${lang}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(name)}` +
      `&srlimit=4&format=json`;
    const searchData = await fetchWikiJson(searchUrl, 8000);
    const results = (
      (searchData?.query as {search?: Array<{title: string; snippet?: string}>})?.search || []
    ).filter((r) => {
      if (!r?.title) return false;
      if (NON_PERSON_TITLE_RE.test(r.title)) return false;
      return PERSON_HINT_RE.test(r.snippet || '') || /\((?:ممثل|ممثلة|actor|actress|oyuncu)\)/i.test(r.title);
    });
    if (results.length === 0) continue;

    const titles = results.slice(0, 3).map((r) => r.title).join('|');
    const langLinks = lang === 'ar' ? '|langlinks&lllang=en&lllimit=10' : '';
    const imgUrl =
      `https://${lang}.wikipedia.org/w/api.php?action=query&prop=pageimages${langLinks}` +
      `&pithumbsize=400&pilimit=10&redirects=1&titles=${encodeURIComponent(titles)}&format=json`;
    const imgData = await fetchWikiJson(imgUrl, 8000);
    const pages = (imgData?.query as {
      pages?: Record<
        string,
        {
          title?: string;
          thumbnail?: {source?: string};
          langlinks?: Array<{lang: string; '*': string}>;
        }
      >;
    })?.pages;
    if (!pages) continue;

    const enFallbackTitles: string[] = [];
    for (const r of results.slice(0, 3)) {
      const p = Object.values(pages).find((pg) => pg?.title === r.title) || Object.values(pages)[0];
      if (p?.thumbnail?.source && isAllowedImageUrl(p.thumbnail.source)) {
        return p.thumbnail.source;
      }
      const enTitle = (p?.langlinks || []).find((ll) => ll.lang === 'en')?.['*'];
      if (enTitle) enFallbackTitles.push(enTitle);
    }

    if (lang === 'ar' && enFallbackTitles.length > 0) {
      const enUrl =
        `https://en.wikipedia.org/w/api.php?action=query&prop=pageimages&pithumbsize=400&pilimit=10&redirects=1&titles=` +
        `${encodeURIComponent(enFallbackTitles.join('|'))}&format=json`;
      const enData = await fetchWikiJson(enUrl, 8000);
      const enPages = (enData?.query as {
        pages?: Record<string, {thumbnail?: {source?: string}}>;
      })?.pages;
      for (const ep of Object.values(enPages || {})) {
        if (ep?.thumbnail?.source && isAllowedImageUrl(ep.thumbnail.source)) {
          return ep.thumbnail.source;
        }
      }
    }
  }
  return undefined;
}

export async function enrichMissingActorPhotos(
  maxActors = 80,
  onLog?: (msg: string) => void,
): Promise<number> {
  const allActors = getAllIndexedActors().filter((a) => !a.photoUrl).slice(0, maxActors);
  if (allActors.length === 0) return 0;

  let resolved = 0;

  // Phase 1: Fast exact batch lookup with ar -> tr/en langlinks jump
  for (let i = 0; i < allActors.length; i += 10) {
    const batch = allActors.slice(i, i + 10);
    const titles = batch.map((a) => a.name).join('|');
    const crossLangTitles = new Map<string, {actor: (typeof batch)[number]; en?: string; tr?: string}>();

    for (const lang of ['ar', 'tr', 'en'] as const) {
      const extraProps = lang === 'ar' ? '|langlinks&lllimit=50' : '';
      const apiUrl =
        `https://${lang}.wikipedia.org/w/api.php?action=query&prop=pageimages${extraProps}&pithumbsize=400&pilimit=30&redirects=1&titles=` +
        `${encodeURIComponent(titles)}&format=json`;
      const data = await fetchWikiJson(apiUrl, 10000);
      const q = (data?.query || {}) as {
        normalized?: Array<{from: string; to: string}>;
        redirects?: Array<{from: string; to: string}>;
        pages?: Record<
          string,
          {
            title?: string;
            thumbnail?: {source?: string};
            langlinks?: Array<{lang: string; '*': string}>;
          }
        >;
      };
      const redirectMap = new Map<string, string>();
      for (const n of q.normalized || []) redirectMap.set(n.from.toLowerCase(), n.to.toLowerCase());
      for (const r of q.redirects || []) redirectMap.set(r.from.toLowerCase(), r.to.toLowerCase());

      const pageMap = new Map<
        string,
        {thumb?: string; enTitle?: string; trTitle?: string}
      >();
      for (const p of Object.values(q.pages || {})) {
        if (!p?.title) continue;
        const thumb = isAllowedImageUrl(p.thumbnail?.source) ? p.thumbnail!.source! : undefined;
        const enTitle = (p.langlinks || []).find((ll) => ll.lang === 'en')?.['*'];
        const trTitle = (p.langlinks || []).find((ll) => ll.lang === 'tr')?.['*'];
        pageMap.set(p.title.toLowerCase(), {thumb, enTitle, trTitle});
      }

      for (const actor of batch) {
        if (actor.photoUrl) continue;
        let cur = actor.name.toLowerCase();
        let entry: {thumb?: string; enTitle?: string; trTitle?: string} | undefined;
        for (let hop = 0; hop < 3; hop++) {
          entry = pageMap.get(cur);
          if (entry) break;
          const next = redirectMap.get(cur);
          if (!next) break;
          cur = next;
        }
        if (entry?.thumb && setActorPhotoByName(actor.name, entry.thumb)) {
          actor.photoUrl = entry.thumb;
          resolved += 1;
          onLog?.(`Photo resolved (${lang}-exact): ${actor.name}`);
        } else if (lang === 'ar' && (entry?.enTitle || entry?.trTitle)) {
          crossLangTitles.set(actor.name, {actor, en: entry.enTitle, tr: entry.trTitle});
        }
      }
    }

    // Check en/tr langlinks found from Arabic Wikipedia pages without thumbnails
    for (const {actor, en, tr} of crossLangTitles.values()) {
      if (actor.photoUrl) continue;
      for (const [lang, title] of [
        ['en', en],
        ['tr', tr],
      ] as const) {
        if (!title) continue;
        const apiUrl =
          `https://${lang}.wikipedia.org/w/api.php?action=query&prop=pageimages&pithumbsize=400&redirects=1&titles=` +
          `${encodeURIComponent(title)}&format=json`;
        const data = await fetchWikiJson(apiUrl, 8000);
        const pages = (data?.query as {
          pages?: Record<string, {thumbnail?: {source?: string}}>;
        })?.pages;
        const thumb = Object.values(pages || {}).find((p) => isAllowedImageUrl(p?.thumbnail?.source))
          ?.thumbnail?.source;
        if (thumb && setActorPhotoByName(actor.name, thumb)) {
          actor.photoUrl = thumb;
          resolved += 1;
          onLog?.(`Photo resolved (${lang}-langlink): ${actor.name}`);
          break;
        }
      }
    }

    await sleep(120);
  }

  // Phase 2: Wikidata P18 + Wikipedia fuzzy search fallback for remaining actors
  const stillMissing = allActors.filter((a) => !a.photoUrl);
  for (const actor of stillMissing) {
    let hit = await lookupActorPhotoViaWikidata(actor.name);
    let sourceLabel = 'wikidata-P18';
    if (!hit) {
      hit = await lookupActorPhotoViaWikiSearch(actor.name);
      sourceLabel = 'wiki-search';
    }
    if (hit && setActorPhotoByName(actor.name, hit)) {
      actor.photoUrl = hit;
      resolved += 1;
      onLog?.(`Photo resolved (${sourceLabel}): ${actor.name}`);
    }
    await sleep(140);
  }

  return resolved;
}

export async function enrichSeriesCastBatch(opts?: {
  maxSeries?: number;
  maxActors?: number;
  force?: boolean;
  photosOnly?: boolean;
  onLog?: (msg: string) => void;
}): Promise<ActorEnricherProgress> {
  if (activeEnrichPromise && enricherProgress.running) {
    return activeEnrichPromise;
  }

  activeEnrichPromise = (async () => {
    enricherProgress.running = true;
    enricherProgress.startedAt = Date.now();
    enricherProgress.completedAt = null;
    enricherProgress.processedSeries = 0;
    enricherProgress.seriesEnriched = 0;
    enricherProgress.actorsAdded = 0;
    enricherProgress.photosResolved = 0;
    enricherProgress.currentSeries = '';
    enricherProgress.lastMessage = 'جارٍ البحث عن طاقم التمثيل وصور الممثلين...';

    try {
      const beforeActorsCount = getActorIndexStats().actorsCount;

      if (!opts?.photosOnly) {
        const allSeries = getIndexedSeriesListForEnrichment();
        const candidates = allSeries.filter((s) => {
          if (opts?.force) return true;
          return !s.castLinks || s.castLinks.length === 0 || s.castLinks.every((c) => !c.photoUrl);
        });
        const maxSeries = Math.max(1, Math.min(candidates.length || 1, opts?.maxSeries ?? 20));
        const queue = candidates.slice(0, maxSeries);
        enricherProgress.totalSeries = queue.length;

        for (const s of queue) {
          enricherProgress.currentSeries = s.title;
          try {
            const res = await enrichSingleSeriesCast({
              url: s.url,
              title: s.title,
              poster: s.poster,
              story: s.story,
              episodeCount: s.episodeCount,
              seasonCount: s.seasons?.length || (s.episodeCount > 0 ? 1 : 0),
            });
            if (res.cast.length > 0) {
              enricherProgress.seriesEnriched += 1;
              enricherProgress.photosResolved += res.photosCount;
              opts?.onLog?.(`✓ ${s.title} -> ${res.cast.length} actors (${res.photosCount} photos)`);
            } else {
              opts?.onLog?.(`· ${s.title} -> no wiki match`);
            }
          } catch {
            // Keep going on transient network error
          }
          enricherProgress.processedSeries += 1;
          await sleep(220);
        }

        if (enricherProgress.seriesEnriched > 0) {
          saveFullCatalogToDisk();
        }
      }

      // Backfill any actor entries still missing a portrait photo
      const targetActors = opts?.maxActors ?? (opts?.photosOnly ? 120 : 50);
      const extraPhotos = await enrichMissingActorPhotos(targetActors, opts?.onLog);
      enricherProgress.photosResolved += extraPhotos;

      const afterActorsCount = getActorIndexStats().actorsCount;
      enricherProgress.actorsAdded = Math.max(0, afterActorsCount - beforeActorsCount);
      enricherProgress.currentSeries = '';
      enricherProgress.lastMessage = `تم إثراء ${enricherProgress.seriesEnriched} مسلسل · ${afterActorsCount} ممثل مفهرس · ${enricherProgress.photosResolved} صورة حقيقية`;
      enricherProgress.completedAt = Date.now();
    } finally {
      enricherProgress.running = false;
      activeEnrichPromise = null;
    }

    return {...enricherProgress};
  })();

  return activeEnrichPromise;
}

export function getEnricherDiskSnapshotCount(): {seriesWithCast: number; actorsWithPhotos: number} {
  try {
    const actors = getAllIndexedActors();
    const actorsWithPhotos = actors.filter((a) => Boolean(a.photoUrl)).length;
    const fcPath = path.resolve(process.cwd(), 'data', 'full-catalog.json');
    let seriesWithCast = 0;
    if (fs.existsSync(fcPath)) {
      const parsed = JSON.parse(fs.readFileSync(fcPath, 'utf8')) as {
        series?: Record<string, {castLinks?: CastMember[]}>;
      };
      for (const s of Object.values(parsed.series || {})) {
        if (Array.isArray(s.castLinks) && s.castLinks.length > 0) seriesWithCast += 1;
      }
    }
    return {seriesWithCast, actorsWithPhotos};
  } catch {
    return {seriesWithCast: 0, actorsWithPhotos: 0};
  }
}
