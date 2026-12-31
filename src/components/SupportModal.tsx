import {useEffect, useRef, useState, type FormEvent} from 'react';
import {CheckCircle2, Headphones, Send, X} from 'lucide-react';

interface SupportModalProps {
  open: boolean;
  onClose: () => void;
}

export function SupportModal({open, onClose}: SupportModalProps) {
  const [name, setName] = useState('');
  const [contact, setContact] = useState('');
  const [category, setCategory] = useState<'playback' | 'request' | 'technical' | 'general'>('general');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragY, setDragY] = useState(0);
  const dragStartRef = useRef<{y: number; t: number} | null>(null);

  useEffect(() => {
    if (!open) {
      setDragY(0);
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDone(false);
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleClose = () => {
    setDone(false);
    setDragY(0);
    onClose();
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch('/api/support', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({name, contact, category, message}),
      });
      const data = (await res.json()) as {ok?: boolean; error?: string};
      if (data?.ok) {
        setDone(true);
        setMessage('');
      } else {
        setError(data?.error || 'تعذر إرسال الرسالة، حاول مجدداً');
      }
    } catch {
      setError('تعذر الاتصال بخدمة الدعم حالياً');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-md p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="الدعم الفني لمنصة ميمي 24/7"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div
        data-gesture-sheet="true"
        style={
          dragY > 0
            ? {
                transform: `translate3d(0, ${dragY}px, 0)`,
                opacity: Math.max(0.45, 1 - dragY / 320),
                transition: 'none',
              }
            : {transform: 'translate3d(0, 0, 0)', transition: 'transform 220ms cubic-bezier(0.16, 1, 0.3, 1)'}
        }
        className="w-full max-w-lg rounded-t-3xl sm:rounded-3xl bg-[#12080d] border border-[#ff1f4b]/30 shadow-[0_24px_70px_rgba(0,0,0,0.85)] overflow-hidden pb-[env(safe-area-inset-bottom)] sm:pb-0"
      >
        <div
          data-gesture-handle="true"
          onTouchStart={(e) => {
            if (e.touches.length !== 1) return;
            dragStartRef.current = {y: e.touches[0].clientY, t: Date.now()};
          }}
          onTouchMove={(e) => {
            const st = dragStartRef.current;
            if (!st || e.touches.length !== 1) return;
            const dy = e.touches[0].clientY - st.y;
            if (dy > 0) setDragY(dy);
          }}
          onTouchEnd={() => {
            const st = dragStartRef.current;
            dragStartRef.current = null;
            if (!st) return;
            const velocity = dragY / Math.max(1, Date.now() - st.t);
            if (dragY > 90 || (dragY > 45 && velocity > 0.45)) {
              handleClose();
            } else {
              setDragY(0);
            }
          }}
          className="cursor-grab active:cursor-grabbing"
        >
          <div aria-hidden="true" className="sm:hidden flex justify-center pt-2.5 pb-0.5">
            <span className="w-10 h-1 rounded-full bg-white/25" />
          </div>
          <div className="flex items-center justify-between px-5 py-4 border-b border-white/[0.08] bg-gradient-to-l from-[#ff1f4b]/15 to-transparent">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-2xl bg-[#ff1f4b]/20 border border-[#ff1f4b]/40 flex items-center justify-center text-[#ff4d6d]">
                <Headphones className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-base font-extrabold text-white">الدعم الفني 24/7</h2>
                <p className="text-[11px] text-neutral-400">فريق منصة ميمي يستلم رسالتك فوراً</p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleClose}
              aria-label="إغلاق"
              className="tv-focusable w-9 h-9 rounded-xl bg-white/[0.05] hover:bg-white/10 text-neutral-300 flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-5">
          {done ? (
            <div className="text-center py-6 space-y-3">
              <CheckCircle2 className="w-12 h-12 text-emerald-400 mx-auto" />
              <h3 className="text-lg font-extrabold text-white">تم استلام رسالتك بنجاح</h3>
              <p className="text-xs sm:text-sm text-neutral-400">
                سيراجع فريق دعم ميمي طلبك ويعمل على حله في أقرب وقت ممكن.
              </p>
              <button
                type="button"
                onClick={() => {
                  setDone(false);
                  onClose();
                }}
                className="tv-focusable mt-2 rounded-2xl bg-[#ff1f4b] hover:bg-[#ff4d6d] px-6 py-2.5 text-sm font-extrabold text-[#060305] cursor-pointer"
              >
                حسناً
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={60}
                  placeholder="الاسم"
                  className="rounded-2xl bg-[#060305] border border-white/10 px-4 py-2.5 text-sm text-white placeholder:text-neutral-500 focus:border-[#ff1f4b]/60 focus:outline-none"
                />
                <input
                  type="text"
                  value={contact}
                  onChange={(e) => setContact(e.target.value)}
                  maxLength={120}
                  placeholder="إنستغرام أو بريد للتواصل"
                  className="rounded-2xl bg-[#060305] border border-white/10 px-4 py-2.5 text-sm text-white placeholder:text-neutral-500 focus:border-[#ff1f4b]/60 focus:outline-none"
                />
              </div>

              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as typeof category)}
                className="w-full rounded-2xl bg-[#060305] border border-white/10 px-4 py-2.5 text-sm text-white focus:border-[#ff1f4b]/60 focus:outline-none"
              >
                <option value="general">استفسار عام</option>
                <option value="playback">مشكلة في تشغيل حلقة أو فيلم</option>
                <option value="request">طلب إضافة مسلسل أو فيلم</option>
                <option value="technical">مشكلة في التطبيق أو التلفزيون</option>
              </select>

              <textarea
                required
                rows={4}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                maxLength={1000}
                placeholder="اشرح رسالتك أو رابط الحلقة بالتفصيل..."
                className="w-full rounded-2xl bg-[#060305] border border-white/10 px-4 py-2.5 text-sm text-white placeholder:text-neutral-500 focus:border-[#ff1f4b]/60 focus:outline-none resize-none"
              />

              {error ? <p className="text-xs text-rose-400">{error}</p> : null}

              <button
                type="submit"
                disabled={submitting}
                className="tv-focusable w-full inline-flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-l from-[#ff4d6d] to-[#ff1f4b] py-3 text-sm font-extrabold text-[#060305] shadow-[0_10px_28px_-8px_rgba(255,31,75,0.75)] hover:brightness-110 disabled:opacity-60 cursor-pointer"
              >
                <Send className="w-4 h-4" />
                <span>{submitting ? 'جاري الإرسال...' : 'إرسال لفريق الدعم'}</span>
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
