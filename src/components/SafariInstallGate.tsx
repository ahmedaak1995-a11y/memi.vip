import {AnimatePresence, motion} from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Download,
  Globe,
  Monitor,
  PlusSquare,
  Share,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Tv,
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
  const isSafari =
    /safari/.test(ua) &&
    !/chrome|chromium|crios|fxios|edg|opr|samsungbrowser|android/.test(ua);
  return isSafari;
}

/**
 * Automatic Dedicated Safari Web-App Install Landing Page.
 * - Opens automatically when a visitor enters from Safari (iPhone / iPad / macOS)
 *   while not yet running as an installed standalone web app (also testable via ?install=1).
 * - Two clear obsidian-crimson actions:
 *   1. "تنصيب وتثبيت التطبيق" → switches directly to the dedicated visual install page
 *      tailored to the user's exact Safari device (iOS Share / iPadOS / macOS Dock).
 *   2. "الدخول إلى الموقع" → smoothly enters the main platform.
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
  const [step, setStep] = useState<'welcome' | 'guide'>('welcome');

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (window.location.pathname.startsWith('/admin')) return;

    const params = new URLSearchParams(window.location.search);
    const forcePreview = params.get('install') === '1' || params.get('safari-install') === '1';

    if (forcePreview) {
      setStep('welcome');
      setOpen(true);
    } else if (!isInstalled && isSafariBrowser()) {
      let dismissed = false;
      try {
        dismissed = window.sessionStorage.getItem(SESSION_KEY) === '1';
      } catch {
        dismissed = false;
      }
      if (!dismissed) {
        setStep('welcome');
        setOpen(true);
      }
    }

    const handleOpenEvent = () => {
      setStep('guide');
      setOpen(true);
    };
    window.addEventListener('mimi:open-install-page', handleOpenEvent);
    return () => window.removeEventListener('mimi:open-install-page', handleOpenEvent);
  }, [isInstalled]);

  useEffect(() => {
    if (!open || typeof document === 'undefined') return;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (step === 'guide') {
          setStep('welcome');
        } else {
          try {
            window.sessionStorage.setItem(SESSION_KEY, '1');
          } catch {
            // ignore
          }
          setOpen(false);
          onEnterSite?.();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = '';
      document.documentElement.style.overflow = '';
      window.removeEventListener('keydown', onKey);
    };
  }, [open, step, onEnterSite]);

  const handleEnterSite = useCallback(() => {
    try {
      window.sessionStorage.setItem(SESSION_KEY, '1');
    } catch {
      // Ignore storage errors
    }
    setOpen(false);
    onEnterSite?.();
  }, [onEnterSite]);

  const handleInstallClick = useCallback(async () => {
    if (isInstallable) {
      const accepted = await install();
      if (accepted) {
        handleEnterSite();
        return;
      }
    }
    // Always open the dedicated visual installation page smoothly
    setStep('guide');
  }, [handleEnterSite, install, isInstallable]);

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
          onTouchStart={(e) => {
            if (step !== 'guide' || e.touches.length !== 1) return;
            const x = e.touches[0].clientX;
            const vw = window.innerWidth || 360;
            if (x <= 32 || x >= vw - 32) {
              (e.currentTarget as HTMLDivElement).dataset.edgeStartX = String(x);
              (e.currentTarget as HTMLDivElement).dataset.edgeStartY = String(e.touches[0].clientY);
            } else {
              delete (e.currentTarget as HTMLDivElement).dataset.edgeStartX;
            }
          }}
          onTouchEnd={(e) => {
            if (step !== 'guide' || e.changedTouches.length !== 1) return;
            const sx = Number((e.currentTarget as HTMLDivElement).dataset.edgeStartX);
            const sy = Number((e.currentTarget as HTMLDivElement).dataset.edgeStartY);
            delete (e.currentTarget as HTMLDivElement).dataset.edgeStartX;
            if (!Number.isFinite(sx)) return;
            const tx = e.changedTouches[0].clientX;
            const ty = e.changedTouches[0].clientY;
            const vw = window.innerWidth || 360;
            const inward = sx <= 32 ? tx - sx : sx >= vw - 32 ? sx - tx : 0;
            if (inward > 64 && Math.abs(ty - sy) < 80) {
              setStep('welcome');
            }
          }}
          className="fixed inset-0 z-[130] bg-[#060305] text-white overflow-y-auto overscroll-contain flex flex-col"
        >
          {/* Ambient Obsidian & Crimson Backdrop */}
          <div
            aria-hidden="true"
            className="pointer-events-none fixed inset-0 overflow-hidden"
          >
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
            <AnimatePresence mode="wait">
              {step === 'welcome' ? (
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
                      ثبّت تطبيق {siteName} على جهازك
                    </h1>
                    <p className="text-xs sm:text-sm text-zinc-300/90 leading-relaxed max-w-sm mx-auto">
                      {tagline}. تجربة مشاهدة كاملة الشاشة وسريعة للغاية مباشرة من شاشتك الرئيسية.
                    </p>
                  </div>

                  {/* 3 Crisp Feature Rows */}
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

                  {/* Primary & Secondary Action Buttons */}
                  <div className="space-y-2.5 pt-1">
                    <button
                      type="button"
                      onClick={() => void handleInstallClick()}
                      className="w-full h-12 rounded-2xl bg-gradient-to-l from-[#ff3b61] via-[#ff1f4b] to-[#be123c] hover:brightness-110 active:scale-[0.98] text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 shadow-[0_12px_30px_-8px_rgba(255,31,75,0.7)] transition-all cursor-pointer"
                    >
                      <Download className="w-4 h-4" />
                      <span>تنصيب وتثبيت التطبيق</span>
                    </button>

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
              ) : (
                <motion.div
                  key="guide"
                  initial={{opacity: 0, y: 18, scale: 0.98}}
                  animate={{opacity: 1, y: 0, scale: 1}}
                  exit={{opacity: 0, y: -14, scale: 0.98}}
                  transition={{duration: 0.35, ease: [0.16, 1, 0.3, 1]}}
                  className="rounded-3xl bg-[#10060b]/92 border border-white/[0.11] backdrop-blur-2xl p-6 sm:p-8 shadow-[0_28px_80px_-24px_rgba(0,0,0,0.95),0_0_60px_-26px_rgba(255,31,75,0.45)] space-y-5"
                >
                  <div className="flex items-center justify-between gap-3 border-b border-white/[0.08] pb-4">
                    <div className="flex items-center gap-3 min-w-0">
                      <img
                        src={brandIcon}
                        alt={siteName}
                        className="w-12 h-12 rounded-2xl border border-white/15 shrink-0"
                      />
                      <div className="min-w-0">
                        <h2 className="text-base sm:text-lg font-extrabold text-white truncate">
                          صفحة تثبيت تطبيق {siteName}
                        </h2>
                        <p className="text-xs text-[#ff8fa3] font-semibold">{deviceLabel}</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setStep('welcome')}
                      className="inline-flex items-center gap-1 h-9 px-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-xs font-bold text-zinc-200 cursor-pointer shrink-0"
                    >
                      <ArrowRight className="w-3.5 h-3.5" />
                      <span>رجوع</span>
                    </button>
                  </div>

                  {isSafariDesktop ? (
                    <div className="space-y-3 text-sm text-zinc-200 leading-relaxed">
                      <div className="flex items-start gap-3 p-3.5 rounded-2xl bg-white/[0.04] border border-white/[0.08]">
                        <span className="w-7 h-7 rounded-xl bg-[#ff1f4b]/18 border border-[#ff1f4b]/40 text-[#ff8fa3] text-xs font-black flex items-center justify-center shrink-0">
                          1
                        </span>
                        <div className="space-y-0.5">
                          <p className="font-bold text-white flex items-center gap-1.5">
                            <Monitor className="w-4 h-4 text-[#ff4d6d]" />
                            افتح قائمة «ملف» (File) في أعلى Safari
                          </p>
                          <p className="text-xs text-zinc-400">
                            أو اضغط على زر المشاركة (Share) بجانب شريط العنوان.
                          </p>
                        </div>
                      </div>
                      <div className="flex items-start gap-3 p-3.5 rounded-2xl bg-white/[0.04] border border-white/[0.08]">
                        <span className="w-7 h-7 rounded-xl bg-[#ff1f4b]/18 border border-[#ff1f4b]/40 text-[#ff8fa3] text-xs font-black flex items-center justify-center shrink-0">
                          2
                        </span>
                        <div className="space-y-0.5">
                          <p className="font-bold text-white flex items-center gap-1.5">
                            <PlusSquare className="w-4 h-4 text-[#ff4d6d]" />
                            اختر «إضافة إلى Dock» (Add to Dock)
                          </p>
                          <p className="text-xs text-zinc-400">
                            ثم اضغط «إضافة» وسيعمل {siteName} كتطبيق مستقل على جهازك.
                          </p>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3 text-sm text-zinc-200 leading-relaxed">
                      <div className="flex items-start gap-3 p-3.5 rounded-2xl bg-white/[0.04] border border-white/[0.08]">
                        <span className="w-7 h-7 rounded-xl bg-[#ff1f4b]/18 border border-[#ff1f4b]/40 text-[#ff8fa3] text-xs font-black flex items-center justify-center shrink-0">
                          1
                        </span>
                        <div className="space-y-0.5">
                          <p className="font-bold text-white flex items-center gap-1.5">
                            <Share className="w-4 h-4 text-[#ff4d6d]" />
                            اضغط على زر المشاركة (Share) في شريط Safari
                          </p>
                          <p className="text-xs text-zinc-400">
                            {isIPadOS
                              ? 'تجد أيقونة المربع والسهم للأعلى في الشريط العلوي من Safari.'
                              : 'تجد أيقونة المربع والسهم للأعلى في أسفل شاشة Safari.'}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-start gap-3 p-3.5 rounded-2xl bg-white/[0.04] border border-white/[0.08]">
                        <span className="w-7 h-7 rounded-xl bg-[#ff1f4b]/18 border border-[#ff1f4b]/40 text-[#ff8fa3] text-xs font-black flex items-center justify-center shrink-0">
                          2
                        </span>
                        <div className="space-y-0.5">
                          <p className="font-bold text-white flex items-center gap-1.5">
                            <PlusSquare className="w-4 h-4 text-[#ff4d6d]" />
                            اختر «إضافة إلى الشاشة الرئيسية»
                          </p>
                          <p className="text-xs text-zinc-400">
                            مرّر القائمة للأسفل واضغط «Add to Home Screen».
                          </p>
                        </div>
                      </div>

                      <div className="flex items-start gap-3 p-3.5 rounded-2xl bg-emerald-500/[0.08] border border-emerald-500/25">
                        <span className="w-7 h-7 rounded-xl bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 text-xs font-black flex items-center justify-center shrink-0">
                          3
                        </span>
                        <div className="space-y-0.5">
                          <p className="font-bold text-emerald-200 flex items-center gap-1.5">
                            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                            اضغط «إضافة» (Add) بالأعلى
                          </p>
                          <p className="text-xs text-emerald-200/75">
                            سيظهر شعار {siteName} مباشرة على شاشتك الرئيسية ويعمل كتطبيق أصلي.
                          </p>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Platform support pill bar */}
                  <div className="flex items-center justify-center gap-4 text-[11px] text-zinc-400 pt-1">
                    <span className="inline-flex items-center gap-1">
                      <Smartphone className="w-3.5 h-3.5 text-[#ff6b86]" />
                      iPhone & iPad
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Monitor className="w-3.5 h-3.5 text-[#ff6b86]" />
                      macOS Safari
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Tv className="w-3.5 h-3.5 text-[#ff6b86]" />
                      Web App
                    </span>
                  </div>

                  {/* Animated bottom pointer indicator on iPhone Safari */}
                  {isIOS && !isIPadOS && (
                    <div className="flex flex-col items-center gap-1 pt-0.5 text-[#ff8fa3]">
                      <span className="text-[11px] font-bold">
                        اضغط على أيقونة المشاركة بالأسفل الآن
                      </span>
                      <motion.span
                        animate={{y: [0, 6, 0]}}
                        transition={{duration: 1.2, repeat: Infinity, ease: 'easeInOut'}}
                        className="w-8 h-8 rounded-full bg-[#ff1f4b]/20 border border-[#ff1f4b]/45 flex items-center justify-center"
                      >
                        <Share className="w-4 h-4 text-white" />
                      </motion.span>
                    </div>
                  )}

                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={handleEnterSite}
                      className="w-full h-11 rounded-2xl bg-gradient-to-l from-[#ff3b61] via-[#ff1f4b] to-[#be123c] hover:brightness-110 text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 shadow-[0_12px_28px_-8px_rgba(255,31,75,0.65)] transition-all cursor-pointer"
                    >
                      <Globe className="w-4 h-4" />
                      <span>الدخول إلى الموقع الآن</span>
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
