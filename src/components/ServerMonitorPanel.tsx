import {useCallback, useEffect, useState} from 'react';
import {Activity, AlertTriangle, CheckCircle2, RefreshCw, ShieldCheck, XCircle} from 'lucide-react';

interface MonitoredServerRow {
  id: string;
  host: string;
  name: string;
  label: string;
  mode: 'hls' | 'mp4' | 'iframe';
  sourceKind: 'builtin' | 'discovered' | 'admin';
  status: 'healthy' | 'degraded' | 'offline';
  latencyMs: number;
  uptimePercent: number;
  checksTotal: number;
  checksPassed: number;
  adBlockedCount: number;
  adFree: boolean;
  lastCheckedAt: number;
  firstSeenAt: number;
}

interface MonitorSnapshot {
  ok: boolean;
  running: boolean;
  lastSweepAt: number;
  summary: {
    total: number;
    healthy: number;
    degraded: number;
    offline: number;
    discoveredCount: number;
    totalAdsBlocked: number;
  };
  servers: MonitoredServerRow[];
}

export function ServerMonitorPanel({
  onToast,
}: {
  onToast?: (kind: 'ok' | 'err', message: string) => void;
}) {
  const [snapshot, setSnapshot] = useState<MonitorSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [sweeping, setSweeping] = useState(false);

  const loadSnapshot = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/server-monitor', {credentials: 'include'});
      if (!res.ok) return;
      const data: MonitorSnapshot = await res.json();
      if (data?.ok) setSnapshot(data);
    } catch {
      // Ignore transient network errors during poll
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSnapshot();
    const timer = window.setInterval(() => void loadSnapshot(), 25_000);
    return () => window.clearInterval(timer);
  }, [loadSnapshot]);

  const handleRunSweep = async () => {
    setSweeping(true);
    try {
      const res = await fetch('/api/admin/server-monitor/run', {
        method: 'POST',
        credentials: 'include',
      });
      const data = await res.json();
      if (data?.ok) {
        await loadSnapshot();
        onToast?.(
          'ok',
          `تم فحص السيرفرات: ${data.healthy ?? 0} شغّال · ${data.degraded ?? 0} بطيء · ${data.offline ?? 0} متوقف`,
        );
      } else {
        onToast?.('err', data?.error || 'تعذر تشغيل الفحص التلقائي');
      }
    } catch {
      onToast?.('err', 'تعذر الاتصال بخدمة مراقبة السيرفرات');
    } finally {
      setSweeping(false);
    }
  };

  const summary = snapshot?.summary || {
    total: 0,
    healthy: 0,
    degraded: 0,
    offline: 0,
    discoveredCount: 0,
    totalAdsBlocked: 0,
  };

  return (
    <div className="rounded-2xl bg-[#110B0E] border border-white/[0.07] p-5 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] pb-4">
        <div className="space-y-1">
          <h2 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
            <Activity className="w-4 h-4 text-[#ff1f4b]" />
            <span>المراقبة التلقائية واكتشاف السيرفرات الجديدة</span>
          </h2>
          <p className="text-xs text-zinc-400">
            يُفحص كل سيرفر تلقائياً، تُستبعد السيرفرات المتوقفة، وتُحجب الإعلانات من أي سيرفر جديد قبل دمجه.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void handleRunSweep()}
          disabled={sweeping || Boolean(snapshot?.running)}
          className="inline-flex items-center gap-2 min-h-[42px] px-4 rounded-xl bg-[#ff1f4b] hover:bg-[#ff3b61] text-white text-xs sm:text-sm font-extrabold cursor-pointer disabled:opacity-55 transition-colors"
        >
          <RefreshCw className={`w-4 h-4 ${sweeping || snapshot?.running ? 'animate-spin' : ''}`} />
          <span>{sweeping || snapshot?.running ? 'جاري الفحص...' : 'فحص جميع السيرفرات الآن'}</span>
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        {[
          {label: 'إجمالي السيرفرات', value: summary.total, cls: 'text-white'},
          {label: 'شغّال', value: summary.healthy, cls: 'text-emerald-400'},
          {label: 'بطيء', value: summary.degraded, cls: 'text-[#F5C542]'},
          {label: 'متوقف', value: summary.offline, cls: 'text-rose-400'},
          {label: 'مكتشف تلقائياً', value: summary.discoveredCount, cls: 'text-sky-300'},
          {label: 'إعلانات محجوبة', value: summary.totalAdsBlocked, cls: 'text-amber-300'},
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="rounded-xl bg-[#060305] border border-white/[0.06] p-3 text-center space-y-1"
          >
            <p className={`text-xl font-extrabold font-mono-nums ${kpi.cls}`}>{kpi.value}</p>
            <p className="text-[11px] text-zinc-400 leading-tight">{kpi.label}</p>
          </div>
        ))}
      </div>

      {/* Registry Table */}
      {loading ? (
        <div className="py-10 text-center text-xs text-zinc-400">جاري تحميل حالة السيرفرات...</div>
      ) : !snapshot || snapshot.servers.length === 0 ? (
        <div className="py-8 text-center text-xs text-zinc-400">
          لم يُسجَّل أي سيرفر بعد — اضغط على «فحص جميع السيرفرات الآن» أو شغّل أي عمل ليتم الرصد تلقائياً.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-white/[0.07]">
          <table className="w-full text-right text-xs">
            <thead className="bg-[#060305] text-zinc-400 border-b border-white/[0.07]">
              <tr>
                <th className="py-2.5 px-3 font-bold">السيرفر</th>
                <th className="py-2.5 px-3 font-bold">الصيغة</th>
                <th className="py-2.5 px-3 font-bold">الحالة</th>
                <th className="py-2.5 px-3 font-bold">الاستجابة</th>
                <th className="py-2.5 px-3 font-bold">الجاهزية</th>
                <th className="py-2.5 px-3 font-bold">الحماية</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05] bg-[#0B0709]">
              {snapshot.servers.map((srv) => {
                const isHealthy = srv.status === 'healthy';
                const isDegraded = srv.status === 'degraded';
                return (
                  <tr key={srv.id} className="hover:bg-white/[0.025] transition-colors">
                    <td className="py-2.5 px-3">
                      <p className="font-bold text-white truncate max-w-[200px]">
                        {srv.label || srv.name}
                      </p>
                      <p className="text-[10px] text-zinc-500">
                        {srv.sourceKind === 'discovered'
                          ? 'مكتشف تلقائياً'
                          : srv.sourceKind === 'admin'
                            ? 'مضاف من الإدارة'
                            : 'أساسي'}
                      </p>
                    </td>
                    <td className="py-2.5 px-3 font-mono uppercase text-zinc-300">
                      {srv.mode}
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`inline-flex items-center gap-1 font-bold ${
                          isHealthy
                            ? 'text-emerald-400'
                            : isDegraded
                              ? 'text-[#F5C542]'
                              : 'text-rose-400'
                        }`}
                      >
                        {isHealthy ? (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        ) : isDegraded ? (
                          <AlertTriangle className="w-3.5 h-3.5" />
                        ) : (
                          <XCircle className="w-3.5 h-3.5" />
                        )}
                        <span>{isHealthy ? 'شغّال' : isDegraded ? 'بطيء' : 'متوقف'}</span>
                      </span>
                    </td>
                    <td className="py-2.5 px-3 font-mono-nums text-zinc-200">
                      {srv.latencyMs > 0 ? `${srv.latencyMs}ms` : '—'}
                    </td>
                    <td className="py-2.5 px-3 font-mono-nums text-zinc-200">
                      {srv.uptimePercent}%
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`inline-flex items-center gap-1 font-semibold ${
                          srv.adFree ? 'text-emerald-300' : 'text-rose-300'
                        }`}
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                        <span>{srv.adFree ? 'خالي من الإعلانات' : 'تم الحجب'}</span>
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
