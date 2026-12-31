import {RefreshCw, Wifi, WifiOff} from 'lucide-react';
import {useEffect, useRef, useState} from 'react';
import {useOnlineStatus} from '../hooks/usePWAInstall.ts';

interface OfflineIndicatorProps {
  updateAvailable?: boolean;
  onApplyUpdate?: () => void;
}

export function OfflineIndicator({updateAvailable = false, onApplyUpdate}: OfflineIndicatorProps) {
  const isOnline = useOnlineStatus();
  const prevOnlineRef = useRef(isOnline);
  const [reconnectedToast, setReconnectedToast] = useState(false);

  useEffect(() => {
    if (!prevOnlineRef.current && isOnline) {
      setReconnectedToast(true);
      const t = window.setTimeout(() => setReconnectedToast(false), 3800);
      prevOnlineRef.current = isOnline;
      return () => window.clearTimeout(t);
    }
    prevOnlineRef.current = isOnline;
  }, [isOnline]);

  if (!isOnline) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="fixed bottom-[calc(4.9rem+env(safe-area-inset-bottom))] md:bottom-5 right-4 z-[95] flex items-center gap-2 rounded-xl bg-amber-600/95 backdrop-blur-md border border-amber-300/30 px-3.5 py-2 text-xs font-bold text-white shadow-xl"
      >
        <WifiOff className="w-4 h-4 shrink-0" />
        <span>وضع عدم الاتصال — يتم العرض من الكاش المحلي</span>
      </div>
    );
  }

  if (reconnectedToast) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="fixed bottom-[calc(4.9rem+env(safe-area-inset-bottom))] md:bottom-5 right-4 z-[95] flex items-center gap-2 rounded-xl bg-emerald-600/95 backdrop-blur-md border border-emerald-300/30 px-3.5 py-2 text-xs font-bold text-white shadow-xl"
      >
        <Wifi className="w-4 h-4 shrink-0" />
        <span>عاد الاتصال — جارٍ التحديث التلقائي للبيانات</span>
      </div>
    );
  }

  if (updateAvailable) {
    return (
      <button
        type="button"
        onClick={onApplyUpdate}
        className="fixed bottom-[calc(4.9rem+env(safe-area-inset-bottom))] md:bottom-5 right-4 z-[95] flex items-center gap-2 rounded-xl bg-[#ff1f4b] hover:bg-[#ff4d6d] border border-white/20 px-3.5 py-2 text-xs font-extrabold text-[#060305] shadow-xl transition-colors cursor-pointer"
      >
        <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
        <span>يتوفر تحديث جديد — اضغط للتطبيق الآن</span>
      </button>
    );
  }

  return null;
}
