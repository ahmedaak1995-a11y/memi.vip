import {AnimatePresence, motion} from 'motion/react';
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  Globe,
  Share,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Zap,
} from 'lucide-react';
import {useCallback, useEffect, useState} from 'react';
import {usePWAInstall} from '../hooks/usePWAInstall.ts';
import {MIMI_SITE_LOGO_URL} from '../lib/branding.ts';

interface SafariInstallGateProps {
  siteName?: string;
  logoUrl?: string;
  tagline?: string;
  onEnterSite?: () => void;
}

const SESSION_KEY = 'mimi_safari_install_gate_dismissed';

function isSafariBrowser(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent.toLowerCase();
  return (
    /safari/.test(ua) &&
    !/chrome|chromium|crios|fxios|edg|opr|samsungbrowser|android/.test(ua)
  );
}

/**
 * Direct Safari Web-App Install Gate:
 * - Opens when visiting from Safari (iPhone / iPad / macOS) before installing as a standalone web app.
 * - Pressing "تنصيب وتثبيت التطبيق" NEVER opens a separate settings/instructions screen:
 *   • On browsers supporting native prompt (`beforeinstallprompt`), triggers direct install immediately.
 *   • On Safari (iPhone / iPad / macOS), immediately invokes the native system Share sheet
 *     (`navigator.share`) in place so the user taps "إضافة إلى الشاشة الرئيسية" directly.
 */
export function SafariInstallGate({
  siteName = 'ميمي',
  logoUrl,
  tagline = 'عالم المسلسلات والأفلام بجودة عالية وبدون إعلانات',
  onEnterSite,
}: SafariInstallGateProps) {
  const {isInstallable, isInstalled, isIOS, isIPadOS, isSafariDesktop, install} =
    usePWAInstall();
  const [open, setOpen] = useState(false);
  const [installHint, setInstallHint] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleEnterSite = useCallback(() => {
    try {
      window.sessionStorage.setItem(SESSION_KEY, '1');
    } catch {
      // Ignore storage errors
    }
    setInstallHint(null);
    setOpen(false);
    onEnterSite?.();
  }, [onEnterSite]);

  const handleDirectInstall = useCallback(async () => {
    if (busy) return;
    setInstallHint(null);

    // 1. Native automatic one-tap install when supported by browser (Android / Chrome / Edge)
    if (isInstallable) {
      setBusy(true);
      try {
        const accepted = await install();
        if (accepted) {
          handleEnterSite();
          return;
        }
      } finally {
        setBusy(false);
      }
    }

    // 2. Safari (iOS / iPadOS / macOS): call native Share sheet immediately inside the tap gesture
    // with zero intermediate guide or settings page. Apple Safari requires one final tap inside its
    // system menu to confirm adding the icon to the Home Screen / Dock.
    const shareUrl = window.location.origin;
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      setBusy(true);
      setInstallHint(
        isSafariDesktop
          ? 'اختر «إضافة إلى Dock» من نافذة سفاري لإكمال التثبيت على جهازك.'
          : 'اختر «إضافة إلى الشاشة الرئيسية» من نافذة سفاري لإكمال التثبيت فوراً.',
      );
      try {
        await navigator.share({
          title: siteName,
          text: tagline,
          url: shareUrl,
        });
        return;
      } catch (err) {
        const name = err instanceof Error ? err.name : '';
        if (name === 'AbortError') {
          setInstallHint(
            isSafariDesktop
              ? 'لإكمال الإضافة: اضغط مشاركة ← إضافة إلى Dock (أو ملف ← إضافة إلى Dock).'
              : 'لإكمال الإضافة: اضغط أيقونة المشاركة بالأسفل ← إضافة إلى الشاشة الرئيسية.',
          );
          return;
        }
      } finally {
        setBusy(false);
      }
    }

    // 3. Fallback inline hint on older Safari without navigator.share
    setInstallHint(
      isSafariDesktop
        ? 'من قائمة Safari بالأعلى اختر «ملف» ← «إضافة إلى Dock» لإضافة التطبيق.'
        : 'اضغط أيقونة المشاركة في Safari ثم «إضافة إلى الشاشة الرئيسية» لإضافة التطبيق.',
    );
  }, [busy, handleEnterSite, install, isInstallable, isSafariDesktop, siteName, tagline]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (window.location.pathname.startsWith('/memi')) return;

    const params = new URLSearchParams(window.location.search);
    const forcePreview = params.get('install') === '1' || params.get('safari-install') === '1';

    if (forcePreview) {
      setOpen(true);
    } else if (!isInstalled && isSafariBrowser()) {
      let dismissed = false;
      try {
        dismissed = window.sessionStorage.getItem(SESSION_KEY) === '1';
      } catch {
        dismissed = false;
      }
      if (!dismissed) {
        setOpen(true);
      }
    }

    const handleOpenEvent = () => {
      setInstallHint(null);
      setOpen(true);
      void handleDirectInstall();
    };
    window.addEventListener('mimi:open-install-page', handleOpenEvent);
    return () => window.removeEventListener('mimi:open-install-page', handleOpenEvent);
  }, [handleDirectInstall, isInstalled]);

  useEffect(() => {
    if (!open || typeof document === 'undefined') return;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleEnterSite();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = '';
      document.documentElement.style.overflow = '';
      window.removeEventListener('keydown', onKey);
    };
  }, [open, handleEnterSite]);

  const brandIcon = '/mimi-apple-touch-icon.png';
  const brandLogo =
    logoUrl && !logoUrl.includes('1798103729648_fdf37164') && !logoUrl.includes('mimi-tv-badge')
      ? logoUrl
      : MIMI_SITE_LOGO_URL;

  const deviceLabel = isIPadOS
    ? 'iPad Safari'
    : isIOS
      ? 'iPhone Safari'
      : isSafariDesktop
        ? 'macOS Safari'
        : 'Safari Web App';

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label={`تثبيت تطبيق ${siteName}`}
          dir="rtl"
          initial={{opacity: 0}}
          animate={{opacity: 1}}
          exit={{opacity: 0}}
          transition={{duration: 0.3}}
          className="fixed inset-0 z-[130] bg-[#060305] text-white overflow-y-auto overscroll-contain flex flex-col"
        >
          {/* Ambient Obsidian & Crimson Backdrop */}
          <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden">
            <div
              className="absolute -top-32 left-1/2 -translate-x-1/2 w-[min(110vw,780px)] h-[420px] rounded-full opacity-55"
              style={{
                background:
                  'radial-gradient(ellipse at center, rgba(255,31,75,0.34) 0%, rgba(190,18,60,0.12) 45%, transparent 74%)',
                filter: 'blur(56px)',
              }}
            />
            <div
              className="absolute -bottom-32 right-1/4 w-[min(90vw,540px)] h-[340px] rounded-full opacity-35"
              style={{
                background:
                  'radial-gradient(ellipse at center, rgba(225,29,72,0.28) 0%, transparent 70%)',
                filter: 'blur(64px)',
              }}
            />
          </div>

          <div className="relative z-10 flex-1 w-full max-w-lg mx-auto px-5 py-[max(2rem,env(safe-area-inset-top))] pb-[max(2.25rem,env(safe-area-inset-bottom))] flex flex-col justify-center">
            <motion.div
              key="welcome"
              initial={{opacity: 0, y: 18, scale: 0.98}}
              animate={{opacity: 1, y: 0, scale: 1}}
              exit={{opacity: 0, y: -14, scale: 0.98}}
              transition={{duration: 0.35, ease: [0.16, 1, 0.3, 1]}}
              className="rounded-3xl bg-[#10060b]/88 border border-white/[0.11] backdrop-blur-2xl p-6 sm:p-8 shadow-[0_28px_80px_-24px_rgba(0,0,0,0.95),0_0_60px_-26px_rgba(255,31,75,0.45)] space-y-6 text-center"
            >
              {/* App Icon + Brand */}
              <div className="flex flex-col items-center gap-3.5">
                <div className="relative">
                  <div
                    aria-hidden="true"
                    className="absolute -inset-3 rounded-[28px] bg-[#ff1f4b]/30 blur-xl"
                  />
                  <img
                    src={brandIcon}
                    alt={siteName}
                    className="relative w-20 h-20 sm:w-24 sm:h-24 rounded-[22px] object-cover border border-white/20 shadow-[0_14px_34px_rgba(0,0,0,0.85)]"
                  />
                </div>
                <img
                  src={brandLogo}
                  alt={siteName}
                  className="h-9 sm:h-11 w-auto object-contain"
                />
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#ff1f4b]/14 border border-[#ff1f4b]/35 text-[#ff8fa3] text-[11px] font-bold">
                  <Sparkles className="w-3 h-3" />
                  <span>تطبيق الويب الرسمي · {deviceLabel}</span>
                </span>
              </div>

              <div className="space-y-2">
                <h1 className="text-xl sm:text-2xl font-extrabold text-white leading-snug">
                  ثبّت تطبيق {siteName} مباشرة على شاشتك
                </h1>
                <p className="text-xs sm:text-sm text-zinc-300/90 leading-relaxed max-w-sm mx-auto">
                  {tagline}. اضغط تثبيت وسيفتح خيار الإضافة المباشرة إلى الشاشة الرئيسية فوراً.
                </p>
              </div>

              {/* 3 Crisp Feature Tiles */}
              <div className="grid grid-cols-3 gap-2.5 text-center">
                <div className="rounded-2xl bg-white/[0.04] border border-white/[0.07] p-3 space-y-1.5">
                  <Smartphone className="w-4 h-4 text-[#ff4d6d] mx-auto" />
                  <p className="text-[11px] font-bold text-white leading-tight">شاشة كاملة</p>
                  <p className="text-[10px] text-zinc-400">بدون شريط سفاري</p>
                </div>
                <div className="rounded-2xl bg-white/[0.04] border border-white/[0.07] p-3 space-y-1.5">
                  <Zap className="w-4 h-4 text-[#ff4d6d] mx-auto" />
                  <p className="text-[11px] font-bold text-white leading-tight">سرعة فائقة</p>
                  <p className="text-[10px] text-zinc-400">فتح فوري وسلس</p>
                </div>
                <div className="rounded-2xl bg-white/[0.04] border border-white/[0.07] p-3 space-y-1.5">
                  <ShieldCheck className="w-4 h-4 text-[#ff4d6d] mx-auto" />
                  <p className="text-[11px] font-bold text-white leading-tight">تحديث تلقائي</p>
                  <p className="text-[10px] text-zinc-400">بدون متجر خارجي</p>
                </div>
              </div>

              {/* Primary Direct Install & Enter Site Buttons */}
              <div className="space-y-2.5 pt-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleDirectInstall()}
                  className="w-full h-12 rounded-2xl bg-gradient-to-l from-[#ff3b61] via-[#ff1f4b] to-[#be123c] hover:brightness-110 active:scale-[0.98] disabled:opacity-70 text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 shadow-[0_12px_30px_-8px_rgba(255,31,75,0.7)] transition-all cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>تثبيت مباشر الآن</span>
                </button>

                {installHint && (
                  <motion.div
                    initial={{opacity: 0, y: 6}}
                    animate={{opacity: 1, y: 0}}
                    role="status"
                    className="flex items-start gap-2.5 text-right rounded-2xl bg-emerald-500/10 border border-emerald-500/25 px-3.5 py-2.5 text-xs text-emerald-100 leading-relaxed"
                  >
                    {isSafariDesktop ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    ) : (
                      <Share className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    )}
                    <span>{installHint}</span>
                  </motion.div>
                )}

                <button
                  type="button"
                  onClick={handleEnterSite}
                  className="w-full h-11 rounded-2xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.12] text-zinc-200 hover:text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Globe className="w-4 h-4 text-zinc-300" />
                  <span>الدخول إلى الموقع</span>
                  <ArrowLeft className="w-3.5 h-3.5 text-zinc-400" />
                </button>
              </div>
            </motion.div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
