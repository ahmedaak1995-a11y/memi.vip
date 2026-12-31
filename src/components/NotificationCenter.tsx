import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {AnimatePresence, motion} from 'motion/react';
import {
  AlertCircle,
  Bell,
  CheckCheck,
  CheckCircle2,
  Film,
  Info,
  Play,
  Sparkles,
  X,
} from 'lucide-react';
import type {MediaItem, ReleaseNotification} from '../types.ts';

export type MimiToastType = 'info' | 'success' | 'warning' | 'error';

export interface MimiToastPayload {
  id?: string;
  type?: MimiToastType;
  title?: string;
  message: string;
  durationMs?: number;
}

interface ToastItem extends Required<Pick<MimiToastPayload, 'id' | 'type' | 'message'>> {
  title?: string;
  durationMs: number;
}

const READ_STORAGE_KEY = 'mimi_read_notifs_v1';
const TOAST_EVENT_NAME = 'mimi:toast';

export function emitToast(payload: MimiToastPayload | string): void {
  if (typeof window === 'undefined') return;
  const detail: MimiToastPayload =
    typeof payload === 'string' ? {type: 'info', message: payload} : payload;
  window.dispatchEvent(new CustomEvent(TOAST_EVENT_NAME, {detail}));
}

export function loadReadNotifIds(): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(READ_STORAGE_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.filter((v): v is string => typeof v === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

export function persistReadNotifIds(ids: Set<string>): void {
  if (typeof window === 'undefined') return;
  try {
    const compact = Array.from(ids).slice(-250);
    window.localStorage.setItem(READ_STORAGE_KEY, JSON.stringify(compact));
  } catch {
    // Ignore quota/storage errors
  }
}

export function formatRelativeArabicTime(ts?: number): string {
  if (!ts || !Number.isFinite(ts)) return 'جديد';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'الآن';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `منذ ${diffMin} د`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `منذ ${diffHr} س`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `منذ ${diffDay} ي`;
  return new Date(ts).toLocaleDateString('ar-EG', {day: 'numeric', month: 'short'});
}

export function ToastHost() {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timersRef = useRef<Map<string, number>>(new Map());

  const dismiss = useCallback((id: string) => {
    const t = timersRef.current.get(id);
    if (t) {
      window.clearTimeout(t);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  useEffect(() => {
    const handler = (ev: Event) => {
      const custom = ev as CustomEvent<MimiToastPayload>;
      const detail = custom.detail;
      if (!detail?.message) return;
      const id = detail.id || `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const durationMs = Math.max(2200, Math.min(8000, detail.durationMs ?? 3800));
      const item: ToastItem = {
        id,
        type: detail.type || 'info',
        title: detail.title,
        message: detail.message,
        durationMs,
      };
      setToasts((prev) => [...prev.filter((t) => t.id !== id).slice(-3), item]);
      const timer = window.setTimeout(() => dismiss(id), durationMs);
      timersRef.current.set(id, timer);
    };

    window.addEventListener(TOAST_EVENT_NAME, handler);
    return () => {
      window.removeEventListener(TOAST_EVENT_NAME, handler);
      timersRef.current.forEach((t) => window.clearTimeout(t));
      timersRef.current.clear();
    };
  }, [dismiss]);

  if (typeof document === 'undefined' || toasts.length === 0) return null;

  return createPortal(
    <div
      aria-live="polite"
      className="fixed z-[160] pointer-events-none top-4 inset-x-3 sm:top-auto sm:bottom-5 sm:left-5 sm:right-auto sm:w-[360px] flex flex-col gap-2.5"
    >
      <AnimatePresence initial={false}>
        {toasts.map((toast) => {
          const isSuccess = toast.type === 'success';
          const isError = toast.type === 'error';
          const isWarning = toast.type === 'warning';
          const accentClass = isSuccess
            ? 'border-emerald-500/35 bg-[#0e1513]/95 text-emerald-100'
            : isError
              ? 'border-[#FF2442]/45 bg-[#190c10]/95 text-rose-100'
              : isWarning
                ? 'border-[#F5B700]/45 bg-[#18130a]/95 text-amber-100'
                : 'border-white/[0.14] bg-[#0e0d12]/95 text-zinc-100';
          const Icon = isSuccess
            ? CheckCircle2
            : isError
              ? AlertCircle
              : isWarning
                ? Sparkles
                : Info;
          const iconColor = isSuccess
            ? 'text-emerald-400'
            : isError
              ? 'text-[#FF2442]'
              : isWarning
                ? 'text-[#F5B700]'
                : 'text-[#ff8fa3]';

          return (
            <motion.div
              key={toast.id}
              layout
              initial={{opacity: 0, y: 14, scale: 0.96}}
              animate={{opacity: 1, y: 0, scale: 1}}
              exit={{opacity: 0, y: 8, scale: 0.96}}
              transition={{duration: 0.22, ease: [0.16, 1, 0.3, 1]}}
              className={`pointer-events-auto relative overflow-hidden rounded-2xl border backdrop-blur-xl shadow-[0_20px_50px_-14px_rgba(0,0,0,0.9)] px-3.5 py-3 flex items-start gap-3 ${accentClass}`}
            >
              <span className={`shrink-0 mt-0.5 ${iconColor}`}>
                <Icon className="w-4 h-4" />
              </span>
              <div className="min-w-0 flex-1 space-y-0.5">
                {toast.title && (
                  <p className="text-xs font-extrabold text-white leading-snug">{toast.title}</p>
                )}
                <p className="text-[12.5px] font-medium leading-relaxed text-zinc-200">
                  {toast.message}
                </p>
              </div>
              <button
                type="button"
                onClick={() => dismiss(toast.id)}
                aria-label="إغلاق التنبيه"
                className="shrink-0 w-6 h-6 rounded-lg hover:bg-white/10 flex items-center justify-center text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
              <motion.span
                aria-hidden="true"
                initial={{scaleX: 1}}
                animate={{scaleX: 0}}
                transition={{duration: toast.durationMs / 1000, ease: 'linear'}}
                style={{transformOrigin: 'right'}}
                className={`absolute bottom-0 inset-x-0 h-[2px] ${
                  isSuccess
                    ? 'bg-emerald-400/75'
                    : isError
                      ? 'bg-[#FF2442]'
                      : isWarning
                        ? 'bg-[#F5B700]'
                        : 'bg-[#FF2442]/80'
                }`}
              />
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>,
    document.body,
  );
}

interface NotificationDrawerProps {
  open: boolean;
  onClose: () => void;
  notifications: ReleaseNotification[];
  readIds: Set<string>;
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
  onSelectEpisode: (item: MediaItem) => void;
  onOpenAllEpisodes: () => void;
  pushPermission: string;
  onRequestPush?: () => void;
}

export function NotificationDrawer({
  open,
  onClose,
  notifications,
  readIds,
  onMarkRead,
  onMarkAllRead,
  onSelectEpisode,
  onOpenAllEpisodes,
  pushPermission,
  onRequestPush,
}: NotificationDrawerProps) {
  const [filter, setFilter] = useState<'all' | 'unread'>('all');

  const unreadCount = useMemo(
    () => notifications.filter((n) => !readIds.has(n.id)).length,
    [notifications, readIds],
  );

  const visibleList = useMemo(() => {
    const base =
      filter === 'unread' ? notifications.filter((n) => !readIds.has(n.id)) : notifications;
    return base.slice(0, 24);
  }, [notifications, readIds, filter]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[130]">
          {/* Backdrop */}
          <motion.div
            initial={{opacity: 0}}
            animate={{opacity: 1}}
            exit={{opacity: 0}}
            transition={{duration: 0.2}}
            onClick={onClose}
            className="fixed inset-0 bg-black/60 backdrop-blur-[3px]"
          />

          {/* Slide-in / Anchored Obsidian Drawer */}
          <motion.aside
            role="dialog"
            aria-modal="true"
            aria-label="الإشعارات والتحديثات"
            initial={{opacity: 0, x: -24}}
            animate={{opacity: 1, x: 0}}
            exit={{opacity: 0, x: -24}}
            transition={{duration: 0.24, ease: [0.16, 1, 0.3, 1]}}
            className="fixed top-0 bottom-0 left-0 w-full max-w-[400px] bg-[#0c0a0f]/98 border-r border-white/[0.1] shadow-[20px_0_70px_rgba(0,0,0,0.88)] backdrop-blur-2xl flex flex-col"
          >
            {/* Header */}
            <div className="px-5 pt-5 pb-3.5 border-b border-white/[0.07] space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-9 h-9 rounded-xl bg-[#FF2442]/16 border border-[#FF2442]/30 flex items-center justify-center text-[#FF2442] shrink-0">
                    <Bell className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <h2 className="text-[15px] font-extrabold text-white truncate">
                      الإشعارات والتحديثات
                    </h2>
                    <p className="text-[11px] text-zinc-400">
                      {unreadCount > 0 ? `${unreadCount} تنبيه غير مقروء` : 'كل الإشعارات مقروءة'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      onClick={onMarkAllRead}
                      title="تحديد الكل كمقروء"
                      className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-[11px] font-bold text-zinc-200 hover:text-white cursor-pointer transition-colors"
                    >
                      <CheckCheck className="w-3.5 h-3.5 text-[#F5B700]" />
                      <span>قراءة الكل</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="إغلاق"
                    className="w-8 h-8 rounded-lg hover:bg-white/10 flex items-center justify-center text-zinc-400 hover:text-white cursor-pointer transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Filter Tabs */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1 p-0.5 rounded-xl bg-white/[0.04] border border-white/[0.07]">
                  <button
                    type="button"
                    onClick={() => setFilter('all')}
                    className={`h-7 px-3 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
                      filter === 'all' ? 'bg-[#FF2442] text-white' : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    الكل ({notifications.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setFilter('unread')}
                    className={`h-7 px-3 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
                      filter === 'unread' ? 'bg-[#FF2442] text-white' : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    غير مقروء ({unreadCount})
                  </button>
                </div>

                {pushPermission !== 'granted' && pushPermission !== 'unsupported' && onRequestPush && (
                  <button
                    type="button"
                    onClick={onRequestPush}
                    className="text-[11px] font-bold text-[#F5B700] hover:text-amber-200 cursor-pointer whitespace-nowrap"
                  >
                    تفعيل تنبيهات الجهاز
                  </button>
                )}
              </div>
            </div>

            {/* Body List */}
            <div className="flex-1 overflow-y-auto px-3 py-3 space-y-1.5">
              {visibleList.length === 0 ? (
                <div className="h-full min-h-[240px] flex flex-col items-center justify-center text-center px-6 gap-2.5">
                  <div className="w-12 h-12 rounded-2xl bg-white/[0.04] border border-white/[0.08] flex items-center justify-center text-zinc-500">
                    <Bell className="w-5 h-5" />
                  </div>
                  <p className="text-sm font-bold text-zinc-200">
                    {filter === 'unread' ? 'لا توجد إشعارات غير مقروءة' : 'لا توجد تحديثات جديدة حالياً'}
                  </p>
                  <p className="text-xs text-zinc-500">
                    ستظهر أحدث الحلقات والأفلام فور إضافتها هنا مباشرة
                  </p>
                </div>
              ) : (
                visibleList.map((n) => {
                  const isUnread = !readIds.has(n.id);
                  return (
                    <button
                      key={n.id}
                      type="button"
                      onClick={() => {
                        onMarkRead(n.id);
                        onClose();
                        onSelectEpisode({
                          id: n.id,
                          title: n.title,
                          url: n.url,
                          poster: n.poster || '',
                          type: 'episode',
                          episodeNumber: n.episodeNumber,
                        });
                      }}
                      className={`group w-full flex items-center gap-3 p-2.5 rounded-2xl text-right border transition-all cursor-pointer ${
                        isUnread
                          ? 'bg-[#FF2442]/[0.07] hover:bg-[#FF2442]/[0.13] border-[#FF2442]/28'
                          : 'bg-white/[0.02] hover:bg-white/[0.06] border-white/[0.05]'
                      }`}
                    >
                      {/* Thumbnail */}
                      <div className="relative w-14 h-20 rounded-xl overflow-hidden bg-zinc-900 border border-white/[0.08] shrink-0">
                        {n.poster ? (
                          <img
                            src={n.poster}
                            alt={n.title}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-zinc-600">
                            <Film className="w-5 h-5" />
                          </div>
                        )}
                        <span className="absolute inset-0 bg-black/35 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                          <Play className="w-5 h-5 text-white fill-white" />
                        </span>
                      </div>

                      {/* Text */}
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-[10.5px] font-bold text-[#ff8fa3]">
                            {isUnread && (
                              <span className="w-1.5 h-1.5 rounded-full bg-[#FF2442] shrink-0" />
                            )}
                            <span>
                              {n.episodeNumber ? `الحلقة ${n.episodeNumber}` : 'حلقة جديدة'}
                            </span>
                          </span>
                          <span className="text-[10px] font-mono-nums text-zinc-500 shrink-0">
                            {formatRelativeArabicTime(n.createdAt)}
                          </span>
                        </div>
                        <p className="text-[13px] font-bold text-white line-clamp-2 leading-snug group-hover:text-[#ffd6de] transition-colors">
                          {n.title}
                        </p>
                        <p className="text-[11px] text-zinc-400">
                          اضغط لفتح العمل وتشغيل الحلقة الآن
                        </p>
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            {/* Footer */}
            <div className="p-3.5 border-t border-white/[0.07]">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenAllEpisodes();
                }}
                className="w-full h-11 rounded-xl bg-[#FF2442] hover:bg-[#e11d3a] text-white text-xs font-extrabold flex items-center justify-center gap-2 cursor-pointer transition-colors"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>تصفح كل أحدث الحلقات</span>
              </button>
            </div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
