import {
  Clapperboard,
  Database,
  Film,
  HardDrive,
  Layers,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Tv,
  Users,
} from 'lucide-react';
import {useCallback, useEffect, useState} from 'react';
import {type AdminDashboardPayload, type AdminSectionId, safeReadJson} from './types.ts';

interface OverviewTabProps {
  data: AdminDashboardPayload;
  busyAction: string | null;
  onForceSync: () => Promise<void>;
  onRunDedupe: () => Promise<void>;
  onResetCache: () => Promise<void>;
  onNavigate: (section: AdminSectionId) => void;
}

interface SectionCacheStatusResponse {
  ok: boolean;
  sections?: {
    syncing: boolean;
    currentSection: string;
    lastFullSyncAt: number | null;
    sectionsCached: number;
    totalUniqueSeries: number;
    totalUniqueMovies: number;
  };
  watermarks?: {
    scannedWorks: number;
    learnedHosts: number;
  };
}

export function OverviewTab({
  data,
  busyAction,
  onForceSync,
  onRunDedupe,
  onResetCache,
  onNavigate,
}: OverviewTabProps) {
  const {catalogSummary, visitorStats, system, automation, snapshot} = data;
  const [cacheStats, setCacheStats] = useState<SectionCacheStatusResponse | null>(null);
  const [syncingSections, setSyncingSections] = useState(false);

  const loadCacheStats = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/sections-cache/status', {credentials: 'include'});
      if (!res.ok) return;
      const json = await safeReadJson<SectionCacheStatusResponse>(res);
      if (json?.ok) setCacheStats(json);
    } catch {
      // ignore transient error
    }
  }, []);

  useEffect(() => {
    void loadCacheStats();
  }, [loadCacheStats]);

  const handleTriggerFullSectionsSync = async () => {
    setSyncingSections(true);
    try {
      await fetch('/api/admin/sections-cache/sync', {
        method: 'POST',
        credentials: 'include',
      });
      await new Promise((r) => setTimeout(r, 1200));
      await loadCacheStats();
    } finally {
      setSyncingSections(false);
    }
  };

  const metrics = [
    {label: 'أحدث الحلقات', value: catalogSummary.latestCount, icon: Clapperboard},
    {label: 'المسلسلات (شامل)', value: cacheStats?.sections?.totalUniqueSeries || catalogSummary.seriesCount, icon: Tv},
    {label: 'الأفلام (شامل)', value: cacheStats?.sections?.totalUniqueMovies || catalogSummary.moviesCount, icon: Film},
    {label: 'أقسام محفوظة', value: cacheStats?.sections?.sectionsCached ?? 16, icon: HardDrive},
    {label: 'إجمالي الزوار', value: visitorStats.totalVisitors, icon: Users},
    {label: 'عناصر الكاش', value: system.cacheEntries, icon: Database},
  ];

  const recentLogs = (automation?.logs || []).slice(0, 8);

  return (
    <div className="space-y-6">
      {/* Real KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3">
        {metrics.map((m) => {
          const Icon = m.icon;
          return (
            <div
              key={m.label}
              className="rounded-2xl bg-[#131118] border border-white/[0.08] p-4 flex flex-col gap-2 hover:border-[#FF2442]/35 transition-colors"
            >
              <div className="flex items-center justify-between text-zinc-400">
                <span className="text-[11px] font-semibold truncate">{m.label}</span>
                <Icon className="w-4 h-4 shrink-0 text-[#FF2442]" />
              </div>
              <div className="text-2xl font-extrabold text-white tabular-nums tracking-tight">
                {m.value.toLocaleString('en-US')}
              </div>
            </div>
          );
        })}
      </div>

      {/* Persistent Cache & Primary Source Status */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-2xl bg-[#131118] border border-[#FF2442]/25 p-5 flex flex-col justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-[#FF2442]">
              <HardDrive className="w-4 h-4" />
              <h2 className="text-sm font-bold text-white">الكاش الدائم لأقسام 3iskk.xyz</h2>
            </div>
            <p className="text-xs text-zinc-400 leading-relaxed">
              محفوظ على القرص بشكل غير هدّام: {cacheStats?.sections?.sectionsCached ?? 0} قسم ·{' '}
              {cacheStats?.sections?.totalUniqueSeries ?? 0} مسلسل ·{' '}
              {cacheStats?.sections?.totalUniqueMovies ?? 0} فيلم.
              {cacheStats?.sections?.syncing && cacheStats.sections.currentSection
                ? ` (جارٍ تحديث: ${cacheStats.sections.currentSection})`
                : ''}
            </p>
          </div>
          <button
            type="button"
            disabled={syncingSections || Boolean(cacheStats?.sections?.syncing)}
            onClick={() => void handleTriggerFullSectionsSync()}
            className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl bg-[#FF2442] hover:bg-[#ff4a65] disabled:opacity-50 text-white text-xs font-extrabold transition-colors cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncingSections || cacheStats?.sections?.syncing ? 'animate-spin' : ''}`} />
            <span>
              {syncingSections || cacheStats?.sections?.syncing
                ? 'جارٍ مزامنة جميع الأقسام...'
                : 'مزامنة جميع الأقسام الآن'}
            </span>
          </button>
        </div>

        <div className="rounded-2xl bg-[#131118] border border-[#F5B700]/25 p-5 flex flex-col justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-[#F5B700]">
              <ShieldCheck className="w-4 h-4" />
              <h2 className="text-sm font-bold text-white">شعار MEMI.VIP ومشغل Vidstack</h2>
            </div>
            <p className="text-xs text-zinc-400 leading-relaxed">
              شعار شفاف بدون إطار داخل مشغل Vidstack وفي شاشة الانترو السينمائية · أعمال مفحوصة:{' '}
              <span className="text-zinc-200 font-mono-nums">{cacheStats?.watermarks?.scannedWorks ?? 0}</span>.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('appearance')}
            className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.1] text-zinc-100 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-[#F5B700]" />
            <span>فتح إعدادات الشعار والانترو</span>
          </button>
        </div>
      </section>

      {/* Primary Quick Actions */}
      <section className="rounded-2xl bg-[#131118] border border-white/[0.08] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-white/[0.06] pb-3">
          <div>
            <h2 className="text-sm font-bold text-white">إجراءات سريعة</h2>
            <p className="text-xs text-zinc-400 mt-0.5 tabular-nums">
              إصدار المنصة #{system.platformRevision} · متصل الآن: {visitorStats.onlineNow} ·
              المختارات المثبّتة: {snapshot.curatedOverrides.length}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void onForceSync()}
            className="flex items-center justify-center gap-2 h-11 px-4 rounded-xl bg-[#FF2442] hover:bg-[#ff4a65] disabled:opacity-50 text-white text-sm font-extrabold transition-colors cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-4 h-4 ${busyAction === 'sync' ? 'animate-spin' : ''}`} />
            <span>تحديث الكتالوج الآن</span>
          </button>

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void onRunDedupe()}
            className="flex items-center justify-center gap-2 h-11 px-4 rounded-xl bg-white/[0.06] hover:bg-white/[0.11] disabled:opacity-50 text-zinc-100 text-sm font-medium border border-white/[0.08] transition-colors cursor-pointer whitespace-nowrap"
          >
            <Layers className="w-4 h-4 text-[#ff4d6d]" />
            <span>{busyAction === 'dedupe' ? 'جارٍ التنظيف...' : 'تنظيف المكررات'}</span>
          </button>

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void onResetCache()}
            className="flex items-center justify-center gap-2 h-11 px-4 rounded-xl bg-white/[0.06] hover:bg-white/[0.11] disabled:opacity-50 text-zinc-100 text-sm font-medium border border-white/[0.08] transition-colors cursor-pointer whitespace-nowrap"
          >
            <Trash2 className="w-4 h-4 text-zinc-300" />
            <span>{busyAction === 'reset' ? 'جارٍ التصفير...' : 'تفريغ الكاش'}</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('content')}
            className="flex items-center justify-center gap-2 h-11 px-4 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] text-zinc-200 text-sm font-medium border border-white/[0.08] transition-colors cursor-pointer whitespace-nowrap"
          >
            <Layers className="w-4 h-4 text-[#ff1f4b]" />
            <span>إدارة المختارات والمحتوى</span>
          </button>
        </div>
      </section>

      {/* Platform Summary Table */}
      <section className="rounded-2xl bg-[#12070c] border border-white/[0.08] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-white/[0.06] flex items-center justify-between">
          <h2 className="text-sm font-bold text-white">أحدث عمليات التحديث</h2>
          <span className="text-xs text-zinc-500 tabular-nums">{recentLogs.length} سجل</span>
        </div>

        {recentLogs.length === 0 ? (
          <div className="p-8 text-center text-sm text-zinc-400">
            لا توجد سجلات تحديث حديثة بعد. اضغط &quot;تحديث الكتالوج الآن&quot; لبدء أول دورة.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead>
                <tr className="border-b border-white/[0.06] text-zinc-400">
                  <th className="py-2.5 px-5 font-medium">المهمة</th>
                  <th className="py-2.5 px-4 font-medium">الحالة</th>
                  <th className="py-2.5 px-4 font-medium">الملخص</th>
                  <th className="py-2.5 px-5 font-medium text-left">المدة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.04]">
                {recentLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-white/[0.02] transition-colors">
                    <td className="py-2.5 px-5 font-mono text-zinc-300 whitespace-nowrap">
                      {log.jobId}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <span
                        className={
                          log.status === 'error'
                            ? 'text-rose-400 font-medium'
                            : log.status === 'warn'
                              ? 'text-amber-400 font-medium'
                              : 'text-emerald-400 font-medium'
                        }
                      >
                        {log.status === 'error' ? 'خطأ' : log.status === 'warn' ? 'تنبيه' : 'مكتمل'}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-zinc-300 max-w-md truncate">{log.summary}</td>
                    <td className="py-2.5 px-5 text-zinc-400 font-mono tabular-nums text-left whitespace-nowrap">
                      {log.durationMs}ms
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
