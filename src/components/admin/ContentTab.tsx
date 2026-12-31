import {EyeOff, Plus, RefreshCw, Search, Trash2, Users} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState} from 'react';
import type {AdminSnapshot, MediaType} from '../../types.ts';
import {type NotifyFn, safeReadJson} from './types.ts';

interface ActorEnrichStatusResponse {
  ok?: boolean;
  progress?: {
    running?: boolean;
    processedSeries?: number;
    totalSeries?: number;
    seriesEnriched?: number;
    photosResolved?: number;
    currentSeries?: string;
    lastMessage?: string;
  };
  stats?: {
    actorsCount?: number;
    photosCount?: number;
    actorsWithPhotos?: number;
    seriesWithCast?: number;
  };
}

interface ContentTabProps {
  snapshot: AdminSnapshot;
  onRefresh: () => Promise<void>;
  onCatalogMutated?: () => void;
  onNotify: NotifyFn;
}

const inputCls =
  'w-full h-10 px-3 rounded-lg bg-[#0c0508] border border-white/[0.1] focus:border-[#ff1f4b] focus:outline-none text-sm text-zinc-100 placeholder:text-zinc-600 transition-colors';

export function ContentTab({snapshot, onRefresh, onCatalogMutated, onNotify}: ContentTabProps) {
  const [query, setQuery] = useState('');
  const [curatedTitle, setCuratedTitle] = useState('');
  const [curatedUrl, setCuratedUrl] = useState('');
  const [curatedPoster, setCuratedPoster] = useState('');
  const [curatedType, setCuratedType] = useState<MediaType>('series');
  const [hideUrl, setHideUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [actorStatus, setActorStatus] = useState<ActorEnrichStatusResponse | null>(null);
  const [triggeringActors, setTriggeringActors] = useState(false);

  const loadActorStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/actors/status', {credentials: 'include'});
      const data = await safeReadJson<ActorEnrichStatusResponse>(res);
      if (res.ok && data?.ok) {
        setActorStatus(data);
      }
    } catch {
      // Non-fatal
    }
  }, []);

  useEffect(() => {
    void loadActorStatus();
  }, [loadActorStatus]);

  useEffect(() => {
    if (!actorStatus?.progress?.running) return;
    const timer = window.setInterval(() => {
      void loadActorStatus();
    }, 3000);
    return () => window.clearInterval(timer);
  }, [actorStatus?.progress?.running, loadActorStatus]);

  const handleTriggerActorEnrich = async (photosOnly: boolean) => {
    setTriggeringActors(true);
    try {
      const res = await fetch('/api/admin/actors/enrich', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        credentials: 'include',
        body: JSON.stringify({photosOnly, maxSeries: photosOnly ? 1 : 25}),
      });
      const data = await safeReadJson<ActorEnrichStatusResponse & {error?: string}>(res);
      if (!res.ok || !data?.ok) {
        onNotify('err', data?.error || 'تعذر بدء جلب صور الممثلين');
        return;
      }
      setActorStatus(data);
      onNotify(
        'ok',
        photosOnly
          ? 'بدأ جلب صور الممثلين الناقصة من Wikidata وWikipedia'
          : 'بدأ إثراء طاقم التمثيل وصور الممثلين في الخلفية',
      );
      window.setTimeout(() => void loadActorStatus(), 1500);
    } catch {
      onNotify('err', 'تعذر الاتصال بالخادم');
    } finally {
      setTriggeringActors(false);
    }
  };

  const q = query.trim().toLowerCase();
  const filteredCurated = useMemo(
    () =>
      snapshot.curatedOverrides.filter(
        (i) => !q || i.title.toLowerCase().includes(q) || i.url.toLowerCase().includes(q),
      ),
    [snapshot.curatedOverrides, q],
  );
  const filteredCustom = useMemo(
    () =>
      snapshot.customMedia.filter(
        (i) => !q || i.title.toLowerCase().includes(q) || (i.story || '').toLowerCase().includes(q),
      ),
    [snapshot.customMedia, q],
  );

  const handleAddCurated = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!curatedTitle.trim() || !curatedUrl.trim()) {
      onNotify('err', 'أدخل العنوان والرابط أولاً');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/admin/curated', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        credentials: 'include',
        body: JSON.stringify({
          title: curatedTitle.trim(),
          url: curatedUrl.trim(),
          poster: curatedPoster.trim(),
          type: curatedType,
        }),
      });
      const data = await safeReadJson<{ok?: boolean; error?: string}>(res);
      if (!res.ok || !data?.ok) {
        onNotify('err', data?.error || 'تعذر إضافة العمل للمختارات');
        return;
      }
      setCuratedTitle('');
      setCuratedUrl('');
      setCuratedPoster('');
      await onRefresh();
      onCatalogMutated?.();
      onNotify('ok', 'تم تثبيت العمل في المختارات');
    } catch {
      onNotify('err', 'حدث خطأ أثناء الاتصال بالخادم');
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveCurated = async (url: string) => {
    try {
      const res = await fetch(`/api/admin/curated?url=${encodeURIComponent(url)}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      const data = await safeReadJson<{ok?: boolean; error?: string}>(res);
      if (!res.ok || !data?.ok) {
        onNotify('err', data?.error || 'تعذر إزالة العمل من المختارات');
        return;
      }
      await onRefresh();
      onCatalogMutated?.();
      onNotify('ok', 'تمت إزالة العمل من المختارات');
    } catch {
      onNotify('err', 'تعذر حذف العنصر');
    }
  };

  const handleDeleteCustom = async (id: string) => {
    try {
      const res = await fetch(`/api/admin/custom-media/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      const data = await safeReadJson<{ok?: boolean; error?: string}>(res);
      if (!res.ok || !data?.ok) {
        onNotify('err', data?.error || 'تعذر حذف العمل الحصري');
        return;
      }
      await onRefresh();
      onCatalogMutated?.();
      onNotify('ok', 'تم حذف العمل الحصري');
    } catch {
      onNotify('err', 'تعذر حذف العمل الحصري');
    }
  };

  const handleToggleHidden = async (url: string, hidden: boolean) => {
    if (!url.trim()) return;
    try {
      const res = await fetch('/api/admin/hidden', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        credentials: 'include',
        body: JSON.stringify({url: url.trim(), hidden}),
      });
      const data = await safeReadJson<{ok?: boolean; error?: string}>(res);
      if (!res.ok || !data?.ok) {
        onNotify('err', data?.error || 'تعذر تحديث حالة الإخفاء');
        return;
      }
      setHideUrl('');
      await onRefresh();
      onCatalogMutated?.();
      onNotify('ok', hidden ? 'تم إخفاء الرابط من المنصة' : 'تمت إعادة إظهار الرابط');
    } catch {
      onNotify('err', 'تعذر تحديث حالة الإخفاء');
    }
  };

  return (
    <div className="space-y-6">
      {/* Actor Photos & Indexer */}
      <section className="rounded-xl bg-[#111118] border border-white/[0.07] p-5 space-y-4">
        {(() => {
          const totalActors = actorStatus?.stats?.actorsCount ?? 0;
          const withPhotos =
            actorStatus?.stats?.photosCount ?? actorStatus?.stats?.actorsWithPhotos ?? 0;
          const seriesWithCast = actorStatus?.stats?.seriesWithCast ?? 0;
          const coveragePct = totalActors > 0 ? Math.round((withPhotos / totalActors) * 100) : 0;
          const running = Boolean(actorStatus?.progress?.running);
          return (
            <>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/[0.06] pb-3">
                <div>
                  <h2 className="text-sm font-bold text-white flex items-center gap-2">
                    <Users className="w-4 h-4 text-[#ff1f4b]" />
                    فهرس وجلب صور الممثلين
                  </h2>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    جلب ودمج صور النجوم تلقائياً من Wikipedia (عربي/تركي/إنجليزي) وWikidata P18
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={running || triggeringActors}
                    onClick={() => void handleTriggerActorEnrich(true)}
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#ff1f4b] hover:bg-[#ff4d6d] disabled:opacity-50 text-[#060305] text-xs font-bold cursor-pointer whitespace-nowrap"
                  >
                    <Users className={`w-3.5 h-3.5 ${running ? 'animate-pulse' : ''}`} />
                    <span>{running ? 'جارٍ الجلب...' : 'جلب الصور الناقصة'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={running || triggeringActors}
                    onClick={() => void handleTriggerActorEnrich(false)}
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-white/[0.12] hover:bg-white/[0.06] disabled:opacity-50 text-zinc-100 text-xs font-semibold cursor-pointer whitespace-nowrap"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${running ? 'animate-spin' : ''}`} />
                    <span>إثراء الطاقم والصور</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="rounded-lg bg-[#0c0508] border border-white/[0.06] p-3 space-y-1">
                  <span className="text-zinc-500">إجمالي الممثلين</span>
                  <p className="text-lg font-bold text-white tabular-nums">{totalActors}</p>
                </div>
                <div className="rounded-lg bg-[#0c0508] border border-white/[0.06] p-3 space-y-1">
                  <span className="text-zinc-500">بصور حقيقية</span>
                  <p className="text-lg font-bold text-[#ff6b86] tabular-nums">{withPhotos}</p>
                </div>
                <div className="rounded-lg bg-[#0c0508] border border-white/[0.06] p-3 space-y-1">
                  <span className="text-zinc-500">نسبة التغطية</span>
                  <p className="text-lg font-bold text-emerald-400 tabular-nums">{coveragePct}%</p>
                </div>
                <div className="rounded-lg bg-[#0c0508] border border-white/[0.06] p-3 space-y-1">
                  <span className="text-zinc-500">أعمال بطاقم تمثيل</span>
                  <p className="text-lg font-bold text-zinc-100 tabular-nums">{seriesWithCast}</p>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="h-1.5 w-full rounded-full bg-white/[0.07] overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-l from-[#ff4d6d] to-[#e11d48] transition-all duration-500"
                    style={{width: `${Math.max(2, coveragePct)}%`}}
                  />
                </div>
                {actorStatus?.progress?.lastMessage && (
                  <p className="text-xs text-zinc-400">
                    {actorStatus.progress.lastMessage}
                    {actorStatus.progress.currentSeries
                      ? ` · ${actorStatus.progress.currentSeries}`
                      : ''}
                  </p>
                )}
              </div>
            </>
          );
        })()}
      </section>

      <div className="relative max-w-md">
        <Search className="w-4 h-4 text-zinc-500 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          placeholder="ابحث داخل المختارات والأعمال الحصرية..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className={`${inputCls} pr-9`}
        />
      </div>

      {/* Add Curated Pick */}
      <section className="rounded-xl bg-[#111118] border border-white/[0.07] p-5 space-y-4">
        <h2 className="text-sm font-bold text-white border-b border-white/[0.06] pb-3">
          تثبيت عمل في المختارات الرئيسية
        </h2>
        <form onSubmit={handleAddCurated} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3">
          <input
            type="text"
            placeholder="عنوان العمل"
            value={curatedTitle}
            onChange={(e) => setCuratedTitle(e.target.value)}
            className={inputCls}
          />
          <input
            type="url"
            dir="ltr"
            placeholder="https://... رابط الصفحة"
            value={curatedUrl}
            onChange={(e) => setCuratedUrl(e.target.value)}
            className={`${inputCls} font-mono text-xs`}
          />
          <input
            type="url"
            dir="ltr"
            placeholder="رابط البوستر (اختياري)"
            value={curatedPoster}
            onChange={(e) => setCuratedPoster(e.target.value)}
            className={`${inputCls} font-mono text-xs`}
          />
          <select
            value={curatedType}
            onChange={(e) => setCuratedType(e.target.value as MediaType)}
            className={inputCls}
          >
            <option value="series">مسلسل</option>
            <option value="episode">حلقة</option>
            <option value="movie">فيلم</option>
          </select>
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-lg bg-[#ff1f4b] hover:bg-[#ff4d6d] disabled:opacity-50 text-[#060305] text-xs font-bold transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>إضافة</span>
          </button>
        </form>

        <div className="overflow-x-auto pt-2">
          {filteredCurated.length === 0 ? (
            <p className="text-xs text-zinc-500 py-4 text-center">لا توجد أعمال مثبّتة حالياً.</p>
          ) : (
            <table className="w-full text-right text-xs">
              <thead>
                <tr className="border-b border-white/[0.06] text-zinc-400">
                  <th className="py-2 px-3 font-medium">العنوان</th>
                  <th className="py-2 px-3 font-medium">النوع</th>
                  <th className="py-2 px-3 font-medium text-left">إجراء</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.04]">
                {filteredCurated.map((item) => (
                  <tr key={item.url} className="hover:bg-white/[0.02]">
                    <td className="py-2.5 px-3 font-medium text-zinc-100">{item.title}</td>
                    <td className="py-2.5 px-3 text-zinc-400">
                      {item.type === 'movie' ? 'فيلم' : item.type === 'episode' ? 'حلقة' : 'مسلسل'}
                    </td>
                    <td className="py-2.5 px-3 text-left">
                      <button
                        type="button"
                        onClick={() => void handleRemoveCurated(item.url)}
                        aria-label={`حذف ${item.title}`}
                        className="inline-flex items-center gap-1 text-rose-400 hover:text-rose-300 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>إزالة</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {/* Exclusive Custom Media */}
      <section className="rounded-xl bg-[#111118] border border-white/[0.07] p-5 space-y-3">
        <div className="flex items-center justify-between border-b border-white/[0.06] pb-3">
          <h2 className="text-sm font-bold text-white">الأعمال الحصرية المضافة يدوياً</h2>
          <span className="text-xs text-zinc-500 tabular-nums">{filteredCustom.length}</span>
        </div>

        {filteredCustom.length === 0 ? (
          <p className="text-xs text-zinc-500 py-4 text-center">لا توجد أعمال حصرية مسجّلة.</p>
        ) : (
          <div className="divide-y divide-white/[0.05]">
            {filteredCustom.map((entry) => (
              <div
                key={entry.id}
                className="py-3 flex items-center justify-between gap-3 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-semibold text-zinc-100 truncate">{entry.title}</div>
                  <div className="text-zinc-500 mt-0.5">
                    {entry.type === 'movie' ? 'فيلم' : entry.type === 'episode' ? 'حلقة' : 'مسلسل'}{' '}
                    · {entry.episodes.length} حلقة · {entry.servers.length} سيرفر
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleDeleteCustom(entry.id)}
                  className="text-rose-400 hover:text-rose-300 inline-flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>حذف</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Hidden URLs */}
      <section className="rounded-xl bg-[#111118] border border-white/[0.07] p-5 space-y-4">
        <h2 className="text-sm font-bold text-white border-b border-white/[0.06] pb-3">
          الروابط المخفية من العرض العام
        </h2>
        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="url"
            dir="ltr"
            placeholder="https://... رابط لإخفائه"
            value={hideUrl}
            onChange={(e) => setHideUrl(e.target.value)}
            className={`${inputCls} font-mono text-xs flex-1`}
          />
          <button
            type="button"
            onClick={() => void handleToggleHidden(hideUrl, true)}
            className="inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-lg bg-white/[0.07] hover:bg-white/[0.12] text-zinc-100 text-xs font-semibold cursor-pointer shrink-0"
          >
            <EyeOff className="w-3.5 h-3.5" />
            <span>إخفاء الرابط</span>
          </button>
        </div>

        {snapshot.hiddenUrls.length > 0 && (
          <div className="divide-y divide-white/[0.05] text-xs">
            {snapshot.hiddenUrls.map((u) => (
              <div key={u} className="py-2 flex items-center justify-between gap-3">
                <span dir="ltr" className="font-mono text-zinc-400 truncate">
                  {u}
                </span>
                <button
                  type="button"
                  onClick={() => void handleToggleHidden(u, false)}
                  className="text-emerald-400 hover:text-emerald-300 shrink-0 cursor-pointer"
                >
                  إظهار
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
