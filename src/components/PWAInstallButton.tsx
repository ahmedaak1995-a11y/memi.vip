import {CheckCircle2, Download, MonitorSmartphone, Share, Smartphone, X} from 'lucide-react';
import {useEffect, useState} from 'react';
import {usePWAInstall} from '../hooks/usePWAInstall.ts';

interface PWAInstallButtonProps {
  variant?: 'header' | 'banner' | 'compact';
  className?: string;
}

export function PWAInstallButton({variant = 'header', className = ''}: PWAInstallButtonProps) {
  const {isInstallable, isInstalled, isIOS, isIPadOS, isSafariDesktop, isFirefox, isSamsung, install} =
    usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  useEffect(() => {
    if (!showGuide) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowGuide(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showGuide]);

  if (isInstalled) return null;

  const canShowGuide = isIOS || isSafariDesktop || isFirefox || isSamsung;
  if (!isInstallable && !canShowGuide) return null;

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    if (isIOS || isSafariDesktop) {
      window.dispatchEvent(new Event('mimi:open-install-page'));
      return;
    }
    setShowGuide(true);
  };

  const guideTitle = isIPadOS
    ? 'تثبيت ميمي على iPad'
    : isIOS
      ? 'تثبيت ميمي على iPhone'
      : isSafariDesktop
        ? 'تثبيت ميمي على macOS Safari'
        : isFirefox
          ? 'تثبيت ميمي على Firefox'
          : isSamsung
            ? 'تثبيت ميمي على متصفح Samsung'
            : 'تثبيت تطبيق الويب ميمي';

  const triggerContent =
    variant === 'header' ? (
      <button
        type="button"
        onClick={handleClick}
        aria-label="تثبيت تطبيق الويب"
        title="تثبيت ميمي كتطبيق ويب"
        className={`tv-focusable mimi-icon-btn inline-flex items-center gap-1.5 h-9 sm:h-10 px-2.5 sm:px-3 rounded-lg bg-[#ff1f4b]/15 hover:bg-[#ff1f4b]/25 border border-[#ff1f4b]/35 hover:border-[#ff1f4b]/60 text-[#f5cb75] hover:text-white text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${className}`}
      >
        <Download className="w-4 h-4 shrink-0" />
        <span className="hidden lg:inline">تثبيت التطبيق</span>
      </button>
    ) : variant === 'compact' ? (
      <button
        type="button"
        onClick={handleClick}
        aria-label="تثبيت ميمي"
        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#ff1f4b] hover:bg-[#ff3b61] text-white text-xs font-bold transition-colors cursor-pointer ${className}`}
      >
        <Smartphone className="w-3.5 h-3.5" />
        <span>تثبيت</span>
      </button>
    ) : (
      <button
        type="button"
        onClick={handleClick}
        className={`inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-gradient-to-l from-[#ff4d6d] via-[#ff1f4b] to-[#be123c] hover:brightness-105 text-[#08090c] text-sm font-extrabold shadow-[0_10px_28px_-8px_rgba(225,29,72,0.55)] transition-all cursor-pointer ${className}`}
      >
        <MonitorSmartphone className="w-4 h-4" />
        <span>تثبيت منصة ميمي كتطبيق ويب</span>
      </button>
    );

  return (
    <>
      {triggerContent}

      {showGuide && (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center bg-black/80 backdrop-blur-md p-4"
          role="dialog"
          aria-modal="true"
          aria-label={guideTitle}
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl glass-obsidian border border-[#ff8fa3]/22 p-5 sm:p-6 shadow-2xl text-right space-y-4"
            dir="rtl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <h3 className="text-base sm:text-lg font-extrabold text-[#fcfaf4]">{guideTitle}</h3>
                <p className="text-xs text-slate-400">
                  يعمل ميمي كتطبيق كامل الشاشة مع كاش محلي وتحديث تلقائي.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="إغلاق"
                className="w-8 h-8 rounded-lg bg-white/5 hover:bg-white/10 text-zinc-300 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-sm text-zinc-200 leading-relaxed">
              {isIOS ? (
                <>
                  <div className="flex items-start gap-3 p-3 rounded-xl bg-white/[0.04] border border-[#ff8fa3]/12">
                    <Share className="w-4 h-4 text-[#ff6b86] shrink-0 mt-1" />
                    <p>
                      1. اضغط على زر <strong>المشاركة (Share)</strong> في شريط Safari.
                    </p>
                  </div>
                  <div className="flex items-start gap-3 p-3 rounded-xl bg-white/[0.04] border border-[#ff8fa3]/12">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-1" />
                    <p>
                      2. اختر <strong>إضافة إلى الشاشة الرئيسية (Add to Home Screen)</strong> ثم اضغط{' '}
                      <strong>إضافة</strong>.
                    </p>
                  </div>
                </>
              ) : isSafariDesktop ? (
                <div className="flex items-start gap-3 p-3 rounded-xl bg-white/[0.04] border border-[#ff8fa3]/12">
                  <Share className="w-4 h-4 text-[#ff6b86] shrink-0 mt-1" />
                  <p>
                    من قائمة Safari بالأعلى اختر <strong>ملف (File)</strong> ←{' '}
                    <strong>إضافة إلى Dock (Add to Dock)</strong> لتشغيل ميمي كتطبيق مستقل.
                  </p>
                </div>
              ) : isSamsung ? (
                <div className="flex items-start gap-3 p-3 rounded-xl bg-white/[0.04] border border-[#ff8fa3]/12">
                  <Smartphone className="w-4 h-4 text-[#ff6b86] shrink-0 mt-1" />
                  <p>
                    اضغط على أيقونة <strong>القائمة (≡)</strong> أو زر التثبيت في شريط العنوان واختر{' '}
                    <strong>إضافة الصفحة إلى ← الشاشة الرئيسية</strong>.
                  </p>
                </div>
              ) : (
                <div className="flex items-start gap-3 p-3 rounded-xl bg-white/[0.04] border border-[#ff8fa3]/12">
                  <MonitorSmartphone className="w-4 h-4 text-[#ff6b86] shrink-0 mt-1" />
                  <p>
                    افتح قائمة المتصفح (⋮) واختر <strong>تثبيت / إضافة إلى الشاشة الرئيسية</strong>{' '}
                    لتشغيل ميمي بدون شريط المتصفح وبأداء تطبيق كامل.
                  </p>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full py-2.5 rounded-xl bg-[#e11d48]/18 hover:bg-[#e11d48]/28 border border-[#ff8fa3]/30 text-[#ff6b86] text-sm font-bold transition-colors cursor-pointer"
            >
              فهمت
            </button>
          </div>
        </div>
      )}
    </>
  );
}
