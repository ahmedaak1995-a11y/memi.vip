import {
  CheckCircle2,
  LifeBuoy,
  MessageSquare,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import {useCallback, useEffect, useState} from 'react';
import type {MediaComment, SupportTicket} from '../../types.ts';
import {type NotifyFn, safeReadJson} from './types.ts';

interface CommunitySupportTabProps {
  onNotify: NotifyFn;
}

const CATEGORY_LABELS: Record<SupportTicket['category'], string> = {
  playback: 'مشكلة تشغيل',
  request: 'طلب عمل',
  technical: 'دعم فني',
  general: 'عام',
};

export function CommunitySupportTab({onNotify}: CommunitySupportTabProps) {
  const [comments, setComments] = useState<MediaComment[]>([]);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeSub, setActiveSub] = useState<'comments' | 'tickets'>('comments');

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [cRes, tRes] = await Promise.all([
        fetch('/api/admin/community/comments', {credentials: 'include'}),
        fetch('/api/admin/support', {credentials: 'include'}),
      ]);
      if (cRes.ok) {
        const cData = await safeReadJson<{ok?: boolean; comments?: MediaComment[]}>(cRes);
        if (cData?.ok && Array.isArray(cData.comments)) setComments(cData.comments);
      }
      if (tRes.ok) {
        const tData = await safeReadJson<{ok?: boolean; tickets?: SupportTicket[]}>(tRes);
        if (tData?.ok && Array.isArray(tData.tickets)) setTickets(tData.tickets);
      }
    } catch {
      onNotify('err', 'تعذر تحميل التعليقات وتذاكر الدعم');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const deleteComment = async (id: string) => {
    try {
      const res = await fetch(`/api/admin/community/comments/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (!res.ok) {
        onNotify('err', 'تعذر حذف التعليق');
        return;
      }
      setComments((prev) => prev.filter((c) => c.id !== id));
      onNotify('ok', 'تم حذف التعليق');
    } catch {
      onNotify('err', 'حدث خطأ أثناء الحذف');
    }
  };

  const toggleTicketStatus = async (ticket: SupportTicket) => {
    const nextStatus = ticket.status === 'resolved' ? 'open' : 'resolved';
    try {
      const res = await fetch(`/api/admin/support/${encodeURIComponent(ticket.id)}`, {
        method: 'PATCH',
        headers: {'Content-Type': 'application/json'},
        credentials: 'include',
        body: JSON.stringify({status: nextStatus}),
      });
      if (!res.ok) {
        onNotify('err', 'تعذر تحديث حالة التذكرة');
        return;
      }
      setTickets((prev) =>
        prev.map((t) => (t.id === ticket.id ? {...t, status: nextStatus} : t)),
      );
      onNotify('ok', nextStatus === 'resolved' ? 'تم إغلاق التذكرة' : 'تم إعادة فتح التذكرة');
    } catch {
      onNotify('err', 'حدث خطأ أثناء تحديث التذكرة');
    }
  };

  const deleteTicket = async (id: string) => {
    try {
      const res = await fetch(`/api/admin/support/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (!res.ok) {
        onNotify('err', 'تعذر حذف التذكرة');
        return;
      }
      setTickets((prev) => prev.filter((t) => t.id !== id));
      onNotify('ok', 'تم حذف التذكرة');
    } catch {
      onNotify('err', 'حدث خطأ أثناء الحذف');
    }
  };

  const formatDate = (ts: number) =>
    new Date(ts).toLocaleDateString('ar-EG', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });

  return (
    <section className="rounded-xl bg-[#111118] border border-white/[0.07] p-5 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/[0.06] pb-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveSub('comments')}
            className={`h-9 px-3.5 rounded-lg text-xs font-semibold flex items-center gap-2 whitespace-nowrap transition-colors ${
              activeSub === 'comments'
                ? 'bg-[#ff1f4b] text-white font-bold'
                : 'text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            التعليقات
            <span className="tabular-nums opacity-80">({comments.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveSub('tickets')}
            className={`h-9 px-3.5 rounded-lg text-xs font-semibold flex items-center gap-2 whitespace-nowrap transition-colors ${
              activeSub === 'tickets'
                ? 'bg-[#ff1f4b] text-white font-bold'
                : 'text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200'
            }`}
          >
            <LifeBuoy className="w-3.5 h-3.5" />
            الدعم الفني
            <span className="tabular-nums opacity-80">({tickets.length})</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => void loadAll()}
          disabled={loading}
          className="h-9 px-3.5 rounded-lg border border-white/[0.1] hover:bg-white/[0.04] text-xs font-medium text-zinc-200 flex items-center justify-center gap-2 whitespace-nowrap"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          تحديث
        </button>
      </div>

      {loading ? (
        <div className="py-12 text-center text-sm text-zinc-500">جارٍ التحميل...</div>
      ) : activeSub === 'comments' ? (
        comments.length === 0 ? (
          <div className="py-12 text-center text-xs text-zinc-500 border border-dashed border-white/[0.08] rounded-lg">
            لا توجد تعليقات مسجلة حالياً.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-sm border-collapse">
              <thead>
                <tr className="border-b border-white/[0.07] text-xs text-zinc-400">
                  <th className="py-2.5 px-3 font-medium">الكاتب</th>
                  <th className="py-2.5 px-3 font-medium">التعليق</th>
                  <th className="py-2.5 px-3 font-medium whitespace-nowrap">العمل</th>
                  <th className="py-2.5 px-3 font-medium whitespace-nowrap">التاريخ</th>
                  <th className="py-2.5 px-3 font-medium text-left">إجراء</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {comments.map((c) => (
                  <tr key={c.id} className="hover:bg-white/[0.02]">
                    <td className="py-3 px-3 text-zinc-100 font-medium whitespace-nowrap">
                      {c.authorName}
                    </td>
                    <td className="py-3 px-3 text-zinc-300 max-w-md">{c.text}</td>
                    <td className="py-3 px-3 text-zinc-400 text-xs max-w-[180px] truncate">
                      {c.targetTitle || c.targetKey}
                    </td>
                    <td className="py-3 px-3 text-zinc-500 text-xs whitespace-nowrap tabular-nums">
                      {formatDate(c.createdAt)}
                    </td>
                    <td className="py-3 px-3 text-left whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => void deleteComment(c.id)}
                        className="p-1.5 rounded-lg text-zinc-500 hover:text-red-400 hover:bg-red-500/10"
                        aria-label="حذف التعليق"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : tickets.length === 0 ? (
        <div className="py-12 text-center text-xs text-zinc-500 border border-dashed border-white/[0.08] rounded-lg">
          لا توجد تذاكر دعم فني حالياً.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-right text-sm border-collapse">
            <thead>
              <tr className="border-b border-white/[0.07] text-xs text-zinc-400">
                <th className="py-2.5 px-3 font-medium">المرسل</th>
                <th className="py-2.5 px-3 font-medium">التصنيف</th>
                <th className="py-2.5 px-3 font-medium">الرسالة</th>
                <th className="py-2.5 px-3 font-medium whitespace-nowrap">الحالة</th>
                <th className="py-2.5 px-3 font-medium text-left">إجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05]">
              {tickets.map((t) => (
                <tr key={t.id} className="hover:bg-white/[0.02]">
                  <td className="py-3 px-3 whitespace-nowrap">
                    <div className="text-zinc-100 font-medium">{t.name}</div>
                    <div className="text-xs text-zinc-500" dir="ltr">
                      {t.contact}
                    </div>
                  </td>
                  <td className="py-3 px-3 text-xs text-zinc-300 whitespace-nowrap">
                    {CATEGORY_LABELS[t.category] || t.category}
                  </td>
                  <td className="py-3 px-3 text-zinc-300 max-w-md">{t.message}</td>
                  <td className="py-3 px-3 text-xs whitespace-nowrap">
                    <span
                      className={
                        t.status === 'resolved' ? 'text-emerald-400' : 'text-amber-400'
                      }
                    >
                      {t.status === 'resolved' ? 'مغلقة' : 'مفتوحة'}
                    </span>
                  </td>
                  <td className="py-3 px-3 text-left whitespace-nowrap">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void toggleTicketStatus(t)}
                        className="p-1.5 rounded-lg text-zinc-400 hover:text-emerald-400 hover:bg-emerald-500/10"
                        aria-label={t.status === 'resolved' ? 'إعادة فتح' : 'تم الحل'}
                        title={t.status === 'resolved' ? 'إعادة فتح' : 'تحديد كمغلقة'}
                      >
                        <CheckCircle2 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void deleteTicket(t.id)}
                        className="p-1.5 rounded-lg text-zinc-500 hover:text-red-400 hover:bg-red-500/10"
                        aria-label="حذف التذكرة"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
