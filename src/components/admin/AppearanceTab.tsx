import {Check, Eye, Play, RotateCcw, Save, ShieldCheck, SlidersHorizontal, Trash2, Upload, X} from 'lucide-react';
import {useEffect, useState} from 'react';
import type {
  PlayerLogoFrame,
  PlayerLogoSize,
  SiteControlsConfig,
  SiteSettings,
  WatermarkPosition,
} from '../../types.ts';
import {DEFAULT_PLAYER_LOGO_URL, MIMI_LOGO_FALLBACK} from '../../lib/branding.ts';
import {getPlayerLogoTrimStyle} from '../PlayerWatermark.tsx';
import {CinematicIntro, INTRO_TEMPLATES, type IntroPosterItem} from '../CinematicIntro.tsx';
import {
  DEFAULT_COVER_PHRASES,
  LOGO_COVER_STYLES,
  getLogoCoverStyle,
} from '../../lib/logoCoverStyles.ts';
import {INTRO_LOGO_EFFECTS, INTRO_TEXT_EFFECTS} from '../../lib/playerEffects.ts';
import {type AppearanceTabProps, safeReadJson} from './types.ts';

const INTRO_SCENE_EFFECTS: Array<{id: NonNullable<SiteSettings['introEffect']>; label: string}> = [
  {id: 'cinema-zoom', label: 'زوم سينمائي ناعم (Ken Burns)'},
  {id: 'crimson-burst', label: 'انفجار طاقة متوهج'},
  {id: 'focus-reveal', label: 'كشف بؤري من الضباب'},
  {id: 'anamorphic-rise', label: 'أشعة أنامورفيك صاعدة'},
];

const INTRO_GLOW_PRESETS = [
  {hex: '#ff1f4b', label: 'قرمزي'},
  {hex: '#e11d48', label: 'روبي'},
  {hex: '#f59e0b', label: 'ذهبي'},
  {hex: '#38bdf8', label: 'سماوي'},
  {hex: '#a855f7', label: 'بنفسجي'},
  {hex: '#10b981', label: 'زمردي'},
];

const TOGGLE_ITEMS: Array<{key: keyof SiteControlsConfig; label: string}> = [
  {key: 'showHero', label: 'البانر الرئيسي'},
  {key: 'showContinueWatching', label: 'تابع المشاهدة'},
  {key: 'showLatestEpisodes', label: 'أحدث الحلقات'},
  {key: 'showAllSeries', label: 'المسلسلات'},
  {key: 'showMovies', label: 'الأفلام'},
  {key: 'showCompletedSeries', label: 'المسلسلات الكاملة'},
  {key: 'showCustomSections', label: 'الأقسام المدمجة'},
  {key: 'showFavoritesNav', label: 'المفضلة'},
  {key: 'showDownloadNav', label: 'زر تحميل التطبيق'},
  {key: 'showSearchButton', label: 'زر البحث'},
  {key: 'showAccountButton', label: 'زر الحساب'},
  {key: 'showNotificationsBell', label: 'جرس الإشعارات'},
  {key: 'showSocialButtons', label: 'روابط السوشيال'},
  {key: 'showSupportButton', label: 'زر الدعم'},
  {key: 'showVisitorCounter', label: 'عداد الزوار'},
  {key: 'maintenanceMode', label: 'وضع الصيانة'},
];

const inputCls =
  'w-full h-10 px-3 rounded-lg bg-[#0c0508] border border-white/[0.1] focus:border-[#ff1f4b] focus:outline-none text-sm text-zinc-100 placeholder:text-zinc-600 transition-colors';

export function AppearanceTab({
  settings,
  saving,
  onChange,
  onSave,
  onNotify,
}: AppearanceTabProps) {
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [uploadingPlayerLogo, setUploadingPlayerLogo] = useState(false);
  const [uploadingIntroLogo, setUploadingIntroLogo] = useState(false);
  const [showIntroPreview, setShowIntroPreview] = useState(false);
  const [introPreviewKey, setIntroPreviewKey] = useState(0);
  const [previewPosters, setPreviewPosters] = useState<IntroPosterItem[]>([]);
  const [previewStep, setPreviewStep] = useState(0);
  const sc = settings.siteControls || {};
  const activeCoverStyleId = settings.playerLogoCoverStyle || 'obsidian-gold';
  const activeCoverStyle = getLogoCoverStyle(activeCoverStyleId);
  const activePlayerOpacity = Math.max(0.25, Math.min(1, Number(settings.playerLogoOpacity ?? 0.95)));
  const activePlayerFrame: PlayerLogoFrame = settings.playerLogoFrame || 'none';
  const activePlayerSize: PlayerLogoSize = settings.playerLogoSize || 'sm';
  const activeFreeMode = Boolean(settings.playerLogoFreeMode);
  const activeLogoX = Number.isFinite(settings.playerLogoX) ? Number(settings.playerLogoX) : 94;
  const activeLogoY = Number.isFinite(settings.playerLogoY) ? Number(settings.playerLogoY) : 6;
  const activeLogoScalePct = Number.isFinite(settings.playerLogoScalePct)
    ? Number(settings.playerLogoScalePct)
    : 7.5;
  const activeLogoRotation = Number.isFinite(settings.playerLogoRotation)
    ? Number(settings.playerLogoRotation)
    : 0;
  const [draggingLogo, setDraggingLogo] = useState(false);
  const phrasesEnabled = settings.playerCoverPhrasesEnabled ?? true;
  const coverPhrases =
    settings.playerCoverPhrases && settings.playerCoverPhrases.length > 0
      ? settings.playerCoverPhrases
      : DEFAULT_COVER_PHRASES;
  const coverCycleMs = Math.max(1800, Math.min(12000, settings.playerCoverCycleMs || 3600));

  useEffect(() => {
    if (!showIntroPreview || previewPosters.length > 0) return;
    let active = true;
    fetch('/api/home')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data) return;
        const eps = Array.isArray(data.latestEpisodes) ? data.latestEpisodes : [];
        const items: IntroPosterItem[] = eps
          .map((ep: {poster?: string; title?: string}) => ({
            url: String(ep?.poster || '').trim(),
            title: ep?.title ? String(ep.title) : undefined,
          }))
          .filter((it: IntroPosterItem) => Boolean(it.url))
          .slice(0, 12);
        if (items.length > 0) setPreviewPosters(items);
      })
      .catch(() => {
        // Fallback posters handled inside CinematicIntro
      });
    return () => {
      active = false;
    };
  }, [showIntroPreview, previewPosters.length]);

  useEffect(() => {
    if (!phrasesEnabled || coverPhrases.length === 0) {
      setPreviewStep(0);
      return;
    }
    const id = window.setInterval(() => {
      setPreviewStep((prev) => (prev + 1) % (coverPhrases.length * 2));
    }, Math.min(2800, coverCycleMs));
    return () => window.clearInterval(id);
  }, [phrasesEnabled, coverPhrases.length, coverCycleMs]);

  const updateField = <K extends keyof SiteSettings>(key: K, value: SiteSettings[K]) => {
    onChange({...settings, [key]: value});
  };

  const updateControl = <K extends keyof SiteControlsConfig>(
    key: K,
    value: SiteControlsConfig[K],
  ) => {
    onChange({
      ...settings,
      siteControls: {...sc, [key]: value},
    });
  };

  const handleVideoUpload = async (file: File) => {
    setUploadingVideo(true);
    try {
      const res = await fetch('/api/admin/upload-intro-video', {
        method: 'POST',
        headers: {'Content-Type': file.type || 'video/mp4'},
        credentials: 'include',
        body: file,
      });
      const data = await safeReadJson<{ok?: boolean; error?: string; url?: string}>(res);
      if (!res.ok || !data?.ok || !data.url) {
        onNotify('err', data?.error || 'تعذر رفع فيديو الانترو');
        return;
      }
      const next: SiteSettings = {
        ...settings,
        introEnabled: true,
        introVideoUrl: data.url,
        introMode: 'video',
      };
      onChange(next);
      await onSave(next);
      onNotify('ok', 'تم رفع فيديو الانترو وتفعيله تلقائياً على جميع المنصات');
    } catch {
      onNotify('err', 'تعذر الاتصال أثناء رفع الفيديو');
    } finally {
      setUploadingVideo(false);
    }
  };

  const handleRemoveVideo = async () => {
    try {
      const res = await fetch('/api/admin/upload-intro-video', {
        method: 'DELETE',
        credentials: 'include',
      });
      if (!res.ok) {
        onNotify('err', 'تعذر حذف الفيديو المرفوع');
        return;
      }
      const next: SiteSettings = {
        ...settings,
        introMode: 'poster',
        introVideoUrl: '/assets/mimi-intro-drama.mp4',
      };
      onChange(next);
      await onSave(next);
      onNotify('ok', 'تمت العودة إلى قوالب الانترو السينمائية');
    } catch {
      onNotify('err', 'تعذر حذف الفيديو المرفوع');
    }
  };

  const handlePlayerLogoUpload = async (file: File) => {
    setUploadingPlayerLogo(true);
    try {
      const res = await fetch('/api/admin/upload-player-logo', {
        method: 'POST',
        headers: {'Content-Type': file.type || 'image/png'},
        credentials: 'include',
        body: file,
      });
      const data = await safeReadJson<{ok?: boolean; error?: string; url?: string}>(res);
      if (!res.ok || !data?.ok || !data.url) {
        onNotify('err', data?.error || 'تعذر رفع شعار المشغل');
        return;
      }
      // ONLY swap playerLogoUrl — keep every other player/watermark setting completely unchanged!
      onChange({...settings, playerLogoUrl: data.url});
      onNotify('ok', 'تم رفع وتفعيل شعار المشغل فوراً مع حفظ جميع الإعدادات الحالية كاملة');
    } catch {
      onNotify('err', 'تعذر الاتصال أثناء رفع الشعار');
    } finally {
      setUploadingPlayerLogo(false);
    }
  };

  const handleIntroLogoUpload = async (file: File) => {
    setUploadingIntroLogo(true);
    try {
      const res = await fetch('/api/admin/upload-player-logo?target=intro', {
        method: 'POST',
        headers: {'Content-Type': file.type || 'image/png'},
        credentials: 'include',
        body: file,
      });
      const data = await safeReadJson<{ok?: boolean; error?: string; url?: string}>(res);
      if (!res.ok || !data?.ok || !data.url) {
        onNotify('err', data?.error || 'تعذر رفع أيقونة الانترو');
        return;
      }
      onChange({...settings, introLogoUrl: data.url});
      onNotify('ok', 'تم رفع وحفظ أيقونة الانترو الجديدة بنجاح');
    } catch {
      onNotify('err', 'تعذر الاتصال أثناء رفع الأيقونة');
    } finally {
      setUploadingIntroLogo(false);
    }
  };

  const handleResetPlayerLogo = async () => {
    try {
      const res = await fetch('/api/admin/upload-player-logo', {
        method: 'DELETE',
        credentials: 'include',
      });
      const data = await safeReadJson<{ok?: boolean}>(res);
      if (!res.ok || !data?.ok) {
        onNotify('err', 'تعذر استعادة الشعار الافتراضي');
        return;
      }
      onChange({...settings, playerLogoUrl: DEFAULT_PLAYER_LOGO_URL});
      onNotify('ok', 'تمت استعادة الشعار الافتراضي للمشغل مع بقاء جميع الإعدادات الأخرى');
    } catch {
      onNotify('err', 'تعذر استعادة الشعار الافتراضي');
    }
  };

  return (
    <div className="space-y-6">
      {/* Brand Identity */}
      <section className="rounded-xl bg-[#111118] border border-white/[0.07] p-5 space-y-4">
        <div className="flex items-center justify-between border-b border-white/[0.06] pb-3">
          <h2 className="text-sm font-bold text-white">الهوية والشعارات</h2>
          <button
            type="button"
            disabled={saving}
            onClick={() => void onSave()}
            className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-[#ff1f4b] hover:bg-[#ff4d6d] disabled:opacity-50 text-[#060305] text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'جارٍ الحفظ...' : 'حفظ التغييرات'}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <label className="space-y-1.5 block">
            <span className="text-xs font-medium text-zinc-400">اسم المنصة</span>
            <input
              type="text"
              value={settings.siteName}
              onChange={(e) => updateField('siteName', e.target.value)}
              className={inputCls}
            />
          </label>
          <label className="space-y-1.5 block">
            <span className="text-xs font-medium text-zinc-400">الوصف المختصر</span>
            <input
              type="text"
              value={settings.tagline}
              onChange={(e) => updateField('tagline', e.target.value)}
              className={inputCls}
            />
          </label>
          <label className="space-y-1.5 block">
            <span className="text-xs font-medium text-zinc-400">رابط أيقونة المنصة</span>
            <input
              type="text"
              dir="ltr"
              value={settings.logoUrl || ''}
              onChange={(e) => updateField('logoUrl', e.target.value)}
              className={`${inputCls} font-mono text-xs`}
            />
          </label>
          <div className="space-y-2 md:col-span-2 rounded-xl bg-[#0c0508] border border-white/[0.08] p-3.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <span className="text-xs font-bold text-white block">
                  تغيير شعار المشغل فقط (يأخذ جميع الإعدادات الحالية تلقائياً)
                </span>
                <span className="text-[11px] text-zinc-400">
                  يستبدل صورة الشعار داخل المشغل فقط، مع بقاء الموقع والحجم والتأثير والتصميم والعبارات كما هي.
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <label className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#ff1f4b] hover:bg-[#ff3b61] text-white text-xs font-bold cursor-pointer transition-colors whitespace-nowrap">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploadingPlayerLogo ? 'جارٍ الرفع...' : 'رفع شعار جديد'}</span>
                  <input
                    type="file"
                    accept="image/png,image/webp,image/jpeg,image/gif"
                    className="hidden"
                    disabled={uploadingPlayerLogo}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) void handlePlayerLogoUpload(file);
                      e.target.value = '';
                    }}
                  />
                </label>
                <button
                  type="button"
                  onClick={() => void handleResetPlayerLogo()}
                  className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.1] text-xs font-bold text-zinc-300 cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>استعادة الافتراضي</span>
                </button>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <div className="w-16 h-10 rounded-lg bg-black/70 border border-white/10 flex items-center justify-center p-1 shrink-0 overflow-hidden">
                <img
                  src={settings.playerLogoUrl || DEFAULT_PLAYER_LOGO_URL}
                  alt="شعار المشغل الحالي"
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).src = MIMI_LOGO_FALLBACK;
                  }}
                  className="max-h-full max-w-full object-contain"
                />
              </div>
              <input
                type="text"
                dir="ltr"
                value={settings.playerLogoUrl || ''}
                onChange={(e) => updateField('playerLogoUrl', e.target.value)}
                placeholder="أو الصق رابط صورة الشعار (PNG شفاف يفضّل)"
                className={`${inputCls} font-mono text-xs flex-1`}
              />
            </div>
          </div>
          <label className="space-y-1.5 block">
            <span className="text-xs font-medium text-zinc-400">رابط تحميل التطبيق</span>
            <input
              type="text"
              dir="ltr"
              value={settings.appDownloadUrl || ''}
              onChange={(e) => updateField('appDownloadUrl', e.target.value)}
              className={`${inputCls} font-mono text-xs`}
            />
          </label>
          <label className="space-y-1.5 block">
            <span className="text-xs font-medium text-zinc-400">نص حقوق التذييل</span>
            <input
              type="text"
              value={sc.footerText || ''}
              onChange={(e) => updateControl('footerText', e.target.value)}
              className={inputCls}
            />
          </label>
        </div>
      </section>

      {/* Intro Templates & Video Studio */}
      <section className="rounded-xl bg-[#111118] border border-white/[0.07] p-5 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/[0.06] pb-3">
          <div>
            <h2 className="text-sm font-bold text-white">استوديو الانترو السينمائي الكامل (قوالب + فيديو + كلمات + مؤثرات)</h2>
            <p className="text-[11px] text-zinc-400 mt-0.5">
              تحكم شامل بكل تفاصيل الانترو: المشهد، الشعار ({INTRO_LOGO_EFFECTS.length} مؤثر حقيقي)، العنوان والكلمات ({INTRO_TEXT_EFFECTS.length} مؤثر احترافي)، الشريط، الفاصل، المدة، وزر التخطي.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setIntroPreviewKey((k) => k + 1);
                setShowIntroPreview(true);
              }}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.12] text-xs font-bold text-white cursor-pointer whitespace-nowrap"
            >
              <Eye className="w-3.5 h-3.5 text-[#ff4d6d]" />
              <span>معاينة كاملة</span>
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void onSave()}
              className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-[#ff1f4b] hover:bg-[#ff3b61] disabled:opacity-50 text-white text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{saving ? 'جارٍ الحفظ...' : 'حفظ الانترو'}</span>
            </button>
          </div>
        </div>

        {/* Inline Live Stage Preview */}
        <div className="relative w-full aspect-[16/7] max-h-[280px] rounded-2xl overflow-hidden bg-[#040203] border border-white/[0.12] shadow-2xl">
          <CinematicIntro
            key={`inline-${introPreviewKey}-${settings.introMode || 'poster'}-${settings.introTemplate || 'obsidian-iris'}-${settings.introEffect || 'cinema-zoom'}-${settings.introLogoEffect || 'clean-cinema-scale'}-${settings.introTitleEffect || 'gold-shimmer'}-${settings.introTextEffect || 'word-cascade'}-${settings.introGlowColor || '#ff1f4b'}-${settings.introShowLogo !== false}-${settings.introShowTitle}-${settings.introShowRibbon}-${settings.introShowDivider}-${settings.introShowFilmstrip}-${settings.introTextSize || 'md'}`}
            settings={settings}
            posters={previewPosters}
            previewMode
            onComplete={() => {}}
          />
          <button
            type="button"
            onClick={() => setIntroPreviewKey((k) => k + 1)}
            className="absolute top-2.5 right-2.5 z-30 inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-black/75 hover:bg-black border border-white/20 text-[11px] font-bold text-white backdrop-blur-md cursor-pointer"
          >
            <RotateCcw className="w-3 h-3 text-[#ff4d6d]" />
            <span>إعادة تشغيل المؤثر</span>
          </button>
          <span className="absolute top-2.5 left-2.5 z-30 px-2.5 py-1 rounded-full bg-black/70 border border-white/15 text-[10.5px] font-bold text-zinc-200 backdrop-blur-md">
            معاينة مباشرة
          </span>
        </div>

        {/* Mode Switcher */}
        <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-[#0c0508] border border-white/[0.08]">
          <button
            type="button"
            onClick={() => updateField('introMode', 'poster')}
            className={`h-10 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
              (settings.introMode || 'poster') === 'poster'
                ? 'bg-[#ff1f4b] text-white shadow-[0_6px_18px_-6px_rgba(255,31,75,0.7)]'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            قالب سينمائي متحرك ({INTRO_TEMPLATES.length} قوالب)
          </button>
          <button
            type="button"
            onClick={() => updateField('introMode', 'video')}
            className={`h-10 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
              settings.introMode === 'video'
                ? 'bg-[#ff1f4b] text-white shadow-[0_6px_18px_-6px_rgba(255,31,75,0.7)]'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            فيديو تلقائي بدل القالب (MP4 / WebM / MOV)
          </button>
        </div>

        {/* 5 Curated Intro Templates Picker */}
        <div className="space-y-2">
          <span className="text-xs font-bold text-zinc-300 block">
            اختر قالب الانترو ({INTRO_TEMPLATES.length} قوالب احترافية)
          </span>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
            {INTRO_TEMPLATES.map((tpl) => {
              const active = (settings.introTemplate || 'obsidian-iris') === tpl.id;
              const glow = settings.introGlowColor || '#ff1f4b';
              return (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() =>
                    onChange({
                      ...settings,
                      introMode: 'poster',
                      introTemplate: tpl.id,
                    })
                  }
                  className={`group rounded-xl p-2.5 text-right border transition-all cursor-pointer ${
                    active && (settings.introMode || 'poster') === 'poster'
                      ? 'bg-[#ff1f4b]/14 border-[#ff1f4b] ring-1 ring-[#ff1f4b]/40'
                      : 'bg-[#0c0508] border-white/[0.08] hover:border-white/[0.22]'
                  }`}
                >
                  <div className="relative w-full h-14 mb-2 rounded-lg overflow-hidden bg-[#040203] border border-white/[0.06] flex items-center justify-center">
                    {tpl.id === 'obsidian-iris' && (
                      <span
                        className="w-8 h-8 rounded-full border-2"
                        style={{borderColor: glow, boxShadow: `0 0 18px ${glow}80`}}
                      />
                    )}
                    {tpl.id === 'anamorphic-sweep' && (
                      <span
                        className="w-full h-[2px]"
                        style={{
                          background: `linear-gradient(90deg, transparent, ${glow}, #fff, ${glow}, transparent)`,
                          boxShadow: `0 0 14px ${glow}`,
                        }}
                      />
                    )}
                    {tpl.id === 'spotlight-reveal' && (
                      <span
                        className="absolute inset-0"
                        style={{
                          background: `conic-gradient(from 180deg at 50% 0%, transparent 130deg, ${glow}55 180deg, transparent 230deg)`,
                        }}
                      />
                    )}
                    {tpl.id === 'horizon-minimal' && (
                      <span
                        className="w-4/5 h-[2px] mt-5"
                        style={{background: glow, boxShadow: `0 0 10px ${glow}`}}
                      />
                    )}
                    {tpl.id === 'prism-pulse' && (
                      <span
                        className="w-7 h-7 rounded-lg border rotate-45"
                        style={{borderColor: glow, boxShadow: `0 0 14px ${glow}70`}}
                      />
                    )}
                    <Play className="absolute w-3.5 h-3.5 text-white/85" />
                  </div>
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11.5px] font-bold text-white truncate">{tpl.name}</span>
                    {active && <Check className="w-3.5 h-3.5 text-[#ff4d6d] shrink-0" />}
                  </div>
                  <span className="block text-[10px] text-zinc-400 truncate mt-0.5">
                    {tpl.subtitle}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Scene, Logo & Backdrop Controls */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 rounded-xl bg-[#0c0508] border border-white/[0.06] p-4">
          <div className="lg:col-span-4 border-b border-white/[0.06] pb-2">
            <h3 className="text-xs font-bold text-white">إعدادات المشهد والخلفية وحركة الشعار</h3>
          </div>

          <label className="space-y-1.5 block md:col-span-2">
            <span className="text-xs font-medium text-zinc-400">مؤثر دخول المشهد والخلفية</span>
            <select
              value={settings.introEffect || 'cinema-zoom'}
              onChange={(e) =>
                updateField('introEffect', e.target.value as SiteSettings['introEffect'])
              }
              className={inputCls}
            >
              {INTRO_SCENE_EFFECTS.map((ef) => (
                <option key={ef.id} value={ef.id}>
                  {ef.label}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1.5 block md:col-span-2">
            <span className="text-xs font-medium text-zinc-400">
              مؤثر عرض الشعار ({INTRO_LOGO_EFFECTS.length} مؤثر حقيقي)
            </span>
            <select
              value={settings.introLogoEffect || 'clean-cinema-scale'}
              onChange={(e) => updateField('introLogoEffect', e.target.value)}
              className={inputCls}
            >
              {INTRO_LOGO_EFFECTS.map((fx) => (
                <option key={fx.id} value={fx.id}>
                  {fx.name}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1.5 block md:col-span-2">
            <span className="text-xs font-medium text-zinc-400">رابط صورة خلفية الانترو (اختياري)</span>
            <input
              type="text"
              dir="ltr"
              value={settings.introBackdropUrl || ''}
              onChange={(e) => updateField('introBackdropUrl', e.target.value)}
              placeholder="/assets/splash-backdrop-4k.jpg (اتركه فارغاً لخلفية سوداء نقية)"
              className={`${inputCls} font-mono text-xs`}
            />
          </label>

          <label className="space-y-1.5 block">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-zinc-400">تعتيم الخلفية</span>
              <span className="font-mono-nums text-[#ff4d6d]">
                {Math.round(Number(settings.introBgOverlayOpacity ?? 0.72) * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0.2}
              max={0.95}
              step={0.05}
              value={Number(settings.introBgOverlayOpacity ?? 0.72)}
              onChange={(e) => updateField('introBgOverlayOpacity', Number(e.target.value))}
              className="w-full accent-[#ff1f4b] h-10 cursor-pointer"
            />
          </label>

          <label className="space-y-1.5 block">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-zinc-400">شفافية الشعار</span>
              <span className="font-mono-nums text-[#ff4d6d]">
                {Math.round(Number(settings.introLogoOpacity ?? 1) * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0.25}
              max={1}
              step={0.05}
              value={Number(settings.introLogoOpacity ?? 1)}
              onChange={(e) => updateField('introLogoOpacity', Number(e.target.value))}
              className="w-full accent-[#ff1f4b] h-10 cursor-pointer"
            />
          </label>

          <label className="space-y-1.5 block">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-zinc-400">حجم الشعار</span>
              <span className="font-mono-nums text-[#ff4d6d]">
                {(settings.introLogoScale || 1).toFixed(2)}x
              </span>
            </div>
            <input
              type="range"
              min={0.65}
              max={1.45}
              step={0.05}
              value={settings.introLogoScale || 1}
              onChange={(e) => updateField('introLogoScale', Number(e.target.value))}
              className="w-full accent-[#ff1f4b] h-10 cursor-pointer"
            />
          </label>

          <label className="space-y-1.5 block">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-zinc-400">سطوع الفيديو</span>
              <span className="font-mono-nums text-[#ff4d6d]">
                {Math.round(Number(settings.introVideoOpacity ?? 0.85) * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0.15}
              max={1}
              step={0.05}
              value={Number(settings.introVideoOpacity ?? 0.85)}
              onChange={(e) => updateField('introVideoOpacity', Number(e.target.value))}
              className="w-full accent-[#ff1f4b] h-10 cursor-pointer"
            />
          </label>

          <label className="space-y-1.5 block">
            <span className="text-xs font-medium text-zinc-400">مدة الانترو (مللي ثانية)</span>
            <input
              type="number"
              min={1600}
              max={12000}
              step={200}
              value={settings.introDurationMs}
              onChange={(e) => updateField('introDurationMs', Number(e.target.value) || 3200)}
              className={`${inputCls} tabular-nums`}
            />
          </label>

          <label className="space-y-1.5 block">
            <span className="text-xs font-medium text-zinc-400">موقع شعار المشغل</span>
            <select
              value={settings.watermarkPosition}
              onChange={(e) =>
                updateField(
                  'watermarkPosition',
                  e.target.value as SiteSettings['watermarkPosition'],
                )
              }
              className={inputCls}
            >
              <option value="top-right">أعلى اليمين</option>
              <option value="top-left">أعلى اليسار</option>
              <option value="bottom-right">أسفل اليمين</option>
              <option value="bottom-left">أسفل اليسار</option>
            </select>
          </label>

          <div className="space-y-1.5 md:col-span-2">
            <span className="text-xs font-medium text-zinc-400 block">
              صورة / أيقونة شعار الانترو
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                dir="ltr"
                value={settings.introLogoUrl || ''}
                onChange={(e) => updateField('introLogoUrl', e.target.value)}
                placeholder="اتركه فارغاً لاستخدام شعار MEMI.VIP الشفاف"
                className={`${inputCls} font-mono text-xs flex-1 min-w-[180px]`}
              />
              <label className="inline-flex items-center gap-1.5 h-10 px-3 rounded-lg bg-[#ff1f4b] hover:bg-[#ff3b61] text-white text-xs font-bold cursor-pointer transition-colors whitespace-nowrap">
                <Upload className="w-3.5 h-3.5" />
                <span>{uploadingIntroLogo ? 'جارٍ الرفع...' : 'رفع شعار'}</span>
                <input
                  type="file"
                  accept="image/png,image/webp,image/jpeg,image/gif"
                  className="hidden"
                  disabled={uploadingIntroLogo}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void handleIntroLogoUpload(file);
                    e.target.value = '';
                  }}
                />
              </label>
              <button
                type="button"
                onClick={() => {
                  const pLogo = settings.playerLogoUrl || DEFAULT_PLAYER_LOGO_URL;
                  onChange({...settings, introLogoUrl: pLogo});
                  onNotify('ok', 'تم نسخ شعار المشغل للانترو — اضغط حفظ الانترو');
                }}
                className="inline-flex items-center gap-1.5 h-10 px-3 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.1] text-xs font-semibold text-zinc-200 cursor-pointer whitespace-nowrap"
              >
                <span>نسخ من المشغل</span>
              </button>
            </div>
          </div>

          <div className="space-y-1.5 md:col-span-2">
            <span className="text-xs font-medium text-zinc-400 block">لون الإضاءة والتوهج</span>
            <div className="flex flex-wrap items-center gap-2">
              {INTRO_GLOW_PRESETS.map((c) => {
                const selected =
                  (settings.introGlowColor || '#ff1f4b').toLowerCase() === c.hex.toLowerCase();
                return (
                  <button
                    key={c.hex}
                    type="button"
                    onClick={() => updateField('introGlowColor', c.hex)}
                    className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border text-[11px] font-bold cursor-pointer transition-colors ${
                      selected
                        ? 'border-white text-white bg-white/10'
                        : 'border-white/10 text-zinc-400 bg-[#080406] hover:border-white/25'
                    }`}
                  >
                    <span className="w-3 h-3 rounded-full" style={{backgroundColor: c.hex}} />
                    <span>{c.label}</span>
                  </button>
                );
              })}
              <input
                type="color"
                value={settings.introGlowColor || '#ff1f4b'}
                onChange={(e) => updateField('introGlowColor', e.target.value)}
                aria-label="اختيار لون مخصص"
                className="w-8 h-8 rounded-lg bg-transparent border border-white/15 cursor-pointer"
              />
            </div>
          </div>
        </div>

        {/* Custom Words & Real Professional Text Effects Studio */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 rounded-xl bg-[#0c0508] border border-white/[0.06] p-4">
          <div className="lg:col-span-4 flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] pb-2">
            <h3 className="text-xs font-bold text-white">الكلمات والنصوص داخل الانترو + مؤثرات نصية احترافية</h3>
            <span className="text-[11px] text-zinc-400">{INTRO_TEXT_EFFECTS.length} مؤثر نصي حقيقي متاح</span>
          </div>

          <label className="space-y-1.5 block md:col-span-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-zinc-400">العنوان الرئيسي داخل الانترو (اختياري)</span>
              <label className="inline-flex items-center gap-1.5 text-[11px] text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(settings.introShowTitle)}
                  onChange={(e) => updateField('introShowTitle', e.target.checked)}
                  className="accent-[#ff1f4b] w-3.5 h-3.5"
                />
                <span>إظهار العنوان</span>
              </label>
            </div>
            <input
              type="text"
              value={settings.introTitleText || ''}
              onChange={(e) => {
                const val = e.target.value;
                onChange({
                  ...settings,
                  introTitleText: val,
                  introShowTitle: val.trim() ? true : settings.introShowTitle,
                });
              }}
              placeholder="مثال: أهلاً بك في عالم ميمي السينمائي"
              className={inputCls}
            />
          </label>

          <label className="space-y-1.5 block md:col-span-2">
            <span className="text-xs font-medium text-zinc-400">مؤثر العنوان الرئيسي</span>
            <select
              value={settings.introTitleEffect || 'gold-shimmer'}
              onChange={(e) => updateField('introTitleEffect', e.target.value)}
              className={inputCls}
            >
              {INTRO_TEXT_EFFECTS.map((ef) => (
                <option key={`t-${ef.id}`} value={ef.id}>
                  {ef.name}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1.5 block md:col-span-2">
            <span className="text-xs font-medium text-zinc-400">كلمات / عبارة ترحيبية إضافية داخل الانترو</span>
            <input
              type="text"
              value={settings.introSubtitle}
              onChange={(e) => updateField('introSubtitle', e.target.value)}
              placeholder="مثال: أحدث المسلسلات والأفلام بجودة 4K بدون إعلانات"
              className={inputCls}
            />
          </label>

          <label className="space-y-1.5 block md:col-span-2">
            <span className="text-xs font-medium text-zinc-400">مؤثر الكلمات / العبارة</span>
            <select
              value={settings.introTextEffect || 'word-cascade'}
              onChange={(e) => updateField('introTextEffect', e.target.value)}
              className={inputCls}
            >
              {INTRO_TEXT_EFFECTS.map((ef) => (
                <option key={`s-${ef.id}`} value={ef.id}>
                  {ef.name}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1.5 block md:col-span-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-zinc-400">كلمة / شريط علوي صغير فوق الشعار</span>
              <label className="inline-flex items-center gap-1.5 text-[11px] text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(settings.introShowRibbon)}
                  onChange={(e) => updateField('introShowRibbon', e.target.checked)}
                  className="accent-[#ff1f4b] w-3.5 h-3.5"
                />
                <span>إظهار الشريط</span>
              </label>
            </div>
            <input
              type="text"
              value={settings.introRibbonText || ''}
              onChange={(e) => {
                const val = e.target.value;
                onChange({
                  ...settings,
                  introRibbonText: val,
                  introShowRibbon: val.trim() ? true : settings.introShowRibbon,
                });
              }}
              placeholder="مثال: MEMI VIP · 4K CINEMA"
              className={inputCls}
            />
          </label>

          <label className="space-y-1.5 block">
            <span className="text-xs font-medium text-zinc-400">حجم النصوص</span>
            <select
              value={settings.introTextSize || 'md'}
              onChange={(e) => updateField('introTextSize', e.target.value as 'sm' | 'md' | 'lg')}
              className={inputCls}
            >
              <option value="sm">ناعم (صغير)</option>
              <option value="md">سينمائي (متوسط)</option>
              <option value="lg">بارز (كبير)</option>
            </select>
          </label>

          <div className="flex flex-col justify-end gap-2 pb-1">
            <label className="inline-flex items-center gap-2 text-xs text-zinc-200 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(settings.introShowDivider)}
                onChange={(e) => updateField('introShowDivider', e.target.checked)}
                className="accent-[#ff1f4b] w-4 h-4"
              />
              <span>خط فاصل ضوئي متحرك</span>
            </label>
            <label className="inline-flex items-center gap-2 text-xs text-zinc-200 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(settings.introShowFilmstrip)}
                onChange={(e) => updateField('introShowFilmstrip', e.target.checked)}
                className="accent-[#ff1f4b] w-4 h-4"
              />
              <span>إطار شريط سينمائي 35mm</span>
            </label>
          </div>
        </div>

        {/* Full Video Upload & URL Controls */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <label className="space-y-1.5 block md:col-span-3">
            <span className="text-xs font-medium text-zinc-400">رابط فيديو الانترو (MP4 / WebM / MOV)</span>
            <input
              type="text"
              dir="ltr"
              value={settings.introVideoUrl || ''}
              onChange={(e) => updateField('introVideoUrl', e.target.value)}
              placeholder="/assets/mimi-intro-drama.mp4"
              className={`${inputCls} font-mono text-xs`}
            />
          </label>
          <label className="space-y-1.5 block">
            <span className="text-xs font-medium text-zinc-400">طريقة عرض الفيديو</span>
            <select
              value={settings.introVideoFit || 'cover'}
              onChange={(e) => updateField('introVideoFit', e.target.value as 'cover' | 'contain')}
              className={inputCls}
            >
              <option value="cover">ملء الشاشة (Cover)</option>
              <option value="contain">كامل الإطار (Contain)</option>
            </select>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <label className="inline-flex items-center gap-2 h-10 px-4 rounded-lg bg-[#ff1f4b] hover:bg-[#ff3b61] text-xs font-bold text-white cursor-pointer transition-colors shadow-[0_8px_22px_-8px_rgba(255,31,75,0.75)]">
            <Upload className="w-3.5 h-3.5" />
            <span>{uploadingVideo ? 'جارٍ الرفع والتفعيل...' : 'رفع فيديو انترو (MP4/WebM/MOV)'}</span>
            <input
              type="file"
              accept="video/mp4,video/webm,video/quicktime"
              className="hidden"
              disabled={uploadingVideo}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleVideoUpload(file);
                e.target.value = '';
              }}
            />
          </label>

          <button
            type="button"
            onClick={() => void handleRemoveVideo()}
            className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-lg bg-white/[0.04] hover:bg-rose-500/15 border border-white/[0.08] text-xs text-zinc-300 hover:text-rose-300 transition-colors cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>العودة للقالب السينمائي</span>
          </button>

          <label className="space-y-1 flex items-center gap-2 text-xs text-zinc-300 cursor-pointer mr-auto">
            <input
              type="checkbox"
              checked={settings.introEnabled}
              onChange={(e) => updateField('introEnabled', e.target.checked)}
              className="accent-[#ff1f4b] w-4 h-4"
            />
            <span>تفعيل الانترو</span>
          </label>
          <label className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.introShowLogo !== false}
              onChange={(e) => updateField('introShowLogo', e.target.checked)}
              className="accent-[#ff1f4b] w-4 h-4"
            />
            <span>إظهار الشعار</span>
          </label>
          <label className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(settings.introVideoOverlayLogo)}
              onChange={(e) => updateField('introVideoOverlayLogo', e.target.checked)}
              className="accent-[#ff1f4b] w-4 h-4"
            />
            <span>الشعار فوق الفيديو</span>
          </label>
          <label className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.introVideoMuted !== false}
              onChange={(e) => updateField('introVideoMuted', e.target.checked)}
              className="accent-[#ff1f4b] w-4 h-4"
            />
            <span>كتم الصوت</span>
          </label>
          <label className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(settings.introOncePerSession)}
              onChange={(e) => updateField('introOncePerSession', e.target.checked)}
              className="accent-[#ff1f4b] w-4 h-4"
            />
            <span>مرة واحدة بالجلسة</span>
          </label>
          <label className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(settings.introShowSkipButton)}
              onChange={(e) => updateField('introShowSkipButton', e.target.checked)}
              className="accent-[#ff1f4b] w-4 h-4"
            />
            <span>زر تخطي</span>
          </label>
          <label className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.showPlayerWatermark}
              onChange={(e) => updateField('showPlayerWatermark', e.target.checked)}
              className="accent-[#ff1f4b] w-4 h-4"
            />
            <span>شعار المشغل</span>
          </label>
          <label className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.autoPlayNextEpisode}
              onChange={(e) => updateField('autoPlayNextEpisode', e.target.checked)}
              className="accent-[#ff1f4b] w-4 h-4"
            />
            <span>تشغيل التالي تلقائياً</span>
          </label>
        </div>
      </section>

      {/* Live Intro Preview Modal */}
      {showIntroPreview && (
        <div
          className="fixed inset-0 z-[140] bg-black/85 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => setShowIntroPreview(false)}
        >
          <div
            className="relative w-full max-w-4xl aspect-video rounded-2xl overflow-hidden border border-white/15 bg-[#040203] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <CinematicIntro
              key={`modal-${introPreviewKey}`}
              settings={settings}
              posters={previewPosters}
              previewMode
              onComplete={() => setShowIntroPreview(false)}
            />
            <button
              type="button"
              onClick={() => setIntroPreviewKey((k) => k + 1)}
              className="absolute top-3 right-3 z-30 inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full bg-black/75 hover:bg-black border border-white/20 text-xs font-bold text-white cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5 text-[#ff4d6d]" />
              <span>إعادة التشغيل</span>
            </button>
            <button
              type="button"
              onClick={() => setShowIntroPreview(false)}
              aria-label="إغلاق المعاينة"
              className="absolute top-3 left-3 z-30 w-9 h-9 rounded-full bg-black/70 hover:bg-black border border-white/20 text-white flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* 12-Style Player Logo Cover Studio (Shooflive + shoof.vip) */}
      <section className="rounded-2xl bg-[#10060b] border border-[#ff1f4b]/20 p-5 space-y-5 shadow-[0_14px_40px_-24px_rgba(0,0,0,0.9)]">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/[0.07] pb-3.5">
          <div className="flex items-start gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-[#ff1f4b]/15 border border-[#ff1f4b]/30 flex items-center justify-center text-[#ff6b86] shrink-0">
              <SlidersHorizontal className="w-4 h-4" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-white">
                استوديو شعار MEMI.VIP داخل المشغل والانترو
              </h2>
              <p className="text-xs text-zinc-400 mt-0.5">
                شعار MEMI.VIP الشفاف بدون إطار مع تحكم كامل في الموضع والشفافية والحجم.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={() => void onSave()}
            className="inline-flex items-center justify-center gap-1.5 h-9 px-4 rounded-xl bg-[#FF2442] hover:bg-[#ff4a65] disabled:opacity-50 text-white text-xs font-extrabold transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'جارٍ الحفظ...' : 'تطبيق التصميم'}</span>
          </button>
        </div>

        {/* Interactive Free-Control Live Video Canvas — Drag logo anywhere + live sliders */}
        <div
          role="region"
          aria-label="منطقة تحريك شعار المشغل بحرية"
          onPointerMove={(e) => {
            if (!draggingLogo) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const nx = Math.max(2, Math.min(98, ((e.clientX - rect.left) / rect.width) * 100));
            const ny = Math.max(4, Math.min(96, ((e.clientY - rect.top) / rect.height) * 100));
            onChange({
              ...settings,
              playerLogoFreeMode: true,
              playerLogoX: Number(nx.toFixed(1)),
              playerLogoY: Number(ny.toFixed(1)),
            });
          }}
          onPointerUp={() => setDraggingLogo(false)}
          onPointerLeave={() => setDraggingLogo(false)}
          className="relative w-full aspect-video max-h-[290px] rounded-2xl overflow-hidden border border-white/[0.12] bg-[radial-gradient(ellipse_at_30%_30%,#1e2433_0%,#090b10_58%,#040507_100%)] select-none touch-none"
        >
          <div className="absolute inset-0 bg-[linear-gradient(125deg,rgba(255,255,255,0.03)_0%,transparent_50%,rgba(255,255,255,0.02)_100%)] pointer-events-none" />
          {/* Subtle rule-of-thirds guides while dragging */}
          {draggingLogo && (
            <div className="pointer-events-none absolute inset-0 border border-[#FF2442]/30">
              <span className="absolute inset-y-0 left-1/3 w-px bg-white/10" />
              <span className="absolute inset-y-0 left-2/3 w-px bg-white/10" />
              <span className="absolute inset-x-0 top-1/3 h-px bg-white/10" />
              <span className="absolute inset-x-0 top-2/3 h-px bg-white/10" />
            </div>
          )}
          {/* Mock Vidstack bottom control bar for accurate safe-area alignment */}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-black/80 to-transparent flex items-center justify-between px-4 text-[10px] text-zinc-400">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
              اسحب الشعار بالماوس أو اللمس لوضعه في أي مكان بحرية
            </span>
            <span className="font-mono-nums text-zinc-300" dir="ltr">
              X:{activeLogoX.toFixed(0)}% · Y:{activeLogoY.toFixed(0)}% · {activeLogoScalePct.toFixed(1)}%
            </span>
          </div>

          {(() => {
            const previewSrc = settings.playerLogoUrl || DEFAULT_PLAYER_LOGO_URL;
            const previewTrim = getPlayerLogoTrimStyle(previewSrc);
            const fallbackSizePct =
              activePlayerSize === 'sm'
                ? 7.5
                : activePlayerSize === 'lg'
                  ? 12
                  : activePlayerSize === 'xl'
                    ? 15
                    : 9.5;
            const frameCls =
              activePlayerFrame === 'circle'
                ? 'rounded-full bg-black/45 border border-white/15 p-1.5'
                : activePlayerFrame === 'glass'
                  ? 'rounded-xl bg-black/45 backdrop-blur-md border border-white/15 p-1.5'
                  : activePlayerFrame === 'crimson'
                    ? 'rounded-xl bg-black/50 border border-[#ff4d6d]/45 p-1.5'
                    : activePlayerFrame === 'rounded'
                      ? 'rounded-lg bg-black/40 border border-white/15 p-1'
                      : '';
            const cornerPos =
              settings.watermarkPosition === 'top-left'
                ? {left: '7%', top: '10%'}
                : settings.watermarkPosition === 'bottom-right'
                  ? {left: '93%', top: '82%'}
                  : settings.watermarkPosition === 'bottom-left'
                    ? {left: '7%', top: '82%'}
                    : {left: '93%', top: '10%'};

            return (
              <div
                dir="rtl"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
                  setDraggingLogo(true);
                }}
                onPointerUp={() => setDraggingLogo(false)}
                className={`absolute flex items-center justify-center cursor-grab active:cursor-grabbing ${frameCls} ${
                  draggingLogo ? 'ring-2 ring-[#FF2442] ring-offset-1 ring-offset-transparent rounded-md' : 'hover:ring-1 hover:ring-white/40 hover:rounded-md'
                }`}
                style={{
                  left: activeFreeMode ? `${activeLogoX}%` : cornerPos.left,
                  top: activeFreeMode ? `${activeLogoY}%` : cornerPos.top,
                  width: `${activeFreeMode ? activeLogoScalePct : fallbackSizePct}%`,
                  transform: `translate(-50%, -50%) rotate(${activeLogoRotation}deg)`,
                  opacity: settings.showPlayerWatermark ? activePlayerOpacity : 0.2,
                  aspectRatio: previewTrim ? previewTrim.aspectRatio : '788 / 418',
                }}
              >
                <div className="relative w-full h-full overflow-hidden rounded-[inherit] pointer-events-none">
                  <img
                    src={previewSrc}
                    alt="معاينة شعار المشغل"
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).src = MIMI_LOGO_FALLBACK;
                    }}
                    style={previewTrim ? previewTrim.cropStyle : {filter: 'none'}}
                    className={
                      previewTrim
                        ? 'block select-none'
                        : 'w-full h-full object-contain select-none'
                    }
                  />
                </div>
              </div>
            );
          })()}
        </div>

        {/* Mode Toggle + Quick Corner Presets + Reset */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-2 px-3 h-9 rounded-xl bg-white/[0.05] border border-white/[0.1] text-xs font-bold text-white cursor-pointer">
              <input
                type="checkbox"
                checked={activeFreeMode}
                onChange={(e) => updateField('playerLogoFreeMode', e.target.checked)}
                className="accent-[#FF2442] w-4 h-4"
              />
              <span>وضع التحكم الحر (X / Y)</span>
            </label>
            <label className="inline-flex items-center gap-2 px-3 h-9 rounded-xl bg-white/[0.05] border border-white/[0.1] text-xs font-bold text-zinc-200 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.showPlayerWatermark}
                onChange={(e) => updateField('showPlayerWatermark', e.target.checked)}
                className="accent-[#FF2442] w-4 h-4"
              />
              <span>إظهار الشعار</span>
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {([
              {id: 'top-right', label: 'أعلى اليمين', x: 93, y: 9},
              {id: 'top-left', label: 'أعلى اليسار', x: 7, y: 9},
              {id: 'bottom-right', label: 'أسفل اليمين', x: 93, y: 80},
              {id: 'bottom-left', label: 'أسفل اليسار', x: 7, y: 80},
            ] as const).map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() =>
                  onChange({
                    ...settings,
                    watermarkPosition: preset.id,
                    playerLogoFreeMode: true,
                    playerLogoX: preset.x,
                    playerLogoY: preset.y,
                  })
                }
                className="h-8 px-2.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.12] border border-white/[0.08] text-[11px] font-semibold text-zinc-200 cursor-pointer transition-colors"
              >
                {preset.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() =>
                onChange({
                  ...settings,
                  watermarkPosition: 'top-right',
                  playerLogoFreeMode: false,
                  playerLogoX: 93,
                  playerLogoY: 9,
                  playerLogoScalePct: 7.5,
                  playerLogoRotation: 0,
                  playerLogoSize: 'sm',
                  playerLogoOpacity: 0.9,
                  playerLogoFrame: 'none',
                })
              }
              className="h-8 px-2.5 rounded-lg bg-[#FF2442]/15 hover:bg-[#FF2442]/25 border border-[#FF2442]/35 text-[11px] font-bold text-[#ff8fa3] cursor-pointer"
            >
              ضبط افتراضي أنيق
            </button>
          </div>
        </div>

        {/* Full Precision Free Control Sliders */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 rounded-xl bg-[#070306] border border-white/[0.08] p-4">
          <label className="space-y-1.5 block">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-zinc-400">الموضع الأفقي (X)</span>
              <span className="font-mono-nums text-[#FF2442]">{activeLogoX.toFixed(0)}%</span>
            </div>
            <input
              type="range"
              min={2}
              max={98}
              step={0.5}
              value={activeLogoX}
              onChange={(e) =>
                onChange({
                  ...settings,
                  playerLogoFreeMode: true,
                  playerLogoX: Number(e.target.value),
                })
              }
              className="w-full accent-[#FF2442] h-9 cursor-pointer"
            />
          </label>

          <label className="space-y-1.5 block">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-zinc-400">الموضع العمودي (Y)</span>
              <span className="font-mono-nums text-[#FF2442]">{activeLogoY.toFixed(0)}%</span>
            </div>
            <input
              type="range"
              min={4}
              max={94}
              step={0.5}
              value={activeLogoY}
              onChange={(e) =>
                onChange({
                  ...settings,
                  playerLogoFreeMode: true,
                  playerLogoY: Number(e.target.value),
                })
              }
              className="w-full accent-[#FF2442] h-9 cursor-pointer"
            />
          </label>

          <label className="space-y-1.5 block">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-zinc-400">الحجم الحر (%)</span>
              <span className="font-mono-nums text-[#F5B700]">{activeLogoScalePct.toFixed(1)}%</span>
            </div>
            <input
              type="range"
              min={3}
              max={24}
              step={0.5}
              value={activeLogoScalePct}
              onChange={(e) =>
                onChange({
                  ...settings,
                  playerLogoFreeMode: true,
                  playerLogoScalePct: Number(e.target.value),
                })
              }
              className="w-full accent-[#F5B700] h-9 cursor-pointer"
            />
          </label>

          <label className="space-y-1.5 block">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-zinc-400">زاوية الدوران (°)</span>
              <span className="font-mono-nums text-zinc-200">{activeLogoRotation}°</span>
            </div>
            <input
              type="range"
              min={-30}
              max={30}
              step={1}
              value={activeLogoRotation}
              onChange={(e) => updateField('playerLogoRotation', Number(e.target.value))}
              className="w-full accent-[#FF2442] h-9 cursor-pointer"
            />
          </label>
        </div>

        {/* Clean Player Logo Parameters (Size Preset, Frame, Opacity) */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 rounded-xl bg-[#070306] border border-white/[0.08] p-4">
          <label className="space-y-1.5 block">
            <span className="text-xs font-medium text-zinc-400">حجم سريع (للوضع الثابت)</span>
            <select
              value={activePlayerSize}
              onChange={(e) => updateField('playerLogoSize', e.target.value as PlayerLogoSize)}
              className={inputCls}
            >
              <option value="sm">صغير أنيق (موصى به)</option>
              <option value="md">متوسط (متوازن)</option>
              <option value="lg">كبير واضح</option>
              <option value="xl">بارز TV</option>
            </select>
          </label>

          <label className="space-y-1.5 block">
            <span className="text-xs font-medium text-zinc-400">إطار الشعار</span>
            <select
              value={activePlayerFrame}
              onChange={(e) => updateField('playerLogoFrame', e.target.value as PlayerLogoFrame)}
              className={inputCls}
            >
              <option value="none">بدون إطار (شفاف نقي)</option>
              <option value="rounded">حواف ناعمة</option>
              <option value="circle">دائري</option>
              <option value="glass">زجاجي شفاف</option>
              <option value="crimson">إطار قرمزي فاخر</option>
            </select>
          </label>

          <label className="space-y-1.5 block">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-zinc-400">شفافية الشعار</span>
              <span className="font-mono-nums text-[#ff4d6d]">{Math.round(activePlayerOpacity * 100)}%</span>
            </div>
            <input
              type="range"
              min={0.25}
              max={1}
              step={0.05}
              value={activePlayerOpacity}
              onChange={(e) => updateField('playerLogoOpacity', Number(e.target.value))}
              className="w-full accent-[#ff1f4b] h-10 cursor-pointer"
            />
          </label>
        </div>

        {/* 12 Professional Style Cards */}
        <div className="space-y-2">
          <span className="text-xs font-bold text-zinc-300 block">
            اختر شكل الغطاء والشعار ({LOGO_COVER_STYLES.length} تصميماً)
          </span>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
            {LOGO_COVER_STYLES.map((st) => {
              const selected = activeCoverStyleId === st.id;
              const cardSrc = settings.playerLogoUrl || DEFAULT_PLAYER_LOGO_URL;
              const cardTrim = getPlayerLogoTrimStyle(cardSrc);
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => updateField('playerLogoCoverStyle', st.id)}
                  className={`group relative rounded-xl p-2.5 text-right border transition-all cursor-pointer ${
                    selected
                      ? 'bg-[#ff1f4b]/12 border-[#ff1f4b] ring-1 ring-[#ff1f4b]/40'
                      : 'bg-[#080a0f] border-white/[0.08] hover:border-white/[0.22]'
                  }`}
                >
                  <div
                    className="w-full h-11 mb-2 flex items-center justify-center border overflow-hidden relative"
                    style={{
                      background: st.plateStyle.background,
                      borderColor: st.plateStyle.borderColor,
                      borderRadius: st.plateStyle.borderRadius,
                    }}
                  >
                    {cardTrim ? (
                      <div
                        className="relative h-7 overflow-hidden"
                        style={{aspectRatio: cardTrim.aspectRatio}}
                      >
                        <img
                          src={cardSrc}
                          alt={st.name}
                          referrerPolicy="no-referrer"
                          onError={(e) => {
                            (e.currentTarget as HTMLImageElement).src = MIMI_LOGO_FALLBACK;
                          }}
                          style={cardTrim.cropStyle}
                          className="wm-tv-emblem-hd block select-none"
                        />
                      </div>
                    ) : (
                      <img
                        src={cardSrc}
                        alt={st.name}
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          (e.currentTarget as HTMLImageElement).src = MIMI_LOGO_FALLBACK;
                        }}
                        className="h-7 w-auto object-contain select-none"
                      />
                    )}
                  </div>
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-bold text-white truncate">{st.name}</span>
                    {selected && (
                      <Check className="w-3.5 h-3.5 text-[#ff4d6d] shrink-0" />
                    )}
                  </div>
                  <span className="block text-[10px] text-zinc-400 truncate mt-0.5">
                    {st.subtitle}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Rotating Phrases & Secondary shoof.vip Controls */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-white/[0.06]">
          <div className="space-y-3">
            <label className="flex items-center justify-between gap-2 text-xs font-bold text-zinc-200 cursor-pointer">
              <span>إظهار العبارات المتبدلة طوال العرض (مع الشعار)</span>
              <input
                type="checkbox"
                checked={phrasesEnabled}
                onChange={(e) => updateField('playerCoverPhrasesEnabled', e.target.checked)}
                className="accent-[#ff1f4b] w-4 h-4"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs text-zinc-400">
                العبارات (عبارة في كل سطر — تظهر وتختفي بالتناوب مع الشعار)
              </span>
              <textarea
                rows={4}
                value={coverPhrases.join('\n')}
                onChange={(e) =>
                  updateField(
                    'playerCoverPhrases',
                    e.target.value
                      .split('\n')
                      .map((line) => line.trim())
                      .filter(Boolean)
                      .slice(0, 12),
                  )
                }
                placeholder={'مشاهدة ممتعة\nحصرياً على ميمي\nبدون إعلانات'}
                className="w-full p-3 rounded-xl bg-[#070306] border border-white/[0.1] focus:border-[#ff1f4b] focus:outline-none text-xs text-zinc-100 leading-relaxed resize-none"
              />
            </label>
          </div>

          <div className="space-y-4">
            <label className="block space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-zinc-200">سرعة تبديل الشعار والعبارات</span>
                <span className="font-mono-nums text-[#ff4d6d]">
                  {(coverCycleMs / 1000).toFixed(1)} ثانية
                </span>
              </div>
              <input
                type="range"
                min={1800}
                max={9000}
                step={200}
                value={coverCycleMs}
                onChange={(e) => updateField('playerCoverCycleMs', Number(e.target.value))}
                className="w-full accent-[#ff1f4b] cursor-pointer"
              />
            </label>

            <div className="rounded-xl bg-[#070306] border border-white/[0.08] p-3.5 space-y-3">
              <label className="flex items-center justify-between gap-2 text-xs font-bold text-zinc-200 cursor-pointer">
                <span>تغطية زاوية إضافية لـ shoof.vip (للمصادر المزدوجة)</span>
                <input
                  type="checkbox"
                  checked={Boolean(settings.playerCoverSecondaryEnabled)}
                  onChange={(e) => updateField('playerCoverSecondaryEnabled', e.target.checked)}
                  className="accent-[#ff1f4b] w-4 h-4"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-[11px] text-zinc-400">موقع التغطية الثانية</span>
                <select
                  value={settings.playerCoverSecondaryCorner || 'top-left'}
                  onChange={(e) =>
                    updateField('playerCoverSecondaryCorner', e.target.value as WatermarkPosition)
                  }
                  className={inputCls}
                >
                  <option value="top-left">أعلى اليسار</option>
                  <option value="top-right">أعلى اليمين</option>
                  <option value="bottom-left">أسفل اليسار</option>
                  <option value="bottom-right">أسفل اليمين</option>
                </select>
              </label>
            </div>
          </div>
        </div>
      </section>

      {/* Section Visibility Toggles */}
      <section className="rounded-xl bg-[#111118] border border-white/[0.07] p-5 space-y-4">
        <div className="border-b border-white/[0.06] pb-3">
          <h2 className="text-sm font-bold text-white">إظهار وإخفاء أقسام المنصة</h2>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
          {TOGGLE_ITEMS.map((item) => {
            const checked =
              item.key === 'maintenanceMode' ? Boolean(sc[item.key]) : Boolean(sc[item.key] ?? true);
            return (
              <label
                key={item.key}
                className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg bg-[#0c0508] border border-white/[0.06] hover:border-white/[0.14] text-xs font-medium text-zinc-200 cursor-pointer transition-colors"
              >
                <span className="truncate">{item.label}</span>
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(e) => updateControl(item.key, e.target.checked)}
                  className="accent-[#ff1f4b] w-4 h-4 shrink-0"
                />
              </label>
            );
          })}
        </div>
      </section>
    </div>
  );
}
