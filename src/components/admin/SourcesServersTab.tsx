import {
  ArrowDown,
  ArrowUp,
  Database,
  Filter,
  Globe,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {useCallback, useEffect, useState} from 'react';
import type {
  ExternalSourceConfig,
  ExternalSourceSection,
  SiteSettings,
} from '../../types.ts';
import {ServerMonitorPanel} from '../ServerMonitorPanel.tsx';
import {type NotifyFn, safeReadJson} from './types.ts';

interface ThreeiskEnrichStatus {
  running: boolean;
  totalDiscovered?: number;
  enriched?: number;
  failed?: number;
  skipped?: number;
  lastRunAt?: number | null;
  lastCompletedAt?: number | null;
  lastItem?: string;
  error?: string | null;
}

interface SourcesServersTabProps {
  externalSources: ExternalSourceConfig[];
  settings: SiteSettings;
  savingSettings: boolean;
  onChangeSettings: (next: SiteSettings) => void;
  onSaveSettings: (override?: SiteSettings) => Promise<void>;
  onRefresh: () => Promise<void>;
  onCatalogMutated?: () => void;
  onNotify: NotifyFn;
}

const inputCls =
  'w-full h-10 px-3 rounded-lg bg-[#0A090C] border border-white/[0.1] focus:border-[#FF2442] focus:outline-none text-sm text-zinc-100 placeholder:text-zinc-600 transition-colors';

export function SourcesServersTab({
  externalSources,
  settings,
  savingSettings,
  onChangeSettings,
  onSaveSettings,
  onRefresh,
  onCatalogMutated,
  onNotify,
}: SourcesServersTabProps) {
  const [enrichStatus, setEnrichStatus] = useState<ThreeiskEnrichStatus | null>(null);
  const [enrichBusy, setEnrichBusy] = useState(false);
  const [enrichForce, setEnrichForce] = useState(false);

  const loadEnrichStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/3iskk-enrich/status', {credentials: 'include'});
      if (!res.ok) return;
      const json = await safeReadJson<{ok?: boolean; status?: ThreeiskEnrichStatus} & ThreeiskEnrichStatus>(res);
      if (json?.status) setEnrichStatus(json.status);
      else if (json && typeof json.running === 'boolean') setEnrichStatus(json);
    } catch {
      // ignore transient error
    }
  }, []);

  useEffect(() => {
    void loadEnrichStatus();
    const t = window.setInterval(() => {
      void loadEnrichStatus();
    }, 6000);
    return () => window.clearInterval(t);
  }, [loadEnrichStatus]);

  const handleRunEnrich = async () => {
    setEnrichBusy(true);
    try {
      const res = await fetch('/api/admin/3iskk-enrich/run', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        credentials: 'include',
        body: JSON.stringify({force: enrichForce, maxItems: 60, workers: 4}),
      });
      const json = await safeReadJson<{ok?: boolean; error?: string; message?: string}>(res);
      if (!res.ok || !json?.ok) {
        onNotify('err', json?.error || 'تعذر تشغيل سكربت جلب البيانات من 3iskk.xyz');
        return;
      }
      onNotify('ok', json.message || 'بدأ جلب الوصف والتقييم والطاقم لكل الأعمال من 3iskk.xyz');
      await loadEnrichStatus();
    } catch {
      onNotify('err', 'تعذر الاتصال بالخادم');
    } finally {
      setEnrichBusy(false);
    }
  };
  const [inspectUrl, setInspectUrl] = useState('');
  const [inspecting, setInspecting] = useState(false);
  const [inspectedName, setInspectedName] = useState('');
  const [inspectedSections, setInspectedSections] = useState<ExternalSourceSection[]>([]);
  const [addingSource, setAddingSource] = useState(false);
  const [busyDedupe, setBusyDedupe] = useState(false);
  const [serverDraft, setServerDraft] = useState('');

  const handleInspect = async (e: React.FormEvent) => {
    e.preventDefault();
    const url = inspectUrl.trim();
    if (!url) {
      onNotify('err', 'أدخل رابط المصدر الخارجي أولاً');
      return;
    }
    setInspecting(true);
    try {
      const res = await fetch('/api/admin/sources/inspect', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        credentials: 'include',
        body: JSON.stringify({baseUrl: url}),
      });
      const data = await safeReadJson<{
        ok?: boolean;
        error?: string;
        name?: string;
        sections?: ExternalSourceSection[];
      }>(res);
      if (!res.ok || !data?.ok) {
        onNotify('err', data?.error || 'تعذر فحص الموقع الخارجي');
        return;
      }
      setInspectedName(data.name || new URL(url).hostname);
      setInspectedSections(Array.isArray(data.sections) ? data.sections : []);
      onNotify('ok', `تم اكتشاف ${data.sections?.length || 0} قسم`);
    } catch {
      onNotify('err', 'تعذر الاتصال بالخادم أثناء الفحص');
    } finally {
      setInspecting(false);
    }
  };

  const handleSaveSource = async () => {
    const url = inspectUrl.trim();
    if (!url) return;
    setAddingSource(true);
    try {
      const res = await fetch('/api/admin/sources', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        credentials: 'include',
        body: JSON.stringify({
          name: inspectedName.trim() || url,
          baseUrl: url,
          enabled: true,
          autoSync: true,
          sections: inspectedSections,
          syncNow: true,
        }),
      });
      const data = await safeReadJson<{ok?: boolean; error?: string}>(res);
      if (!res.ok || !data?.ok) {
        onNotify('err', data?.error || 'تعذر حفظ المصدر');
        return;
      }
      setInspectUrl('');
      setInspectedName('');
      setInspectedSections([]);
      await onRefresh();
      onCatalogMutated?.();
      onNotify('ok', 'تم حفظ المصدر الخارجي ومزامنته');
    } catch {
      onNotify('err', 'حدث خطأ أثناء حفظ المصدر');
    } finally {
      setAddingSource(false);
    }
  };

  const handleDeleteSource = async (id: string) => {
    try {
      const res = await fetch(`/api/admin/sources/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (!res.ok) {
        onNotify('err', 'تعذر حذف المصدر');
        return;
      }
      await onRefresh();
      onCatalogMutated?.();
      onNotify('ok', 'تم حذف المصدر الخارجي');
    } catch {
      onNotify('err', 'حدث خطأ أثناء الحذف');
    }
  };

  const handleToggleSection = (idx: number) => {
    setInspectedSections((prev) =>
      prev.map((s, i) => (i === idx ? {...s, enabled: !s.enabled} : s)),
    );
  };

  const handleDedupe = async () => {
    setBusyDedupe(true);
    try {
      const res = await fetch('/api/admin/dedupe/run', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        credentials: 'include',
        body: JSON.stringify({dryRun: false}),
      });
      const data = await safeReadJson<{
        ok?: boolean;
        error?: string;
        report?: {totalRemoved?: number};
      }>(res);
      if (!res.ok || !data?.ok) {
        onNotify('err', data?.error || 'تعذر تنظيف التكرارات');
        return;
      }
      const removed = data.report?.totalRemoved ?? 0;
      await onRefresh();
      onCatalogMutated?.();
      onNotify('ok', `تم تنظيف الكتالوج وحذف ${removed} عنصر مكرر`);
    } catch {
      onNotify('err', 'تعذر الاتصال بالخادم');
    } finally {
      setBusyDedupe(false);
    }
  };

  const serverOrder = settings.serverOrder || [];
  const disabledServers = settings.disabledServers || [];

  const moveServer = (idx: number, dir: -1 | 1) => {
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= serverOrder.length) return;
    const copy = [...serverOrder];
    const [moved] = copy.splice(idx, 1);
    copy.splice(nextIdx, 0, moved);
    onChangeSettings({...settings, serverOrder: copy});
  };

  const toggleServerDisabled = (name: string) => {
    const exists = disabledServers.includes(name);
    const next = exists
      ? disabledServers.filter((s) => s !== name)
      : [...disabledServers, name];
    onChangeSettings({...settings, disabledServers: next});
  };

  const addServerToOrder = () => {
    const val = serverDraft.trim();
    if (!val || serverOrder.includes(val)) return;
    onChangeSettings({...settings, serverOrder: [...serverOrder, val]});
    setServerDraft('');
  };

  const removeServerFromOrder = (name: string) => {
    onChangeSettings({
      ...settings,
      serverOrder: serverOrder.filter((s) => s !== name),
      disabledServers: disabledServers.filter((s) => s !== name),
    });
  };

  const enrichDiscovered = enrichStatus?.totalDiscovered ?? 0;
  const enrichDone = (enrichStatus?.enriched ?? 0) + (enrichStatus?.skipped ?? 0);
  const enrichPct = enrichDiscovered > 0 ? Math.min(100, Math.round((enrichDone / enrichDiscovered) * 100)) : 0;

  return (
    <div className="space-y-6">
      {/* Primary Source 3iskk.xyz Full Metadata Enricher */}
      <section className="rounded-2xl bg-[#131118] border border-[#FF2442]/30 p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-white/[0.06] pb-3.5">
          <div>
            <h2 className="text-sm font-extrabold text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#F5B700]" />
              المصدر الرئيسي (3iskk.xyz / 3isko.com) · جلب البيانات الكاملة
            </h2>
            <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
              يجلب القصة، سنة الإنتاج، التقييم، التصنيفات، والطاقم مباشرة من صفحة كل عمل على المصدر الرئيسي.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <label className="inline-flex items-center gap-1.5 text-xs text-zinc-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={enrichForce}
                onChange={(e) => setEnrichForce(e.target.checked)}
                className="accent-[#FF2442] w-3.5 h-3.5"
              />
              <span>إعادة جلب الكل</span>
            </label>
            <button
              type="button"
              disabled={enrichBusy || Boolean(enrichStatus?.running)}
              onClick={() => void handleRunEnrich()}
              className="h-9 px-4 rounded-xl bg-[#FF2442] hover:bg-[#ff4a65] text-white font-extrabold text-xs inline-flex items-center justify-center gap-2 whitespace-nowrap disabled:opacity-50 cursor-pointer transition-colors"
            >
              <Database className={`w-3.5 h-3.5 ${enrichBusy || enrichStatus?.running ? 'animate-spin' : ''}`} />
              <span>{enrichStatus?.running ? 'جارٍ الجلب الآن...' : 'تشغيل سكربت الإثراء'}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            {label: 'أعمال مكتشفة', value: enrichStatus?.totalDiscovered ?? 0, tone: 'text-white'},
            {label: 'تم إثراؤها', value: enrichStatus?.enriched ?? 0, tone: 'text-emerald-400'},
            {label: 'تم تجاوزها', value: enrichStatus?.skipped ?? 0, tone: 'text-zinc-300'},
            {label: 'أخطاء', value: enrichStatus?.failed ?? 0, tone: (enrichStatus?.failed ?? 0) > 0 ? 'text-[#FF2442]' : 'text-zinc-400'},
          ].map((stat) => (
            <div key={stat.label} className="rounded-xl bg-[#0A090C] border border-white/[0.06] p-3">
              <div className="text-[11px] text-zinc-400">{stat.label}</div>
              <div className={`text-lg font-extrabold font-mono-nums mt-0.5 ${stat.tone}`}>
                {stat.value.toLocaleString('en-US')}
              </div>
            </div>
          ))}
        </div>

        {enrichDiscovered > 0 && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-zinc-400">
              <span>{enrichStatus?.lastItem ? `آخر عمل: ${enrichStatus.lastItem}` : 'نسبة التقدم'}</span>
              <span className="font-mono-nums text-[#F5B700] font-bold">{enrichPct}%</span>
            </div>
            <div className="h-2 rounded-full bg-white/[0.08] overflow-hidden">
              <div
                className="h-full bg-gradient-to-l from-[#F5B700] via-[#FF2442] to-[#be123c] transition-all duration-500"
                style={{width: `${enrichPct}%`}}
              />
            </div>
          </div>
        )}
      </section>

      {/* External Sources */}
      <section className="rounded-2xl bg-[#131118] border border-white/[0.07] p-5 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-white/[0.06] pb-3">
          <div>
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <Globe className="w-4 h-4 text-[#ff1f4b]" />
              المصادر الخارجية
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5 tabular-nums">
              مصادر مرتبطة حالياً: {externalSources.length}
            </p>
          </div>
          <button
            type="button"
            disabled={busyDedupe}
            onClick={() => void handleDedupe()}
            className="h-9 px-3.5 rounded-lg border border-white/[0.1] hover:bg-white/[0.04] text-xs font-semibold text-zinc-200 flex items-center justify-center gap-2 whitespace-nowrap disabled:opacity-50"
          >
            <Filter className={`w-3.5 h-3.5 ${busyDedupe ? 'animate-pulse' : ''}`} />
            تنظيف التكرارات
          </button>
        </div>

        <form onSubmit={handleInspect} className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="url"
            dir="ltr"
            value={inspectUrl}
            onChange={(e) => setInspectUrl(e.target.value)}
            placeholder="https://example.com"
            className={inputCls}
          />
          <button
            type="submit"
            disabled={inspecting}
            className="h-10 px-4 rounded-lg bg-[#ff1f4b] hover:bg-[#ff3b61] text-white font-bold text-sm flex items-center justify-center gap-2 whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            {inspecting ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : (
              <Search className="w-4 h-4" />
            )}
            فحص الرابط
          </button>
        </form>

        {inspectedSections.length > 0 && (
          <div className="rounded-lg bg-[#0c0508] border border-white/[0.08] p-4 space-y-3">
            <div className="flex flex-col sm:flex-row gap-2.5 sm:items-center justify-between">
              <input
                type="text"
                value={inspectedName}
                onChange={(e) => setInspectedName(e.target.value)}
                placeholder="اسم المصدر"
                className="h-9 px-3 rounded-lg bg-[#111118] border border-white/[0.1] text-sm text-white flex-1"
              />
              <button
                type="button"
                disabled={addingSource}
                onClick={() => void handleSaveSource()}
                className="h-9 px-4 rounded-lg bg-[#ff1f4b] hover:bg-[#ff3b61] text-white font-bold text-xs flex items-center justify-center gap-2 whitespace-nowrap disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                {addingSource ? 'جارٍ الحفظ...' : 'إضافة ومزامنة المصدر'}
              </button>
            </div>
            <div className="divide-y divide-white/[0.05] max-h-56 overflow-y-auto">
              {inspectedSections.map((sec, idx) => (
                <label
                  key={sec.id || idx}
                  className="py-2 flex items-center justify-between gap-3 text-xs cursor-pointer"
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <input
                      type="checkbox"
                      checked={sec.enabled}
                      onChange={() => handleToggleSection(idx)}
                      className="accent-[#ff1f4b] w-4 h-4 shrink-0"
                    />
                    <span className="text-zinc-200 truncate">{sec.title}</span>
                  </span>
                  <span className="text-zinc-500 whitespace-nowrap tabular-nums">
                    {sec.previewCount ?? 0} عنصر
                  </span>
                </label>
              ))}
            </div>
          </div>
        )}

        {externalSources.length === 0 ? (
          <div className="text-center py-8 text-xs text-zinc-500 border border-dashed border-white/[0.08] rounded-lg">
            لا توجد مصادر خارجية مضافة حالياً.
          </div>
        ) : (
          <div className="divide-y divide-white/[0.06] border border-white/[0.07] rounded-lg overflow-hidden">
            {externalSources.map((src) => (
              <div
                key={src.id}
                className="p-3.5 bg-[#0c0508]/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-zinc-100 truncate">{src.name}</div>
                  <div className="text-xs text-zinc-500 truncate mt-0.5" dir="ltr">
                    {src.baseUrl}
                  </div>
                  <div className="text-[11px] text-zinc-400 mt-1 tabular-nums">
                    {src.sections.filter((s) => s.enabled).length} أقسام نشطة · مستورد:{' '}
                    {src.lastImportedCount ?? 0}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleDeleteSource(src.id)}
                  className="h-8 px-3 rounded-lg border border-red-500/20 text-red-400 hover:bg-red-500/10 text-xs font-medium flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  حذف
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Server Priority Order */}
      <section className="rounded-xl bg-[#111118] border border-white/[0.07] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/[0.06] pb-3">
          <div>
            <h2 className="text-sm font-bold text-white">أولوية السيرفرات</h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              رتّب أو عطّل السيرفرات ثم اضغط حفظ الترتيب.
            </p>
          </div>
          <button
            type="button"
            disabled={savingSettings}
            onClick={() => void onSaveSettings()}
            className="h-9 px-4 rounded-lg bg-[#ff1f4b] hover:bg-[#ff3b61] text-white font-bold text-xs whitespace-nowrap disabled:opacity-50"
          >
            {savingSettings ? 'جارٍ الحفظ...' : 'حفظ الترتيب'}
          </button>
        </div>

        <div className="flex gap-2">
          <input
            type="text"
            dir="ltr"
            value={serverDraft}
            onChange={(e) => setServerDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addServerToOrder();
              }
            }}
            placeholder="أضف اسم أو نطاق سيرفر (مثال: vidmoly)"
            className={inputCls}
          />
          <button
            type="button"
            onClick={addServerToOrder}
            className="h-10 px-4 rounded-lg border border-white/[0.1] hover:bg-white/[0.05] text-sm font-medium text-zinc-200 whitespace-nowrap shrink-0"
          >
            إضافة
          </button>
        </div>

        {serverOrder.length === 0 ? (
          <p className="text-xs text-zinc-500 py-4 text-center">
            الترتيب التلقائي نشط حالياً. يمكنك إضافة أسماء السيرفرات أعلاه لتخصيص الأولوية.
          </p>
        ) : (
          <div className="divide-y divide-white/[0.06] border border-white/[0.07] rounded-lg">
            {serverOrder.map((name, idx) => {
              const disabled = disabledServers.includes(name);
              return (
                <div
                  key={name}
                  className="px-3.5 py-2.5 flex items-center justify-between gap-3 bg-[#0c0508]/50"
                >
                  <label className="flex items-center gap-3 min-w-0 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={!disabled}
                      onChange={() => toggleServerDisabled(name)}
                      className="accent-[#ff1f4b] w-4 h-4 shrink-0"
                    />
                    <span
                      className={`text-sm font-medium truncate tabular-nums ${
                        disabled ? 'text-zinc-500 line-through' : 'text-zinc-100'
                      }`}
                    >
                      {idx + 1}. {name}
                    </span>
                  </label>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveServer(idx, -1)}
                      className="p-1.5 rounded-md hover:bg-white/[0.06] text-zinc-400 disabled:opacity-30"
                      aria-label="تحريك لأعلى"
                    >
                      <ArrowUp className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === serverOrder.length - 1}
                      onClick={() => moveServer(idx, 1)}
                      className="p-1.5 rounded-md hover:bg-white/[0.06] text-zinc-400 disabled:opacity-30"
                      aria-label="تحريك لأسفل"
                    >
                      <ArrowDown className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeServerFromOrder(name)}
                      className="p-1.5 rounded-md hover:bg-red-500/10 text-zinc-500 hover:text-red-400"
                      aria-label="إزالة"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Live Server Monitor */}
      <ServerMonitorPanel onToast={onNotify} />
    </div>
  );
}
