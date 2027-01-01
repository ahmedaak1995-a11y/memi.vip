import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Link2,
  Loader2,
  RotateCcw,
  Save,
  ShieldCheck,
  Smartphone,
  Tablet,
  Tv,
} from 'lucide-react';
import {useEffect, useState} from 'react';
import {
  cloneDefaultDownloadPageConfig,
  type DeviceDownloadPlatform,
  type DownloadPageConfig,
} from '../../lib/downloadPageConfig.ts';
import {type NotifyFn, safeReadJson} from './types.ts';

interface DownloadPageTabProps {
  onNotify: NotifyFn;
  onExitToDownload?: () => void;
}

const inputCls =
  'w-full h-10 px-3 rounded-lg bg-[#0c0508] border border-white/[0.1] focus:border-[#ff1f4b] focus:outline-none text-sm text-zinc-100 placeholder:text-zinc-600 transition-colors';

const textareaCls =
  'w-full px-3 py-2.5 rounded-lg bg-[#0c0508] border border-white/[0.1] focus:border-[#ff1f4b] focus:outline-none text-sm text-zinc-100 placeholder:text-zinc-600 transition-colors leading-relaxed resize-y';

const DEVICE_META: Array<{id: DeviceDownloadPlatform; label: string; icon: typeof Smartphone}> = [
  {id: 'mobile', label: 'أندرويد موبايل', icon: Smartphone},
  {id: 'tablet', label: 'التابلت', icon: Tablet},
  {id: 'tv', label: 'أندرويد تي في', icon: Tv},
];

export function DownloadPageTab({onNotify, onExitToDownload}: DownloadPageTabProps) {
  const [loading, setLoading] = useState(true);
  const [savingUrl, setSavingUrl] = useState(false);
  const [savingPage, setSavingPage] = useState(false);
  const [savingCounts, setSavingCounts] = useState(false);
  const [testingUrl, setTestingUrl] = useState(false);

  const [targetUrl, setTargetUrl] = useState('');
  const [showUrl, setShowUrl] = useState(false);
  const [publicEndpoint, setPublicEndpoint] = useState('/api/download/memi');
  const [urlSource, setUrlSource] = useState<'admin' | 'env' | 'default'>('default');
  const [copiedEndpoint, setCopiedEndpoint] = useState(false);

  const [pageConfig, setPageConfig] = useState<DownloadPageConfig>(() =>
    cloneDefaultDownloadPageConfig(),
  );
  const [activeDeviceTab, setActiveDeviceTab] = useState<DeviceDownloadPlatform>('mobile');

  const [countMobile, setCountMobile] = useState(328400);
  const [countTablet, setCountTablet] = useState(94120);
  const [countTv, setCountTv] = useState(95900);

  const [probeResult, setProbeResult] = useState<{
    reachable: boolean;
    statusCode: number;
    contentType: string;
    contentLength: number;
    latencyMs: number;
    error?: string;
  } | null>(null);

  const applyServerPayload = (data: {
    config?: {targetUrl?: string; source?: 'admin' | 'env' | 'default'};
    pageConfig?: DownloadPageConfig;
    publicEndpoint?: string;
    stats?: {byPlatform?: {mobile?: number; tablet?: number; tv?: number}};
  }) => {
    if (data.config) {
      setTargetUrl(String(data.config.targetUrl || ''));
      setUrlSource(data.config.source || 'default');
    }
    if (data.publicEndpoint) setPublicEndpoint(String(data.publicEndpoint));
    if (data.pageConfig) setPageConfig(data.pageConfig);
    if (data.stats?.byPlatform) {
      setCountMobile(Number(data.stats.byPlatform.mobile) || 0);
      setCountTablet(Number(data.stats.byPlatform.tablet) || 0);
      setCountTv(Number(data.stats.byPlatform.tv) || 0);
    }
  };

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetch('/api/admin/download-config', {credentials: 'include', cache: 'no-store'})
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data?.ok) return;
        applyServerPayload(data);
      })
      .catch(() => {
        if (active) onNotify('err', 'تعذر تحميل إعدادات صفحة التحميل');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [onNotify]);

  const handleSaveUrl = async () => {
    const trimmed = targetUrl.trim();
    if (!/^https:\/\//i.test(trimmed)) {
      onNotify('err', 'يجب أن يبدأ رابط التحميل بـ https://');
      return;
    }
    setSavingUrl(true);
    try {
      const res = await fetch('/api/admin/download-config', {
        method: 'PUT',
        credentials: 'include',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({targetUrl: trimmed}),
      });
      const data = await safeReadJson<{
        ok?: boolean;
        error?: string;
        config?: {targetUrl?: string; source?: 'admin' | 'env' | 'default'};
        publicEndpoint?: string;
      }>(res);
      if (!res.ok || !data?.ok) {
        onNotify('err', data?.error || 'تعذر حفظ رابط التحميل المخفي');
        return;
      }
      applyServerPayload(data);
      setProbeResult(null);
      onNotify('ok', 'تم حفظ رابط التحميل المخفي وتحديثه فوراً');
    } catch {
      onNotify('err', 'تعذر الاتصال بالخادم');
    } finally {
      setSavingUrl(false);
    }
  };

  const handleResetUrl = async () => {
    setSavingUrl(true);
    try {
      const res = await fetch('/api/admin/download-config', {
        method: 'PUT',
        credentials: 'include',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({reset: true}),
      });
      const data = await safeReadJson<{
        ok?: boolean;
        config?: {targetUrl?: string; source?: 'admin' | 'env' | 'default'};
      }>(res);
      if (res.ok && data?.ok) {
        applyServerPayload(data);
        setProbeResult(null);
        onNotify('ok', 'تمت استعادة رابط التحميل الافتراضي');
      }
    } catch {
      onNotify('err', 'تعذر استعادة الرابط الافتراضي');
    } finally {
      setSavingUrl(false);
    }
  };

  const handleTestUrl = async () => {
    setTestingUrl(true);
    setProbeResult(null);
    try {
      const res = await fetch('/api/admin/download-config/test', {
        method: 'POST',
        credentials: 'include',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({targetUrl: targetUrl.trim()}),
      });
      const data = await safeReadJson<{
        ok?: boolean;
        probe?: {
          reachable: boolean;
          statusCode: number;
          contentType: string;
          contentLength: number;
          latencyMs: number;
          error?: string;
        };
      }>(res);
      if (res.ok && data?.ok && data.probe) {
        setProbeResult(data.probe);
      } else {
        onNotify('err', 'تعذر فحص الرابط حالياً');
      }
    } catch {
      onNotify('err', 'تعذر الاتصال بالخادم لفحص الرابط');
    } finally {
      setTestingUrl(false);
    }
  };

  const handleSavePageConfig = async () => {
    setSavingPage(true);
    try {
      const res = await fetch('/api/admin/download-config', {
        method: 'PUT',
        credentials: 'include',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({pageConfig}),
      });
      const data = await safeReadJson<{
        ok?: boolean;
        error?: string;
        pageConfig?: DownloadPageConfig;
      }>(res);
      if (!res.ok || !data?.ok) {
        onNotify('err', data?.error || 'تعذر حفظ إعدادات صفحة التحميل');
        return;
      }
      if (data.pageConfig) setPageConfig(data.pageConfig);
      onNotify('ok', 'تم حفظ جميع إعدادات صفحة التحميل بنجاح');
    } catch {
      onNotify('err', 'تعذر الاتصال بالخادم');
    } finally {
      setSavingPage(false);
    }
  };

  const handleResetPageConfig = async () => {
    setSavingPage(true);
    try {
      const res = await fetch('/api/admin/download-config', {
        method: 'PUT',
        credentials: 'include',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({resetPage: true}),
      });
      const data = await safeReadJson<{ok?: boolean; pageConfig?: DownloadPageConfig}>(res);
      if (res.ok && data?.ok && data.pageConfig) {
        setPageConfig(data.pageConfig);
        onNotify('ok', 'تمت استعادة الإعدادات الافتراضية لصفحة التحميل');
      }
    } catch {
      onNotify('err', 'تعذر استعادة الإعدادات الافتراضية');
    } finally {
      setSavingPage(false);
    }
  };

  const handleSaveCounts = async (reset = false) => {
    setSavingCounts(true);
    try {
      const res = await fetch('/api/admin/download-config', {
        method: 'PUT',
        credentials: 'include',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          counts: reset
            ? {reset: true}
            : {mobile: countMobile, tablet: countTablet, tv: countTv},
        }),
      });
      const data = await safeReadJson<{
        ok?: boolean;
        stats?: {byPlatform?: {mobile?: number; tablet?: number; tv?: number}};
      }>(res);
      if (res.ok && data?.ok) {
        applyServerPayload(data);
        onNotify('ok', reset ? 'تمت استعادة العداد الافتراضي (+518,420)' : 'تم تحديث عداد التحميلات بنجاح');
      }
    } catch {
      onNotify('err', 'تعذر تحديث عداد التحميلات');
    } finally {
      setSavingCounts(false);
    }
  };

  const updateField = <K extends keyof DownloadPageConfig>(
    key: K,
    value: DownloadPageConfig[K],
  ) => {
    setPageConfig((prev) => ({...prev, [key]: value}));
  };

  const updateDevice = <K extends keyof DownloadPageConfig['devices'][DeviceDownloadPlatform]>(
    device: DeviceDownloadPlatform,
    key: K,
    value: DownloadPageConfig['devices'][DeviceDownloadPlatform][K],
  ) => {
    setPageConfig((prev) => ({
      ...prev,
      devices: {
        ...prev.devices,
        [device]: {
          ...prev.devices[device],
          [key]: value,
        },
      },
    }));
  };

  const updateStep = (
    device: DeviceDownloadPlatform,
    stepIdx: number,
    field: 'title' | 'detail',
    value: string,
  ) => {
    setPageConfig((prev) => {
      const nextSteps = prev.devices[device].steps.map((s, i) =>
        i === stepIdx ? {...s, [field]: value} : s,
      );
      return {
        ...prev,
        devices: {
          ...prev.devices,
          [device]: {...prev.devices[device], steps: nextSteps},
        },
      };
    });
  };

  const updateHighlight = (idx: number, field: 'title' | 'desc', value: string) => {
    setPageConfig((prev) => ({
      ...prev,
      highlights: prev.highlights.map((h, i) => (i === idx ? {...h, [field]: value} : h)),
    }));
  };

  if (loading) {
    return (
      <div className="py-20 text-center text-sm text-zinc-500">
        جارٍ تحميل إعدادات صفحة التحميل...
      </div>
    );
  }

  const totalCount = countMobile + countTablet + countTv;
  const activeDevice = pageConfig.devices[activeDeviceTab];

  return (
    <div className="space-y-6">
      {/* Header action bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-lg sm:text-xl font-extrabold text-white">
            التحكم الكامل بصفحة تحميل التطبيق
          </h1>
          <p className="text-xs text-zinc-400 mt-0.5">
            تغيير رابط APK المخفي، تعديل النصوص والعناوين والأقسام، التحكم بالأجهزة، وضبط عداد التحميلات.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onExitToDownload && (
            <button
              type="button"
              onClick={onExitToDownload}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-xs font-bold text-white cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>معاينة الصفحة</span>
            </button>
          )}
          <button
            type="button"
            disabled={savingPage}
            onClick={handleSavePageConfig}
            className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-[#ff1f4b] hover:bg-[#ff335a] disabled:opacity-50 text-xs font-extrabold text-white cursor-pointer"
          >
            {savingPage ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            <span>حفظ إعدادات الصفحة</span>
          </button>
        </div>
      </div>

      {/* 1. Hidden APK Download URL */}
      <section className="rounded-xl bg-[#111118] border border-white/[0.07] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/[0.06] pb-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-[#ff1f4b]/15 border border-[#ff1f4b]/30 text-[#ff4d6d] flex items-center justify-center shrink-0">
              <Download className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white">رابط تحميل التطبيق المخفي (APK)</h2>
              <p className="text-[11px] text-zinc-400">
                محفوظ على الخادم فقط ولا يظهر أبداً للزوار أو في المتصفح. يعمل تلقائياً للموبايل والتابلت وأندرويد تي في.
              </p>
            </div>
          </div>
          <span className="text-[11px] font-bold px-2.5 py-1 rounded-md bg-white/[0.04] border border-white/[0.08] text-zinc-300 self-start whitespace-nowrap">
            {urlSource === 'admin'
              ? 'رابط مخصص من الإدارة'
              : urlSource === 'env'
                ? 'من متغيرات الخادم'
                : 'الرابط الافتراضي'}
          </span>
        </div>

        <div className="space-y-1.5">
          <span className="text-xs font-medium text-zinc-400">المسار العام المخفي داخل الموقع</span>
          <div className="flex items-center gap-2">
            <div
              className="flex-1 flex items-center gap-2 h-10 px-3 rounded-lg bg-[#0c0508] border border-white/[0.08] text-xs font-mono text-zinc-300"
              dir="ltr"
            >
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
              <span className="truncate">{publicEndpoint}</span>
            </div>
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(`${window.location.origin}${publicEndpoint}`);
                  setCopiedEndpoint(true);
                  window.setTimeout(() => setCopiedEndpoint(false), 1800);
                } catch {
                  onNotify('err', 'تعذر النسخ تلقائياً');
                }
              }}
              className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.1] text-xs font-bold text-zinc-200 cursor-pointer whitespace-nowrap"
            >
              {copiedEndpoint ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedEndpoint ? 'تم النسخ' : 'نسخ'}</span>
            </button>
          </div>
        </div>

        <div className="space-y-2">
          <label className="text-xs font-medium text-zinc-400 block">
            الرابط الحقيقي للتطبيق (HTTPS فقط)
          </label>
          <div className="relative">
            <Link2 className="w-4 h-4 text-zinc-500 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type={showUrl ? 'text' : 'password'}
              dir="ltr"
              value={targetUrl}
              onChange={(e) => {
                setTargetUrl(e.target.value);
                setProbeResult(null);
              }}
              placeholder="https://api.betadrop.app/api/guest/download/..."
              className={`${inputCls} font-mono text-xs pr-9 pl-10`}
            />
            <button
              type="button"
              onClick={() => setShowUrl((v) => !v)}
              aria-label={showUrl ? 'إخفاء الرابط' : 'إظهار الرابط'}
              className="absolute left-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-md hover:bg-white/[0.08] text-zinc-400 hover:text-white flex items-center justify-center cursor-pointer"
            >
              {showUrl ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              disabled={savingUrl}
              onClick={handleSaveUrl}
              className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-[#ff1f4b] hover:bg-[#ff335a] disabled:opacity-50 text-xs font-extrabold text-white cursor-pointer"
            >
              {savingUrl ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              <span>حفظ الرابط المخفي</span>
            </button>
            <button
              type="button"
              disabled={testingUrl || !targetUrl.trim()}
              onClick={handleTestUrl}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-50 border border-white/[0.1] text-xs font-bold text-zinc-100 cursor-pointer"
            >
              {testingUrl ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />}
              <span>فحص الرابط</span>
            </button>
            <button
              type="button"
              disabled={savingUrl}
              onClick={handleResetUrl}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.09] disabled:opacity-50 border border-white/[0.08] text-xs font-bold text-zinc-300 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>استعادة الافتراضي</span>
            </button>
          </div>

          {probeResult && (
            <div
              className={`mt-2 rounded-lg px-3.5 py-2.5 text-xs border flex flex-wrap items-center gap-x-4 gap-y-1 ${
                probeResult.reachable
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                  : 'bg-rose-500/10 border-rose-500/30 text-rose-200'
              }`}
            >
              <span className="font-bold">
                {probeResult.reachable ? 'الرابط يعمل بنجاح' : probeResult.error || 'تعذر التحقق من الرابط'}
              </span>
              {probeResult.statusCode > 0 && (
                <span className="font-mono" dir="ltr">HTTP {probeResult.statusCode}</span>
              )}
              {probeResult.contentLength > 0 && (
                <span className="font-mono" dir="ltr">
                  {(probeResult.contentLength / (1024 * 1024)).toFixed(1)} MB
                </span>
              )}
              {probeResult.latencyMs > 0 && (
                <span className="font-mono" dir="ltr">{probeResult.latencyMs}ms</span>
              )}
            </div>
          )}
        </div>
      </section>

      {/* 2. Download Counter Controls */}
      <section className="rounded-xl bg-[#111118] border border-white/[0.07] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-white/[0.06] pb-3">
          <div>
            <h2 className="text-sm font-bold text-white">التحكم بعداد التحميلات</h2>
            <p className="text-[11px] text-zinc-400">
              إجمالي التحميلات الحالي: <strong className="text-white tabular-nums" dir="ltr">+{totalCount.toLocaleString('en-US')}</strong>
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={savingCounts}
              onClick={() => void handleSaveCounts(false)}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#ff1f4b] hover:bg-[#ff335a] text-xs font-bold text-white cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>تحديث العداد</span>
            </button>
            <button
              type="button"
              disabled={savingCounts}
              onClick={() => void handleSaveCounts(true)}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-xs font-bold text-zinc-300 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>518,420</span>
            </button>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <label className="space-y-1 block">
            <span className="text-xs text-zinc-400">تحميلات الموبايل</span>
            <input
              type="number"
              min={0}
              dir="ltr"
              value={countMobile}
              onChange={(e) => setCountMobile(Math.max(0, Math.floor(Number(e.target.value) || 0)))}
              className={`${inputCls} font-mono`}
            />
          </label>
          <label className="space-y-1 block">
            <span className="text-xs text-zinc-400">تحميلات التابلت</span>
            <input
              type="number"
              min={0}
              dir="ltr"
              value={countTablet}
              onChange={(e) => setCountTablet(Math.max(0, Math.floor(Number(e.target.value) || 0)))}
              className={`${inputCls} font-mono`}
            />
          </label>
          <label className="space-y-1 block">
            <span className="text-xs text-zinc-400">تحميلات أندرويد تي في</span>
            <input
              type="number"
              min={0}
              dir="ltr"
              value={countTv}
              onChange={(e) => setCountTv(Math.max(0, Math.floor(Number(e.target.value) || 0)))}
              className={`${inputCls} font-mono`}
            />
          </label>
        </div>
      </section>

      {/* 3. Visibility Toggles */}
      <section className="rounded-xl bg-[#111118] border border-white/[0.07] p-5 space-y-4">
        <h2 className="text-sm font-bold text-white border-b border-white/[0.06] pb-3">
          إظهار وإخفاء عناصر الصفحة
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {([
            {key: 'enabled', label: 'تفعيل صفحة التحميل'},
            {key: 'showInHeader', label: 'زر التحميل جنب البحث'},
            {key: 'showCounter', label: 'إظهار عداد التحميلات'},
            {key: 'showPlatformCounts', label: 'عداد كل جهاز منفصل'},
            {key: 'showShowcaseImage', label: 'صورة عرض الأجهزة'},
            {key: 'showInstallGuide', label: 'دليل خطوات التثبيت'},
            {key: 'showHighlights', label: 'شريط مميزات التطبيق'},
            {key: 'showDownloadNotice', label: 'رسالة بدء التحميل'},
          ] as Array<{key: keyof DownloadPageConfig; label: string}>).map((item) => {
            const active = Boolean(pageConfig[item.key]);
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => updateField(item.key, !active as never)}
                className={`flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg border text-xs font-bold transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#ff1f4b]/14 border-[#ff1f4b]/45 text-white'
                    : 'bg-[#0c0508] border-white/[0.08] text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <span>{item.label}</span>
                <span className={`w-2.5 h-2.5 rounded-full ${active ? 'bg-emerald-400' : 'bg-zinc-600'}`} />
              </button>
            );
          })}
        </div>
      </section>

      {/* 4. Texts, Headlines & Showcase Image */}
      <section className="rounded-xl bg-[#111118] border border-white/[0.07] p-5 space-y-4">
        <h2 className="text-sm font-bold text-white border-b border-white/[0.06] pb-3">
          نصوص وعناوين الصفحة
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <label className="space-y-1.5 block">
            <span className="text-xs text-zinc-400">عنوان الصفحة العلوي</span>
            <input
              type="text"
              value={pageConfig.pageTitle}
              onChange={(e) => updateField('pageTitle', e.target.value)}
              className={inputCls}
            />
          </label>
          <label className="space-y-1.5 block">
            <span className="text-xs text-zinc-400">الوصف الفرعي العلوي</span>
            <input
              type="text"
              value={pageConfig.pageSubtitle}
              onChange={(e) => updateField('pageSubtitle', e.target.value)}
              className={inputCls}
            />
          </label>
          <label className="space-y-1.5 block">
            <span className="text-xs text-zinc-400">الشارة العلوية</span>
            <input
              type="text"
              value={pageConfig.badgeText}
              onChange={(e) => updateField('badgeText', e.target.value)}
              className={inputCls}
            />
          </label>
          <label className="space-y-1.5 block">
            <span className="text-xs text-zinc-400">عنوان الهيرو الرئيسي</span>
            <input
              type="text"
              value={pageConfig.heroTitle}
              onChange={(e) => updateField('heroTitle', e.target.value)}
              className={inputCls}
            />
          </label>
          <label className="space-y-1.5 block md:col-span-2">
            <span className="text-xs text-zinc-400">وصف التطبيق الرئيسي</span>
            <textarea
              rows={2}
              value={pageConfig.heroDescription}
              onChange={(e) => updateField('heroDescription', e.target.value)}
              className={textareaCls}
            />
          </label>
          <label className="space-y-1.5 block">
            <span className="text-xs text-zinc-400">نص زر التحميل الرئيسي</span>
            <input
              type="text"
              value={pageConfig.ctaLabel}
              onChange={(e) => updateField('ctaLabel', e.target.value)}
              className={inputCls}
            />
          </label>
          <label className="space-y-1.5 block">
            <span className="text-xs text-zinc-400">نص الزر الثانوي</span>
            <input
              type="text"
              value={pageConfig.secondaryCtaLabel}
              onChange={(e) => updateField('secondaryCtaLabel', e.target.value)}
              className={inputCls}
            />
          </label>
          <label className="space-y-1.5 block md:col-span-2">
            <span className="text-xs text-zinc-400">سطر المعلومات أسفل الزر</span>
            <input
              type="text"
              value={pageConfig.metaStrip}
              onChange={(e) => updateField('metaStrip', e.target.value)}
              className={inputCls}
            />
          </label>
          <label className="space-y-1.5 block">
            <span className="text-xs text-zinc-400">وصف عداد التحميلات</span>
            <input
              type="text"
              value={pageConfig.counterLabel}
              onChange={(e) => updateField('counterLabel', e.target.value)}
              className={inputCls}
            />
          </label>
          <label className="space-y-1.5 block">
            <span className="text-xs text-zinc-400">رابط صورة عرض مخصصة (اختياري)</span>
            <input
              type="text"
              dir="ltr"
              value={pageConfig.showcaseImageUrl}
              onChange={(e) => updateField('showcaseImageUrl', e.target.value)}
              placeholder="اتركه فارغاً للصورة الافتراضية"
              className={`${inputCls} font-mono text-xs`}
            />
          </label>
          <label className="space-y-1.5 block md:col-span-2">
            <span className="text-xs text-zinc-400">نص رسالة بدء التحميل</span>
            <input
              type="text"
              value={pageConfig.downloadNoticeText}
              onChange={(e) => updateField('downloadNoticeText', e.target.value)}
              className={inputCls}
            />
          </label>
        </div>
      </section>

      {/* 5. Devices Cards & Install Steps */}
      <section className="rounded-xl bg-[#111118] border border-white/[0.07] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/[0.06] pb-3">
          <h2 className="text-sm font-bold text-white">إعدادات الأجهزة وخطوات التثبيت</h2>
          <div className="inline-flex p-1 rounded-lg bg-[#0c0508] border border-white/[0.08] self-start">
            {DEVICE_META.map((d) => {
              const Icon = d.icon;
              const selected = activeDeviceTab === d.id;
              return (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => setActiveDeviceTab(d.id)}
                  className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-md text-xs font-bold cursor-pointer ${
                    selected ? 'bg-[#ff1f4b] text-white' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{d.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-4">
          <button
            type="button"
            onClick={() => updateDevice(activeDeviceTab, 'enabled', !activeDevice.enabled)}
            className={`inline-flex items-center gap-2 h-9 px-3.5 rounded-lg border text-xs font-bold cursor-pointer ${
              activeDevice.enabled
                ? 'bg-emerald-500/12 border-emerald-500/35 text-emerald-200'
                : 'bg-[#0c0508] border-white/[0.08] text-zinc-400'
            }`}
          >
            <span className={`w-2 h-2 rounded-full ${activeDevice.enabled ? 'bg-emerald-400' : 'bg-zinc-600'}`} />
            <span>{activeDevice.enabled ? 'البطاقة مفعّلة وظاهرة' : 'البطاقة مخفية'}</span>
          </button>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            <label className="space-y-1 block">
              <span className="text-xs text-zinc-400">عنوان البطاقة</span>
              <input
                type="text"
                value={activeDevice.title}
                onChange={(e) => updateDevice(activeDeviceTab, 'title', e.target.value)}
                className={inputCls}
              />
            </label>
            <label className="space-y-1 block">
              <span className="text-xs text-zinc-400">اسم التبويب المختصر</span>
              <input
                type="text"
                value={activeDevice.shortLabel}
                onChange={(e) => updateDevice(activeDeviceTab, 'shortLabel', e.target.value)}
                className={inputCls}
              />
            </label>
            <label className="space-y-1 block">
              <span className="text-xs text-zinc-400">نص زر التحميل</span>
              <input
                type="text"
                value={activeDevice.actionLabel}
                onChange={(e) => updateDevice(activeDeviceTab, 'actionLabel', e.target.value)}
                className={inputCls}
              />
            </label>
            <label className="space-y-1 block">
              <span className="text-xs text-zinc-400">سطر التوافق</span>
              <input
                type="text"
                value={activeDevice.compatibility}
                onChange={(e) => updateDevice(activeDeviceTab, 'compatibility', e.target.value)}
                className={inputCls}
              />
            </label>
            <label className="space-y-1 block md:col-span-2">
              <span className="text-xs text-zinc-400">وصف البطاقة</span>
              <textarea
                rows={2}
                value={activeDevice.subtitle}
                onChange={(e) => updateDevice(activeDeviceTab, 'subtitle', e.target.value)}
                className={textareaCls}
              />
            </label>
          </div>

          <div className="space-y-3 pt-2 border-t border-white/[0.06]">
            <div className="text-xs font-bold text-zinc-300">خطوات التثبيت الخاصة بالجهاز</div>
            {activeDevice.steps.map((step, idx) => (
              <div key={step.num} className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
                <input
                  type="text"
                  value={step.title}
                  onChange={(e) => updateStep(activeDeviceTab, idx, 'title', e.target.value)}
                  placeholder={`عنوان الخطوة ${step.num}`}
                  className={`${inputCls} md:col-span-5`}
                />
                <input
                  type="text"
                  value={step.detail}
                  onChange={(e) => updateStep(activeDeviceTab, idx, 'detail', e.target.value)}
                  placeholder={`تفاصيل الخطوة ${step.num}`}
                  className={`${inputCls} md:col-span-7`}
                />
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 6. Highlights */}
      <section className="rounded-xl bg-[#111118] border border-white/[0.07] p-5 space-y-4">
        <h2 className="text-sm font-bold text-white border-b border-white/[0.06] pb-3">
          مميزات التطبيق أسفل الصفحة
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {pageConfig.highlights.map((h, idx) => (
            <div key={idx} className="rounded-lg bg-[#0c0508] border border-white/[0.07] p-3 space-y-2">
              <input
                type="text"
                value={h.title}
                onChange={(e) => updateHighlight(idx, 'title', e.target.value)}
                className={inputCls}
                placeholder="عنوان الميزة"
              />
              <textarea
                rows={2}
                value={h.desc}
                onChange={(e) => updateHighlight(idx, 'desc', e.target.value)}
                className={textareaCls}
                placeholder="وصف الميزة"
              />
            </div>
          ))}
        </div>
      </section>

      {/* Bottom Save / Reset bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/[0.08]">
        <button
          type="button"
          disabled={savingPage}
          onClick={handleResetPageConfig}
          className="inline-flex items-center gap-1.5 h-10 px-4 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.09] text-xs font-bold text-zinc-300 cursor-pointer"
        >
          <RotateCcw className="w-4 h-4" />
          <span>استعادة الإعدادات الافتراضية للصفحة</span>
        </button>
        <button
          type="button"
          disabled={savingPage}
          onClick={handleSavePageConfig}
          className="inline-flex items-center gap-1.5 h-10 px-5 rounded-lg bg-[#ff1f4b] hover:bg-[#ff335a] disabled:opacity-50 text-xs font-extrabold text-white cursor-pointer"
        >
          {savingPage ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          <span>حفظ جميع تغييرات صفحة التحميل</span>
        </button>
      </div>
    </div>
  );
}
