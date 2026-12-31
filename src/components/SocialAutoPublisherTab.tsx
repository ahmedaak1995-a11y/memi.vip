import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Film,
  Image as ImageIcon,
  Link2,
  Loader2,
  LogIn,
  LogOut,
  RefreshCw,
  Send,
  Share2,
  Trash2,
  XCircle,
} from 'lucide-react';
import type {MediaItem} from '../types.ts';
import {MIMI_HORIZONTAL_LOGO_URL} from '../lib/branding.ts';

type SocialPlatform = 'tiktok' | 'instagram';
type SocialEventKind = 'episode' | 'series' | 'movie';
type BrandCardTheme = 'crimson' | 'gold' | 'noir';
type BrandCardRatio = '9:16' | '4:5';

interface SocialAccountSummary {
  platform: SocialPlatform;
  configured: boolean;
  connected: boolean;
  username?: string;
  displayName?: string;
  avatarUrl?: string;
  connectedAt?: number;
  expiresAt?: number;
  callbackUrl: string;
  missingEnvKeys: string[];
}

interface SocialPublisherSettings {
  enabled: boolean;
  autoPublishTikTok: boolean;
  autoPublishInstagram: boolean;
  publishEpisodes: boolean;
  publishSeries: boolean;
  publishMovies: boolean;
  captionTemplate: string;
  hashtags: string;
  brandTagline: string;
  brandFooter: string;
  defaultTheme: BrandCardTheme;
  defaultRatio: BrandCardRatio;
  publicBaseUrl: string;
}

interface SocialPostLogEntry {
  id: string;
  eventKey: string;
  eventKind: SocialEventKind;
  title: string;
  episodeNumber?: string | number;
  posterUrl?: string;
  watchUrl: string;
  caption: string;
  platforms: SocialPlatform[];
  status: 'published' | 'queued' | 'failed' | 'skipped';
  theme: BrandCardTheme;
  ratio: BrandCardRatio;
  details: string;
  permalink?: string;
  createdAt: number;
  updatedAt: number;
}

interface SocialStatusResponse {
  ok: boolean;
  appUrl: string;
  settings: SocialPublisherSettings;
  accounts: {
    tiktok: SocialAccountSummary;
    instagram: SocialAccountSummary;
  };
  logs: SocialPostLogEntry[];
  stats: {
    totalEvents: number;
    publishedCount: number;
    queuedCount: number;
    failedCount: number;
    seenCount: number;
  };
}

interface StudioItem {
  id: string;
  title: string;
  url: string;
  poster?: string;
  widePoster?: string;
  episodeNumber?: string | number;
  type?: 'series' | 'movie' | 'episode';
  eventKind: SocialEventKind;
}

const THEME_OPTIONS: Array<{id: BrandCardTheme; label: string; accent: string; accentDark: string; textOnAccent: string}> = [
  {id: 'crimson', label: 'أحمر ميمي', accent: '#ff1f4b', accentDark: '#69091a', textOnAccent: '#ffffff'},
  {id: 'gold', label: 'ذهبي سينمائي', accent: '#f5c451', accentDark: '#5b3c09', textOnAccent: '#111116'},
  {id: 'noir', label: 'نوار داكن', accent: '#f4f4f6', accentDark: '#27272f', textOnAccent: '#111116'},
];

function wrapArabicText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];
  const lines: string[] = [];
  let current = words[0];

  for (let i = 1; i < words.length; i++) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
      if (lines.length === maxLines - 1) break;
    }
  }
  lines.push(current);
  if (lines.length > maxLines) {
    lines.length = maxLines;
  }
  return lines;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function loadImageSafe(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!src) {
      resolve(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

export function SocialAutoPublisherTab({
  onToast,
}: {
  onToast: (message: string, tone?: 'ok' | 'err') => void;
}) {
  const [status, setStatus] = useState<SocialStatusResponse | null>(null);
  const [settingsDraft, setSettingsDraft] = useState<SocialPublisherSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [connecting, setConnecting] = useState<SocialPlatform | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [logFilter, setLogFilter] = useState<'all' | 'published' | 'queued' | 'failed'>('all');

  const [catalogItems, setCatalogItems] = useState<StudioItem[]>([]);
  const [selectedItemId, setSelectedItemId] = useState<string>('');
  const [previewTheme, setPreviewTheme] = useState<BrandCardTheme>('crimson');
  const [previewRatio, setPreviewRatio] = useState<BrandCardRatio>('9:16');
  const [targetTikTok, setTargetTikTok] = useState(true);
  const [targetInstagram, setTargetInstagram] = useState(true);
  const [captionOverride, setCaptionOverride] = useState('');
  const [renderingCanvas, setRenderingCanvas] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const popupRef = useRef<Window | null>(null);
  const popupTimerRef = useRef<number | null>(null);

  const fetchStatus = useCallback(async () => {
    try {
      const resp = await fetch('/api/admin/social/status', {credentials: 'include'});
      if (!resp.ok) throw new Error('تعذر تحميل حالة النشر التلقائي');
      const data = (await resp.json()) as SocialStatusResponse;
      setStatus(data);
      setSettingsDraft((prev) => prev || data.settings);
      setPreviewTheme((prev) => prev || data.settings.defaultTheme);
      setPreviewRatio((prev) => prev || data.settings.defaultRatio);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'حدث خطأ أثناء تحميل الإعدادات', 'err');
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  const fetchCatalogCandidates = useCallback(async () => {
    try {
      const resp = await fetch('/api/home');
      if (!resp.ok) return;
      const home = (await resp.json()) as {
        latestEpisodes?: MediaItem[];
        allSeries?: MediaItem[];
        movies?: MediaItem[];
      };
      const items: StudioItem[] = [
        ...(home.latestEpisodes || []).slice(0, 12).map((ep) => ({
          id: `ep:${ep.id}`,
          title: ep.title,
          url: ep.url,
          poster: ep.poster || ep.widePoster,
          widePoster: ep.widePoster,
          episodeNumber: ep.episodeNumber,
          type: ep.type,
          eventKind: 'episode' as const,
        })),
        ...(home.allSeries || []).slice(0, 8).map((s) => ({
          id: `s:${s.id}`,
          title: s.title,
          url: s.url,
          poster: s.poster || s.widePoster,
          widePoster: s.widePoster,
          type: s.type,
          eventKind: 'series' as const,
        })),
        ...(home.movies || []).slice(0, 6).map((m) => ({
          id: `m:${m.id}`,
          title: m.title,
          url: m.url,
          poster: m.poster || m.widePoster,
          widePoster: m.widePoster,
          type: m.type,
          eventKind: 'movie' as const,
        })),
      ];
      setCatalogItems(items);
      setSelectedItemId((prev) => prev || items[0]?.id || '');
    } catch {
      // Non-fatal
    }
  }, []);

  useEffect(() => {
    void fetchStatus();
    void fetchCatalogCandidates();
  }, [fetchStatus, fetchCatalogCandidates]);

  // Listen for OAuth popup completion messages with strict exact-origin validation
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (popupRef.current && event.source && event.source !== popupRef.current) return;
      const data = event.data as {type?: string; platform?: SocialPlatform; error?: string} | null;
      if (!data || !data.type) return;
      if (data.type === 'OAUTH_AUTH_SUCCESS') {
        if (popupTimerRef.current) {
          window.clearInterval(popupTimerRef.current);
          popupTimerRef.current = null;
        }
        popupRef.current = null;
        setConnecting(null);
        const label = data.platform === 'tiktok' ? 'تيك توك' : 'إنستغرام';
        onToast(`تم ربط حساب ${label} بنجاح!`, 'ok');
        void fetchStatus();
      } else if (data.type === 'OAUTH_AUTH_ERROR') {
        if (popupTimerRef.current) {
          window.clearInterval(popupTimerRef.current);
          popupTimerRef.current = null;
        }
        popupRef.current = null;
        setConnecting(null);
        onToast(data.error || 'تعذر إكمال تسجيل الدخول للمنصة', 'err');
      }
    };
    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('message', onMessage);
      if (popupTimerRef.current) window.clearInterval(popupTimerRef.current);
    };
  }, [fetchStatus, onToast]);

  const selectedItem = useMemo(() => {
    return (
      catalogItems.find((i) => i.id === selectedItemId) ||
      catalogItems[0] || {
        id: 'sample',
        title: 'أحدث حلقة متوفرة الآن',
        url: 'https://mimi-tv.app',
        episodeNumber: 1,
        eventKind: 'episode' as const,
      }
    );
  }, [catalogItems, selectedItemId]);

  const generatedCaption = useMemo(() => {
    const s = settingsDraft;
    if (!s) return '';
    const badge =
      selectedItem.eventKind === 'movie'
        ? 'فيلم جديد مترجم الآن!'
        : selectedItem.eventKind === 'series'
          ? 'مسلسل جديد على منصة ميمي!'
          : selectedItem.episodeNumber
            ? `الحلقة ${selectedItem.episodeNumber} متوفرة الآن!`
            : 'حلقة جديدة متوفرة الآن!';
    const episodeLine =
      selectedItem.eventKind === 'episode' && selectedItem.episodeNumber
        ? `📺 الحلقة رقم ${selectedItem.episodeNumber} بجودة عالية`
        : selectedItem.eventKind === 'movie'
          ? '🎞️ فيلم حصري مترجم للعربية'
          : '📺 جميع الحلقات متوفرة الآن';
    const baseUrl = (s.publicBaseUrl || status?.appUrl || window.location.origin).replace(/\/+$/, '');
    const watchUrl = `${baseUrl}/?item=${encodeURIComponent(selectedItem.url)}`;
    return s.captionTemplate
      .replaceAll('{badge}', badge)
      .replaceAll('{title}', selectedItem.title)
      .replaceAll('{episode}', selectedItem.episodeNumber ? String(selectedItem.episodeNumber) : '')
      .replaceAll('{episodeLine}', episodeLine)
      .replaceAll('{url}', watchUrl)
      .replaceAll('{hashtags}', s.hashtags)
      .trim();
  }, [selectedItem, settingsDraft, status?.appUrl]);

  // Render live branded HD template onto HTML5 <canvas>
  useEffect(() => {
    let cancelled = false;
    const render = async () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      setRenderingCanvas(true);
      const width = 1080;
      const height = previewRatio === '4:5' ? 1350 : 1920;
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const theme = THEME_OPTIONS.find((t) => t.id === previewTheme) || THEME_OPTIONS[0];

      // 1. Base cinema gradient background
      const bgGrad = ctx.createLinearGradient(0, 0, width, height);
      bgGrad.addColorStop(0, '#060305');
      bgGrad.addColorStop(0.55, '#15151f');
      bgGrad.addColorStop(1, theme.accentDark);
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      // 2. Load poster via same-origin proxy (prevents tainted canvas on download)
      const posterSrc = selectedItem.poster
        ? `/api/image-proxy?url=${encodeURIComponent(selectedItem.poster)}`
        : '';
      const [posterImg, logoImg] = await Promise.all([
        posterSrc ? loadImageSafe(posterSrc) : Promise.resolve(null),
        loadImageSafe(MIMI_HORIZONTAL_LOGO_URL),
      ]);
      if (cancelled) return;

      if (posterImg) {
        const scale = Math.max(width / posterImg.width, height / posterImg.height);
        const dw = posterImg.width * scale;
        const dh = posterImg.height * scale;
        const dx = (width - dw) / 2;
        const dy = (height - dh) * 0.16;
        ctx.save();
        ctx.globalAlpha = 0.88;
        ctx.drawImage(posterImg, dx, dy, dw, dh);
        ctx.restore();
      }

      // 3. Multi-stop cinema scrims
      const topScrim = ctx.createLinearGradient(0, 0, 0, height * 0.34);
      topScrim.addColorStop(0, 'rgba(13,13,17,0.92)');
      topScrim.addColorStop(1, 'rgba(13,13,17,0)');
      ctx.fillStyle = topScrim;
      ctx.fillRect(0, 0, width, height * 0.34);

      const bottomScrim = ctx.createLinearGradient(0, height * 0.36, 0, height);
      bottomScrim.addColorStop(0, 'rgba(13,13,17,0)');
      bottomScrim.addColorStop(0.45, 'rgba(13,13,17,0.86)');
      bottomScrim.addColorStop(1, 'rgba(10,10,14,0.98)');
      ctx.fillStyle = bottomScrim;
      ctx.fillRect(0, height * 0.36, width, height * 0.64);

      // Accent top glow
      const glow = ctx.createRadialGradient(width * 0.5, height * 0.1, 10, width * 0.5, height * 0.1, width * 0.72);
      glow.addColorStop(0, `${theme.accent}44`);
      glow.addColorStop(1, 'rgba(13,13,17,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, width, height * 0.6);

      // 4. Outer visual-identity frame
      ctx.save();
      drawRoundedRect(ctx, 42, 42, width - 84, height - 84, 42);
      ctx.strokeStyle = `${theme.accent}7a`;
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.restore();

      // 5. Top bar: Logo + Badge
      if (logoImg) {
        const lh = 76;
        const lw = (logoImg.width / Math.max(1, logoImg.height)) * lh;
        ctx.drawImage(logoImg, width - 86 - lw, 86, lw, lh);
      } else {
        ctx.fillStyle = '#ffffff';
        ctx.font = '800 44px "Readex Pro", Tajawal, sans-serif';
        ctx.textAlign = 'right';
        ctx.fillText('ميمي MIMI', width - 86, 142);
      }

      const badgeLabel =
        selectedItem.eventKind === 'movie'
          ? 'فيلم جديد'
          : selectedItem.eventKind === 'series'
            ? 'مسلسل جديد'
            : 'حلقة جديدة';
      ctx.save();
      drawRoundedRect(ctx, 86, 88, 250, 72, 36);
      ctx.fillStyle = theme.accent;
      ctx.fill();
      ctx.fillStyle = theme.textOnAccent;
      ctx.font = '800 34px Tajawal, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(badgeLabel, 211, 125);
      ctx.restore();

      // 6. 4K HDR pill above title
      const contentBaseY = previewRatio === '4:5' ? 760 : 1210;
      ctx.save();
      drawRoundedRect(ctx, width / 2 - 110, contentBaseY - 82, 220, 52, 16);
      ctx.fillStyle = '#f5c451';
      ctx.fill();
      ctx.fillStyle = '#111116';
      ctx.font = '800 28px "JetBrains Mono", Tajawal, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('4K HDR • HD', width / 2, contentBaseY - 56);
      ctx.restore();

      // 7. Arabic Title
      ctx.save();
      ctx.direction = 'rtl';
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 66px "Readex Pro", Tajawal, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.shadowColor = 'rgba(0,0,0,0.8)';
      ctx.shadowBlur = 22;
      const lines = wrapArabicText(ctx, selectedItem.title, width - 160, 2);
      lines.forEach((line, i) => {
        ctx.fillText(line, width / 2, contentBaseY + i * 88);
      });
      ctx.restore();

      // 8. Episode / Subtitle line
      const epLineY = contentBaseY + lines.length * 88 + 26;
      const subText =
        selectedItem.eventKind === 'episode' && selectedItem.episodeNumber
          ? `الحلقة ${selectedItem.episodeNumber} • مترجمة للعربية`
          : selectedItem.eventKind === 'movie'
            ? 'فيلم مترجم حصري • جودة عالية'
            : 'جميع الحلقات متوفرة الآن';
      ctx.fillStyle = theme.accent;
      ctx.font = '700 40px Tajawal, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(subText, width / 2, epLineY);

      // 9. Call-To-Action pill
      const ctaY = epLineY + 72;
      ctx.save();
      drawRoundedRect(ctx, width / 2 - 270, ctaY, 540, 96, 28);
      ctx.fillStyle = theme.accent;
      ctx.shadowColor = `${theme.accent}88`;
      ctx.shadowBlur = 32;
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = theme.textOnAccent;
      ctx.font = '800 38px Tajawal, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('▶  شاهد الآن على منصة ميمي', width / 2, ctaY + 49);
      ctx.restore();

      // 10. Brand Footer
      ctx.fillStyle = '#e4e4e7';
      ctx.font = '600 30px Tajawal, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(
        settingsDraft?.brandTagline || 'حلقة جديدة الآن على منصة ميمي',
        width / 2,
        height - 150,
      );
      ctx.fillStyle = '#a1a1aa';
      ctx.font = '500 25px Tajawal, sans-serif';
      ctx.fillText(
        settingsDraft?.brandFooter || 'شاهد بجودة 4K بدون إعلانات',
        width / 2,
        height - 96,
      );

      setRenderingCanvas(false);
    };

    void render();
    return () => {
      cancelled = true;
    };
  }, [previewRatio, previewTheme, selectedItem, settingsDraft?.brandFooter, settingsDraft?.brandTagline]);

  const copyText = async (key: string, text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      onToast(`تم نسخ ${label}`, 'ok');
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      onToast('تعذر النسخ تلقائياً', 'err');
    }
  };

  const handleDownloadCard = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      const link = document.createElement('a');
      const safeName = (selectedItem.title || 'mimi-card').replace(/[^a-zA-Z0-9\u0600-\u06FF_-]+/g, '-').slice(0, 40);
      link.download = `mimi-${safeName}-${previewRatio.replace(':', 'x')}.png`;
      link.href = canvas.toDataURL('image/png', 0.95);
      link.click();
      onToast('تم تنزيل قالب الهوية البصرية بجودة HD (PNG)!', 'ok');
    } catch {
      onToast('تعذر تصدير الصورة — جرّب اختيار عمل آخر', 'err');
    }
  };

  const handleSaveSettings = async () => {
    if (!settingsDraft) return;
    setSaving(true);
    try {
      const resp = await fetch('/api/admin/social/settings', {
        method: 'PUT',
        credentials: 'include',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(settingsDraft),
      });
      const data = (await resp.json()) as {ok?: boolean; settings?: SocialPublisherSettings; error?: string};
      if (!resp.ok || !data.ok) throw new Error(data.error || 'تعذر حفظ الإعدادات');
      if (data.settings) setSettingsDraft(data.settings);
      onToast('تم حفظ إعدادات النشر التلقائي بنجاح', 'ok');
      void fetchStatus();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'فشل حفظ الإعدادات', 'err');
    } finally {
      setSaving(false);
    }
  };

  const handleConnectPlatform = async (platform: SocialPlatform) => {
    setConnecting(platform);
    try {
      const resp = await fetch(`/api/admin/social/auth-url/${platform}`, {credentials: 'include'});
      const data = (await resp.json()) as {ok?: boolean; url?: string; error?: string};
      if (!resp.ok || !data.ok || !data.url) {
        setConnecting(null);
        onToast(data.error || 'يلزم إعداد مفاتيح التطبيق أولاً', 'err');
        return;
      }
      const win = window.open(
        data.url,
        `mimi_${platform}_oauth`,
        'width=600,height=720,menubar=no,toolbar=no,status=no',
      );
      if (!win) {
        setConnecting(null);
        onToast('المتصفح حظر النافذة المنبثقة — يرجى السماح بالنوافذ المنبثقة لهذا الموقع.', 'err');
        return;
      }
      popupRef.current = win;
      if (popupTimerRef.current) window.clearInterval(popupTimerRef.current);
      popupTimerRef.current = window.setInterval(() => {
        if (!popupRef.current || popupRef.current.closed) {
          if (popupTimerRef.current) {
            window.clearInterval(popupTimerRef.current);
            popupTimerRef.current = null;
          }
          popupRef.current = null;
          setConnecting(null);
          void fetchStatus();
        }
      }, 600);
    } catch (err) {
      setConnecting(null);
      onToast(err instanceof Error ? err.message : 'تعذر بدء الربط', 'err');
    }
  };

  const handleDisconnectPlatform = async (platform: SocialPlatform) => {
    try {
      const resp = await fetch(`/api/admin/social/disconnect/${platform}`, {
        method: 'POST',
        credentials: 'include',
      });
      if (!resp.ok) throw new Error('تعذر فصل الحساب');
      onToast(`تم فصل حساب ${platform === 'tiktok' ? 'تيك توك' : 'إنستغرام'}`, 'ok');
      void fetchStatus();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'حدث خطأ', 'err');
    }
  };

  const handlePublishNow = async () => {
    const platforms: SocialPlatform[] = [];
    if (targetTikTok) platforms.push('tiktok');
    if (targetInstagram) platforms.push('instagram');
    if (platforms.length === 0) {
      onToast('اختر منصة واحدة على الأقل (تيك توك أو إنستغرام)', 'err');
      return;
    }
    setPublishing(true);
    try {
      const resp = await fetch('/api/admin/social/publish-now', {
        method: 'POST',
        credentials: 'include',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          item: {
            id: selectedItem.id,
            title: selectedItem.title,
            url: selectedItem.url,
            poster: selectedItem.poster,
            widePoster: selectedItem.widePoster,
            episodeNumber: selectedItem.episodeNumber,
            type: selectedItem.type,
          },
          eventKind: selectedItem.eventKind,
          platforms,
          captionOverride: captionOverride.trim() || generatedCaption,
          theme: previewTheme,
          ratio: previewRatio,
        }),
      });
      const data = (await resp.json()) as {ok?: boolean; entry?: SocialPostLogEntry; error?: string};
      if (!resp.ok || !data.ok) throw new Error(data.error || 'تعذر تنفيذ النشر');
      onToast(data.entry?.details || 'تم تجهيز/نشر المحتوى بنجاح', 'ok');
      void fetchStatus();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'فشل النشر', 'err');
    } finally {
      setPublishing(false);
    }
  };

  const handleSyncLatestEvents = async () => {
    setSyncing(true);
    try {
      const resp = await fetch('/api/admin/social/sync-events', {
        method: 'POST',
        credentials: 'include',
      });
      const data = (await resp.json()) as {ok?: boolean; processed?: number; error?: string};
      if (!resp.ok || !data.ok) throw new Error(data.error || 'تعذر فحص الأحداث');
      onToast(
        data.processed && data.processed > 0
          ? `تم التقاط ونشر/جدولة ${data.processed} حدث جديد بالقالب البصري!`
          : 'لا توجد حلقات أو مسلسلات جديدة غير منشورة حالياً',
        'ok',
      );
      void fetchStatus();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'فشل فحص الأحداث', 'err');
    } finally {
      setSyncing(false);
    }
  };

  const handleDeleteLog = async (id: string) => {
    try {
      const resp = await fetch(`/api/admin/social/log/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (resp.ok) {
        void fetchStatus();
      }
    } catch {
      // Ignore
    }
  };

  const filteredLogs = useMemo(() => {
    const all = status?.logs || [];
    if (logFilter === 'all') return all;
    return all.filter((l) => l.status === logFilter);
  }, [logFilter, status?.logs]);

  if (loading || !status || !settingsDraft) {
    return (
      <div className="flex items-center justify-center py-20 gap-3 text-zinc-300">
        <Loader2 className="w-5 h-5 animate-spin text-[#ff1f4b]" />
        <span className="text-sm font-semibold">جاري تحميل نظام النشر التلقائي...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-[#11161d] border border-white/[0.08] rounded-2xl p-5">
        <div className="space-y-1">
          <h2 className="text-lg sm:text-xl font-extrabold text-white flex items-center gap-2.5">
            <Share2 className="w-5 h-5 text-[#ff1f4b]" />
            <span>النشر التلقائي لتيك توك وإنستغرام</span>
          </h2>
          <p className="text-xs sm:text-sm text-zinc-400">
            ربط مباشر عبر OAuth 2.0، وتوليد قوالب هوية بصرية للمنصة مع نشر تلقائي لكل حلقة ومسلسل وفيلم جديد.
          </p>
        </div>

        <button
          type="button"
          onClick={handleSyncLatestEvents}
          disabled={syncing}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#ff1f4b] hover:bg-[#ff3b61] text-white text-xs sm:text-sm font-bold shadow-[0_8px_24px_-8px_rgba(255,31,75,0.7)] transition-all cursor-pointer disabled:opacity-60 shrink-0"
        >
          {syncing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          <span>فحص ونشر الأحداث الجديدة الآن</span>
        </button>
      </div>

      {/* Stats Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          {label: 'إجمالي الأحداث', value: status.stats.totalEvents, color: 'text-white'},
          {label: 'منشور تلقائياً', value: status.stats.publishedCount, color: 'text-emerald-400'},
          {label: 'جاهز بالانتظار', value: status.stats.queuedCount, color: 'text-amber-300'},
          {label: 'أعمال مُراقَبة', value: status.stats.seenCount, color: 'text-sky-300'},
        ].map((stat) => (
          <div
            key={stat.label}
            className="rounded-2xl bg-[#11161d] border border-white/[0.08] p-4 space-y-1"
          >
            <p className="text-[11px] font-semibold text-zinc-400">{stat.label}</p>
            <p className={`text-2xl font-extrabold font-mono-nums ${stat.color}`}>{stat.value}</p>
          </div>
        ))}
      </div>

      {/* Account Connection Cards: TikTok & Instagram */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {(['tiktok', 'instagram'] as const).map((platform) => {
          const acc = status.accounts[platform];
          const isTikTok = platform === 'tiktok';
          const name = isTikTok ? 'تيك توك (TikTok)' : 'إنستغرام (Instagram)';
          const accentBorder = isTikTok ? 'border-cyan-500/25' : 'border-pink-500/25';
          const iconSrc = isTikTok ? '/assets/tiktok-official.jpg' : '/assets/instagram-official.jpg';
          return (
            <div
              key={platform}
              className={`rounded-2xl bg-[#11161d] border ${accentBorder} p-5 flex flex-col justify-between gap-4`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <img
                    src={iconSrc}
                    alt={name}
                    className="w-12 h-12 rounded-xl object-cover border border-white/15 shrink-0"
                  />
                  <div className="min-w-0">
                    <h3 className="text-sm sm:text-base font-extrabold text-white truncate">{name}</h3>
                    <p className="text-xs text-zinc-400 truncate">
                      {acc.connected
                        ? `متصل: ${acc.username ? `@${acc.username}` : acc.displayName || 'حساب نشط'}`
                        : acc.configured
                          ? 'جاهز للربط المباشر عبر تسجيل الدخول'
                          : 'بانتظار إضافة مفاتيح التطبيق (API Secrets)'}
                    </p>
                  </div>
                </div>
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 ${
                    acc.connected
                      ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                      : acc.configured
                        ? 'bg-amber-500/15 text-amber-200 border border-amber-500/30'
                        : 'bg-zinc-800 text-zinc-300 border border-white/10'
                  }`}
                >
                  {acc.connected ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" /> متصل
                    </>
                  ) : (
                    <>
                      <Clock className="w-3.5 h-3.5" /> غير متصل
                    </>
                  )}
                </span>
              </div>

              {/* Callback URL & Missing Env Keys */}
              <div className="space-y-2 rounded-xl bg-[#0d0509] border border-white/[0.06] p-3">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="text-zinc-400 font-semibold flex items-center gap-1.5">
                    <Link2 className="w-3.5 h-3.5" /> رابط إعادة التوجيه (Callback URL):
                  </span>
                  <button
                    type="button"
                    onClick={() => copyText(`cb-${platform}`, acc.callbackUrl, 'رابط Callback')}
                    className="inline-flex items-center gap-1 text-zinc-300 hover:text-white cursor-pointer"
                  >
                    {copiedKey === `cb-${platform}` ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>نسخ</span>
                  </button>
                </div>
                <p dir="ltr" className="text-[11px] font-mono text-zinc-300 break-all bg-black/40 rounded-lg px-2.5 py-1.5">
                  {acc.callbackUrl}
                </p>
                {acc.missingEnvKeys.length > 0 && (
                  <p className="text-[11px] text-amber-300/90 leading-relaxed">
                    أضف في Settings → Secrets:{' '}
                    <span dir="ltr" className="font-mono font-bold text-amber-200">
                      {acc.missingEnvKeys.join(' , ')}
                    </span>
                  </p>
                )}
              </div>

              <div className="flex items-center gap-2">
                {acc.connected ? (
                  <button
                    type="button"
                    onClick={() => handleDisconnectPlatform(platform)}
                    className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-rose-200 text-xs font-bold cursor-pointer"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>فصل الحساب</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleConnectPlatform(platform)}
                    disabled={connecting === platform}
                    className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white text-[#060305] hover:bg-zinc-200 text-xs font-extrabold cursor-pointer disabled:opacity-60"
                  >
                    {connecting === platform ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <LogIn className="w-4 h-4" />
                    )}
                    <span>تسجيل الدخول وربط {isTikTok ? 'تيك توك' : 'إنستغرام'}</span>
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Visual Identity Template Studio + Instant Publish */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-5 rounded-2xl bg-[#11161d] border border-white/[0.08] p-5 space-y-4 flex flex-col items-center">
          <div className="w-full flex items-center justify-between gap-2">
            <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
              <ImageIcon className="w-4 h-4 text-[#ff1f4b]" />
              <span>معاينة قالب الهوية البصرية</span>
            </h3>
            {renderingCanvas && <Loader2 className="w-4 h-4 animate-spin text-zinc-400" />}
          </div>

          <div
            className={`relative w-full max-w-[300px] rounded-2xl overflow-hidden border border-white/15 bg-black shadow-2xl ${
              previewRatio === '4:5' ? 'aspect-[4/5]' : 'aspect-[9/16]'
            }`}
          >
            <canvas ref={canvasRef} className="w-full h-full object-contain block" />
          </div>

          <div className="w-full flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleDownloadCard}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] border border-white/10 text-white text-xs font-bold cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>تنزيل PNG بجودة HD</span>
            </button>
            <button
              type="button"
              onClick={() => copyText('caption', captionOverride.trim() || generatedCaption, 'النص والهاشتاغات')}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-zinc-200 text-xs font-bold cursor-pointer"
            >
              {copiedKey === 'caption' ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
              <span>نسخ الوصف</span>
            </button>
          </div>
        </div>

        <div className="xl:col-span-7 rounded-2xl bg-[#11161d] border border-white/[0.08] p-5 space-y-4">
          <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
            <Film className="w-4 h-4 text-[#ff1f4b]" />
            <span>استوديو إنشاء ونشر حلقة أو مسلسل</span>
          </h3>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-zinc-300">اختر العمل من الكتالوج</label>
            <select
              value={selectedItemId}
              onChange={(e) => {
                setSelectedItemId(e.target.value);
                setCaptionOverride('');
              }}
              className="w-full rounded-xl bg-[#0d0509] border border-white/12 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-[#ff1f4b]"
            >
              {catalogItems.length === 0 ? (
                <option value="sample">عمل تجريبي</option>
              ) : (
                catalogItems.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.eventKind === 'movie' ? '🎬 فيلم: ' : item.eventKind === 'series' ? '📺 مسلسل: ' : '🔥 حلقة: '}
                    {item.title}
                    {item.episodeNumber ? ` (الحلقة ${item.episodeNumber})` : ''}
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-zinc-300">سمة الهوية البصرية</label>
              <div className="flex gap-1.5">
                {THEME_OPTIONS.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setPreviewTheme(t.id)}
                    className={`flex-1 py-2 px-2 rounded-xl text-[11px] font-bold border transition-colors cursor-pointer ${
                      previewTheme === t.id
                        ? 'bg-[#ff1f4b]/20 border-[#ff1f4b] text-white'
                        : 'bg-[#0d0509] border-white/10 text-zinc-400 hover:text-white'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-zinc-300">المقاس</label>
              <div className="flex gap-1.5">
                {(['9:16', '4:5'] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setPreviewRatio(r)}
                    className={`flex-1 py-2 px-2 rounded-xl text-[11px] font-bold border transition-colors cursor-pointer ${
                      previewRatio === r
                        ? 'bg-[#ff1f4b]/20 border-[#ff1f4b] text-white'
                        : 'bg-[#0d0509] border-white/10 text-zinc-400 hover:text-white'
                    }`}
                  >
                    {r === '9:16' ? '9:16 ريلز / تيك توك' : '4:5 منشور إنستغرام'}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-zinc-300">نص المنشور (يمكنك التعديل قبل النشر)</label>
            <textarea
              rows={5}
              value={captionOverride || generatedCaption}
              onChange={(e) => setCaptionOverride(e.target.value)}
              className="w-full rounded-xl bg-[#0d0509] border border-white/12 px-3.5 py-2.5 text-xs sm:text-sm text-zinc-100 leading-relaxed focus:outline-none focus:border-[#ff1f4b]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <label className="inline-flex items-center gap-2 text-xs font-bold text-zinc-200 cursor-pointer">
              <input
                type="checkbox"
                checked={targetTikTok}
                onChange={(e) => setTargetTikTok(e.target.checked)}
                className="accent-[#ff1f4b] w-4 h-4"
              />
              نشر على تيك توك
            </label>
            <label className="inline-flex items-center gap-2 text-xs font-bold text-zinc-200 cursor-pointer">
              <input
                type="checkbox"
                checked={targetInstagram}
                onChange={(e) => setTargetInstagram(e.target.checked)}
                className="accent-[#ff1f4b] w-4 h-4"
              />
              نشر على إنستغرام
            </label>

            <button
              type="button"
              onClick={handlePublishNow}
              disabled={publishing}
              className="mr-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#ff1f4b] hover:bg-[#ff3b61] text-white text-xs sm:text-sm font-extrabold cursor-pointer disabled:opacity-60"
            >
              {publishing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              <span>نشر / جدولة بالقالب الآن</span>
            </button>
          </div>
        </div>
      </div>

      {/* Automation Settings */}
      <div className="rounded-2xl bg-[#11161d] border border-white/[0.08] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm sm:text-base font-extrabold text-white">إعدادات السكربت التلقائي لجميع أحداث الحلقات</h3>
          <button
            type="button"
            onClick={handleSaveSettings}
            disabled={saving}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
            <span>حفظ الإعدادات</span>
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          {[
            {key: 'enabled', label: 'تفعيل النشر التلقائي'},
            {key: 'autoPublishTikTok', label: 'تيك توك تلقائي'},
            {key: 'autoPublishInstagram', label: 'إنستغرام تلقائي'},
            {key: 'publishEpisodes', label: 'أحداث الحلقات'},
            {key: 'publishSeries', label: 'المسلسلات الجديدة'},
            {key: 'publishMovies', label: 'الأفلام الجديدة'},
          ].map((item) => {
            const k = item.key as keyof Pick<
              SocialPublisherSettings,
              | 'enabled'
              | 'autoPublishTikTok'
              | 'autoPublishInstagram'
              | 'publishEpisodes'
              | 'publishSeries'
              | 'publishMovies'
            >;
            const checked = Boolean(settingsDraft[k]);
            return (
              <label
                key={item.key}
                className={`flex items-center gap-2 p-3 rounded-xl border text-xs font-bold cursor-pointer transition-colors ${
                  checked
                    ? 'bg-[#ff1f4b]/15 border-[#ff1f4b]/50 text-white'
                    : 'bg-[#0d0509] border-white/10 text-zinc-400'
                }`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(e) => setSettingsDraft({...settingsDraft, [k]: e.target.checked})}
                  className="accent-[#ff1f4b] w-4 h-4 shrink-0"
                />
                <span className="leading-snug">{item.label}</span>
              </label>
            );
          })}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-zinc-300">عبارة الهوية البصرية (أعلى الفوتر)</label>
            <input
              type="text"
              value={settingsDraft.brandTagline}
              onChange={(e) => setSettingsDraft({...settingsDraft, brandTagline: e.target.value})}
              className="w-full rounded-xl bg-[#0d0509] border border-white/12 px-3.5 py-2.5 text-sm text-white"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-zinc-300">الرابط العام للمنصة (اختياري)</label>
            <input
              type="url"
              dir="ltr"
              placeholder={status.appUrl}
              value={settingsDraft.publicBaseUrl}
              onChange={(e) => setSettingsDraft({...settingsDraft, publicBaseUrl: e.target.value})}
              className="w-full rounded-xl bg-[#0d0509] border border-white/12 px-3.5 py-2.5 text-sm text-white"
            />
          </div>
          <div className="space-y-1.5 md:col-span-2">
            <label className="text-xs font-semibold text-zinc-300">
              الهاشتاغات الافتراضية
            </label>
            <input
              type="text"
              value={settingsDraft.hashtags}
              onChange={(e) => setSettingsDraft({...settingsDraft, hashtags: e.target.value})}
              className="w-full rounded-xl bg-[#0d0509] border border-white/12 px-3.5 py-2.5 text-sm text-white"
            />
          </div>
          <div className="space-y-1.5 md:col-span-2">
            <label className="text-xs font-semibold text-zinc-300">
              قالب النص التلقائي (المتغيرات: {'{badge}'}, {'{title}'}, {'{episode}'}, {'{episodeLine}'}, {'{url}'}, {'{hashtags}'})
            </label>
            <textarea
              rows={4}
              value={settingsDraft.captionTemplate}
              onChange={(e) => setSettingsDraft({...settingsDraft, captionTemplate: e.target.value})}
              className="w-full rounded-xl bg-[#0d0509] border border-white/12 px-3.5 py-2.5 text-xs sm:text-sm text-zinc-100 leading-relaxed"
            />
          </div>
        </div>
      </div>

      {/* Publishing History Log */}
      <div className="rounded-2xl bg-[#11161d] border border-white/[0.08] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm sm:text-base font-extrabold text-white">سجل أحداث النشر والجدولة</h3>
          <div className="flex flex-wrap items-center gap-1.5">
            {(['all', 'published', 'queued', 'failed'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setLogFilter(f)}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer ${
                  logFilter === f
                    ? 'bg-[#ff1f4b] text-white'
                    : 'bg-white/[0.05] text-zinc-400 hover:text-white'
                }`}
              >
                {f === 'all' ? 'الكل' : f === 'published' ? 'منشور' : f === 'queued' ? 'بالانتظار' : 'فشل'}
              </button>
            ))}
            <button
              type="button"
              onClick={() => void fetchStatus()}
              className="p-1.5 rounded-lg bg-white/[0.05] text-zinc-300 hover:text-white cursor-pointer"
              title="تحديث"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>
        </div>

        {filteredLogs.length === 0 ? (
          <p className="text-center text-xs sm:text-sm text-zinc-400 py-10">
            لا توجد سجلات مطابقة حالياً — اضغط «فحص ونشر الأحداث الجديدة الآن» أو انشر من الاستوديو أعلاه.
          </p>
        ) : (
          <div className="space-y-2.5 max-h-[420px] overflow-y-auto overscroll-auto touch-pan-y pr-1">
            {filteredLogs.map((entry) => (
              <div
                key={entry.id}
                className="flex flex-col sm:flex-row sm:items-center gap-3 p-3 rounded-xl bg-[#0d0509] border border-white/[0.07]"
              >
                {entry.posterUrl && (
                  <img
                    src={entry.posterUrl}
                    alt={entry.title}
                    referrerPolicy="no-referrer"
                    className="w-12 h-16 rounded-lg object-cover shrink-0 bg-zinc-900"
                  />
                )}
                <div className="flex-1 min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs sm:text-sm font-bold text-white truncate">{entry.title}</span>
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        entry.status === 'published'
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : entry.status === 'failed'
                            ? 'bg-rose-500/15 text-rose-300'
                            : 'bg-amber-500/15 text-amber-200'
                      }`}
                    >
                      {entry.status === 'published' ? (
                        <CheckCircle2 className="w-3 h-3" />
                      ) : entry.status === 'failed' ? (
                        <XCircle className="w-3 h-3" />
                      ) : (
                        <Clock className="w-3 h-3" />
                      )}
                      {entry.status === 'published' ? 'منشور' : entry.status === 'failed' ? 'فشل' : 'جاهز بالانتظار'}
                    </span>
                    <span className="text-[10px] text-zinc-400">
                      {entry.platforms.map((p) => (p === 'tiktok' ? 'تيك توك' : 'إنستغرام')).join(' + ')}
                    </span>
                  </div>
                  <p className="text-[11px] text-zinc-400 line-clamp-2">{entry.details}</p>
                  <p className="text-[10px] text-zinc-500 font-mono-nums">
                    {new Date(entry.createdAt).toLocaleString('ar-IQ')}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => copyText(`log-${entry.id}`, entry.caption, 'وصف المنشور')}
                    className="p-2 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-zinc-300 cursor-pointer"
                    title="نسخ الوصف"
                  >
                    {copiedKey === `log-${entry.id}` ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                  {entry.permalink && (
                    <a
                      href={entry.permalink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="p-2 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-zinc-300"
                      title="عرض المنشور"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => handleDeleteLog(entry.id)}
                    className="p-2 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 cursor-pointer"
                    title="حذف السجل"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
