import {useCallback, useEffect, useState} from 'react';
import {AnimatePresence, motion} from 'motion/react';
import {Bell, BellRing, CheckCircle2, ShieldCheck, Sparkles, X} from 'lucide-react';
import {MIMI_HORIZONTAL_LOGO_URL} from '../lib/branding.ts';

interface NotificationPromptModalProps {
  ready: boolean;
}

type PromptPhase = 'ask' | 'granted' | 'denied';

export function NotificationPromptModal({ready}: NotificationPromptModalProps) {
  const [open, setOpen] = useState(false);
  const [phase, setPhase] = useState<PromptPhase>('ask');
  const [busy, setBusy] = useState(false);
  const [dismissedThisVisit, setDismissedThisVisit] = useState(false);

  const canUseNotifications =
    typeof window !== 'undefined' && 'Notification' in window;

  // Automatically prompt upon entering the platform across Mobile, Tablet, Desktop, and TV
  // (session-only dismissal so clicking "لاحقاً" repeats the prompt on the user's next entry).
  useEffect(() => {
    if (!ready || dismissedThisVisit) return;
    if (!canUseNotifications) return;
    if (Notification.permission !== 'default') return;

    const timer = window.setTimeout(() => {
      if (Notification.permission === 'default') {
        setPhase('ask');
        setOpen(true);
      }
    }, 900);

    return () => window.clearTimeout(timer);
  }, [ready, dismissedThisVisit, canUseNotifications]);

  // Allow header notification bell to reopen the prompt on demand anytime permission is default
  useEffect(() => {
    const onManualOpen = () => {
      if (!canUseNotifications) return;
      if (Notification.permission === 'granted') {
        setPhase('granted');
      } else if (Notification.permission === 'denied') {
        setPhase('denied');
      } else {
        setPhase('ask');
      }
      setOpen(true);
    };
    window.addEventListener('mimi:open-notification-prompt', onManualOpen);
    return () => window.removeEventListener('mimi:open-notification-prompt', onManualOpen);
  }, [canUseNotifications]);

  const handleLater = useCallback(() => {
    // Intentionally NOT persisted to localStorage — repeats automatically on the next visit
    setDismissedThisVisit(true);
    setOpen(false);
  }, []);

  // Dismiss via Escape key or system back event
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleLater();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, handleLater]);

  const handleEnable = async () => {
    if (!canUseNotifications) {
      handleLater();
      return;
    }
    setBusy(true);
    try {
      const result = await Notification.requestPermission();
      if (result === 'granted') {
        setPhase('granted');
        try {
          if ('serviceWorker' in navigator) {
            const reg = await navigator.serviceWorker.getRegistration();
            if (reg) {
              await reg.showNotification('منصة ميمي', {
                body: 'تم تفعيل تنبيهات الحلقات والأفلام الجديدة بنجاح',
                icon: '/assets/mimi-icon-192.png',
                badge: '/assets/mimi-icon-64.png',
                dir: 'rtl',
              });
            }
          } else {
            new Notification('منصة ميمي', {
              body: 'تم تفعيل تنبيهات الحلقات والأفلام الجديدة بنجاح',
              icon: '/assets/mimi-icon-192.png',
              dir: 'rtl',
            });
          }
        } catch {
          // Ignore browser restrictions on immediate welcome notification
        }
        window.setTimeout(() => setOpen(false), 1800);
      } else if (result === 'denied') {
        setPhase('denied');
        window.setTimeout(() => {
          setDismissedThisVisit(true);
          setOpen(false);
        }, 2300);
      } else {
        handleLater();
      }
    } catch {
      handleLater();
    } finally {
      setBusy(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-labelledby="mimi-notif-title"
          initial={{opacity: 0}}
          animate={{opacity: 1}}
          exit={{opacity: 0}}
          transition={{duration: 0.22}}
          onClick={(e) => {
            if (e.target === e.currentTarget && phase === 'ask') handleLater();
          }}
          className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center p-3 sm:p-5 pb-[max(0.9rem,env(safe-area-inset-bottom))] bg-black/72 backdrop-blur-md"
        >
          <motion.div
            initial={{opacity: 0, y: 28, scale: 0.96}}
            animate={{opacity: 1, y: 0, scale: 1}}
            exit={{opacity: 0, y: 20, scale: 0.96}}
            transition={{type: 'spring', stiffness: 360, damping: 32}}
            drag="y"
            dragConstraints={{top: 0, bottom: 0}}
            dragElastic={{top: 0, bottom: 0.5}}
            onDragEnd={(_, info) => {
              if (info.offset.y > 75 || info.velocity.y > 420) {
                handleLater();
              }
            }}
            className="relative w-full max-w-[430px] rounded-[28px] overflow-hidden bg-[#0e060a]/96 backdrop-blur-2xl border border-[#ff1f4b]/25 shadow-[0_32px_90px_-20px_rgba(0,0,0,0.96),0_0_40px_-20px_rgba(255,31,75,0.45)] touch-pan-y"
          >
            {/* Top crimson light line + subtle ambient halo */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-0 inset-x-10 h-px bg-gradient-to-l from-transparent via-[#ff4d6d]/80 to-transparent"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-20 left-1/2 -translate-x-1/2 w-64 h-40 rounded-full bg-[#ff1f4b]/22 blur-3xl"
            />

            {/* Mobile sheet grab handle */}
            <div aria-hidden="true" className="sm:hidden flex justify-center pt-3">
              <span className="w-10 h-1 rounded-full bg-white/20" />
            </div>

            <button
              type="button"
              onClick={handleLater}
              aria-label="إغلاق"
              className="tv-focusable mimi-icon-btn absolute top-4 left-4 z-10 w-8 h-8 rounded-full bg-white/[0.06] hover:bg-white/[0.14] border border-white/[0.1] text-zinc-300 hover:text-white flex items-center justify-center cursor-pointer transition-colors"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="relative px-6 pt-6 pb-6 sm:p-7 space-y-5 text-center">
              {phase === 'granted' ? (
                <div className="py-5 space-y-3">
                  <div className="w-16 h-16 mx-auto rounded-2xl bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center text-emerald-400 shadow-[0_0_32px_-8px_rgba(16,185,129,0.75)]">
                    <CheckCircle2 className="w-8 h-8" />
                  </div>
                  <h2 id="mimi-notif-title" className="text-xl font-extrabold text-white">
                    تم تفعيل الإشعارات بنجاح
                  </h2>
                  <p className="text-sm text-zinc-300 leading-relaxed max-w-[300px] mx-auto">
                    ستصلك تنبيهات فورية عند توفر حلقات وأفلام جديدة على منصة ميمي.
                  </p>
                </div>
              ) : phase === 'denied' ? (
                <div className="py-5 space-y-3">
                  <div className="w-16 h-16 mx-auto rounded-2xl bg-white/[0.06] border border-white/[0.12] flex items-center justify-center text-zinc-300">
                    <Bell className="w-7 h-7" />
                  </div>
                  <h2 id="mimi-notif-title" className="text-lg font-extrabold text-white">
                    الإشعارات معطلة في المتصفح
                  </h2>
                  <p className="text-xs sm:text-sm text-zinc-400 leading-relaxed max-w-[320px] mx-auto">
                    يمكنك تفعيلها في أي وقت من إعدادات الموقع في متصفحك لتصلك أحدث الحلقات.
                  </p>
                </div>
              ) : (
                <>
                  {/* Brand logo + animated bell badge */}
                  <div className="flex flex-col items-center gap-3.5">
                    <img
                      src={MIMI_HORIZONTAL_LOGO_URL}
                      alt="ميمي"
                      className="h-7 w-auto object-contain opacity-95"
                    />
                    <div className="relative w-16 h-16">
                      <span
                        aria-hidden="true"
                        className="absolute -inset-1.5 rounded-2xl bg-[#ff1f4b]/25 blur-lg animate-pulse"
                      />
                      <div className="relative w-16 h-16 rounded-2xl bg-gradient-to-br from-[#ff3b61] via-[#ff1f4b] to-[#9f1239] border border-white/25 flex items-center justify-center text-white shadow-[0_14px_34px_-10px_rgba(255,31,75,0.65)]">
                        <BellRing className="w-7 h-7" strokeWidth={2.2} />
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <h2
                      id="mimi-notif-title"
                      className="text-xl sm:text-[22px] font-extrabold text-white leading-snug tracking-tight"
                    >
                      لا تفوّت أي حلقة جديدة
                    </h2>
                    <p className="text-xs sm:text-sm text-zinc-300 leading-relaxed max-w-[340px] mx-auto">
                      فعّل الإشعارات الفورية لتصلك تنبيهات صدور أحدث المسلسلات والأفلام لحظة توفرها على ميمي.
                    </p>
                  </div>

                  <div className="rounded-2xl bg-[#070305]/90 border border-white/[0.08] p-4 space-y-3 text-right">
                    <div className="flex items-center gap-3 text-xs sm:text-[13px] text-zinc-200">
                      <span className="w-7 h-7 rounded-lg bg-[#ff1f4b]/16 border border-[#ff1f4b]/28 flex items-center justify-center text-[#ff6b86] shrink-0">
                        <Sparkles className="w-3.5 h-3.5" />
                      </span>
                      <span>إشعار فوري فور نزول الحلقة الجديدة مترجمة أو مدبلجة</span>
                    </div>
                    <div className="flex items-center gap-3 text-xs sm:text-[13px] text-zinc-200">
                      <span className="w-7 h-7 rounded-lg bg-emerald-500/14 border border-emerald-500/25 flex items-center justify-center text-emerald-400 shrink-0">
                        <ShieldCheck className="w-3.5 h-3.5" />
                      </span>
                      <span>تنبيهات خفيفة وآمنة بدون أي إعلانات مزعجة</span>
                    </div>
                  </div>

                  <div className="flex flex-col-reverse sm:flex-row gap-2.5 pt-1">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleLater}
                      className="tv-focusable mimi-icon-btn sm:w-28 min-h-[48px] px-4 rounded-xl bg-white/[0.05] hover:bg-white/[0.11] border border-white/[0.1] text-sm font-semibold text-zinc-300 hover:text-white cursor-pointer transition-colors"
                    >
                      لاحقاً
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleEnable()}
                      className="tv-focusable flex-1 min-h-[48px] px-5 rounded-xl bg-gradient-to-l from-[#ff2952] to-[#be123c] hover:from-[#ff476c] hover:to-[#e11d48] border border-white/15 text-sm font-extrabold text-white shadow-[0_12px_28px_-10px_rgba(255,31,75,0.72)] inline-flex items-center justify-center gap-2 cursor-pointer transition-all disabled:opacity-65"
                    >
                      <BellRing className="w-4 h-4" />
                      <span>{busy ? 'جاري التفعيل...' : 'تفعيل الإشعارات'}</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
