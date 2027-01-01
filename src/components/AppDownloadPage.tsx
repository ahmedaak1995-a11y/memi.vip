import {useEffect, useState} from 'react';
import {motion} from 'motion/react';
import {
  ArrowRight,
  CheckCircle2,
  Download,
  MonitorPlay,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Tablet,
  Tv,
  Zap,
} from 'lucide-react';
import devicesShowcase from '../assets/images/memi_devices_showcase_1798732973797.jpg';
import {DEFAULT_APP_DOWNLOAD_URL} from '../lib/branding.ts';
import {
  cloneDefaultDownloadPageConfig,
  type DeviceDownloadPlatform,
  type DownloadPageConfig,
} from '../lib/downloadPageConfig.ts';

export type {DeviceDownloadPlatform};

interface DownloadStatsPayload {
  totalDownloads: number;
  displayCount: string;
  byPlatform: Record<DeviceDownloadPlatform, number>;
}

interface AppDownloadPageProps {
  siteName: string;
  logoUrl: string;
  onBack: () => void;
}

const FALLBACK_STATS: DownloadStatsPayload = {
  totalDownloads: 518420,
  displayCount: '518,420',
  byPlatform: {
    mobile: 328400,
    tablet: 94120,
    tv: 95900,
  },
};

const DEVICE_ICONS: Record<DeviceDownloadPlatform, typeof Smartphone> = {
  mobile: Smartphone,
  tablet: Tablet,
  tv: Tv,
};

const HIGHLIGHT_ICONS = [ShieldCheck, RefreshCw, Zap, MonitorPlay];

export function AppDownloadPage({siteName, logoUrl, onBack}: AppDownloadPageProps) {
  const [stats, setStats] = useState<DownloadStatsPayload>(FALLBACK_STATS);
  const [pageConfig, setPageConfig] = useState<DownloadPageConfig>(() =>
    cloneDefaultDownloadPageConfig(),
  );
  const [selectedDevice, setSelectedDevice] = useState<DeviceDownloadPlatform>('mobile');
  const [lastStartedDevice, setLastStartedDevice] = useState<DeviceDownloadPlatform | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/app-downloads/page', {cache: 'no-store'})
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data?.ok) return;
        if (data.pageConfig) {
          setPageConfig(data.pageConfig);
          const enabledIds = (['mobile', 'tablet', 'tv'] as DeviceDownloadPlatform[]).filter(
            (id) => data.pageConfig.devices?.[id]?.enabled !== false,
          );
          if (enabledIds.length > 0 && !enabledIds.includes(selectedDevice)) {
            setSelectedDevice(enabledIds[0]);
          }
        }
        if (data.stats) {
          const mobile = Math.max(0, Number(data.stats.byPlatform?.mobile) || 0);
          const tablet = Math.max(0, Number(data.stats.byPlatform?.tablet) || 0);
          const tv = Math.max(0, Number(data.stats.byPlatform?.tv) || 0);
          const total = Math.max(0, Number(data.stats.totalDownloads) || mobile + tablet + tv);
          setStats({
            totalDownloads: total,
            displayCount: total.toLocaleString('en-US'),
            byPlatform: {mobile, tablet, tv},
          });
        }
      })
      .catch(() => {
        // Keep bundled defaults if offline
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const enabledDevices = (['mobile', 'tablet', 'tv'] as DeviceDownloadPlatform[])
    .filter((id) => pageConfig.devices[id]?.enabled)
    .map((id) => ({
      id,
      icon: DEVICE_ICONS[id],
      ...pageConfig.devices[id],
    }));

  const currentDeviceId: DeviceDownloadPlatform = enabledDevices.some(
    (d) => d.id === selectedDevice,
  )
    ? selectedDevice
    : enabledDevices[0]?.id || 'mobile';

  const triggerHiddenDownload = (platform: DeviceDownloadPlatform) => {
    setSelectedDevice(platform);
    setLastStartedDevice(platform);

    // Optimistic live increment so the counter reacts immediately
    setStats((prev) => {
      const nextPlatform = {
        ...prev.byPlatform,
        [platform]: prev.byPlatform[platform] + 1,
      };
      const nextTotal = nextPlatform.mobile + nextPlatform.tablet + nextPlatform.tv;
      return {
        totalDownloads: nextTotal,
        displayCount: nextTotal.toLocaleString('en-US'),
        byPlatform: nextPlatform,
      };
    });

    // Trigger direct hidden endpoint download via anchor (no raw URL exposed, no popup)
    const link = document.createElement('a');
    link.href = `${DEFAULT_APP_DOWNLOAD_URL}?platform=${platform}`;
    link.setAttribute('download', 'Memi.apk');
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    link.remove();

    // Sync confirmed persisted count from server shortly after click
    window.setTimeout(() => {
      fetch('/api/app-downloads/stats', {cache: 'no-store'})
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (!data?.ok || !data.stats) return;
          const mobile = Math.max(0, Number(data.stats.byPlatform?.mobile) || 0);
          const tablet = Math.max(0, Number(data.stats.byPlatform?.tablet) || 0);
          const tv = Math.max(0, Number(data.stats.byPlatform?.tv) || 0);
          const total = Math.max(0, Number(data.stats.totalDownloads) || mobile + tablet + tv);
          setStats({
            totalDownloads: total,
            displayCount: total.toLocaleString('en-US'),
            byPlatform: {mobile, tablet, tv},
          });
        })
        .catch(() => {
          // Ignore silent refresh errors
        });
    }, 900);
  };

  if (!pageConfig.enabled) {
    return (
      <div className="max-w-[1000px] mx-auto px-4 sm:px-6 pt-10 pb-20 text-center space-y-5">
        <div className="rounded-3xl bg-[#0b0608] border border-white/[0.08] p-10 space-y-4">
          <Download className="w-10 h-10 text-zinc-500 mx-auto" />
          <h1 className="text-2xl font-extrabold text-white">صفحة تحميل التطبيق غير متاحة مؤقتاً</h1>
          <p className="text-sm text-zinc-400">يمكنك العودة إلى الصفحة الرئيسية ومتابعة المشاهدة مباشرة.</p>
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 min-h-[44px] px-6 rounded-xl bg-[#ff1f4b] text-white text-sm font-bold cursor-pointer"
          >
            <ArrowRight className="w-4 h-4" />
            <span>العودة</span>
          </button>
        </div>
      </div>
    );
  }

  const activeDeviceInfo =
    enabledDevices.find((d) => d.id === currentDeviceId) || enabledDevices[0] || null;
  const lastStartedInfo = lastStartedDevice
    ? pageConfig.devices[lastStartedDevice] || null
    : null;
  const resolvedShowcaseSrc =
    pageConfig.showcaseImageUrl && pageConfig.showcaseImageUrl.trim()
      ? pageConfig.showcaseImageUrl.trim()
      : devicesShowcase;

  return (
    <div
      key="view-download"
      className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10 pt-5 sm:pt-8 pb-16 space-y-12 sm:space-y-16"
    >
      {/* Top minimal back bar */}
      <div className="flex items-center justify-between gap-4 border-b border-white/[0.08] pb-4">
        <div className="flex items-center gap-3.5">
          <button
            type="button"
            onClick={onBack}
            aria-label="رجوع"
            className="tv-focusable min-w-[44px] min-h-[44px] rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] flex items-center justify-center text-white transition-colors cursor-pointer"
          >
            <ArrowRight className="w-5 h-5" />
          </button>
          <div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-white tracking-tight">
              {pageConfig.pageTitle || `تحميل تطبيق ${siteName}`}
            </h1>
            <p className="text-xs sm:text-sm text-zinc-400 mt-0.5">
              {pageConfig.pageSubtitle}
            </p>
          </div>
        </div>
        <img
          src={logoUrl}
          alt={siteName}
          className="hidden sm:block h-9 w-auto object-contain opacity-90"
          referrerPolicy="no-referrer"
        />
      </div>

      {/* Hero Stage */}
      <motion.section
        initial={{opacity: 0, y: 18}}
        animate={{opacity: 1, y: 0}}
        transition={{duration: 0.45, ease: [0.22, 1, 0.36, 1]}}
        className="relative overflow-hidden rounded-3xl bg-[#0b0608] border border-white/[0.09] shadow-[0_32px_90px_-24px_rgba(0,0,0,0.9)]"
      >
        <div className="relative grid grid-cols-1 lg:grid-cols-12 items-center min-h-[420px] lg:min-h-[490px]">
          <div
            className={`relative z-10 p-7 sm:p-10 lg:p-14 space-y-6 text-right ${
              pageConfig.showShowcaseImage ? 'lg:col-span-6' : 'lg:col-span-12 max-w-3xl'
            }`}
          >
            <div className="flex items-center gap-4">
              <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-gradient-to-br from-[#2a0914] to-[#0e0609] border border-[#ff2442]/35 flex items-center justify-center p-2 shadow-[0_14px_38px_-12px_rgba(255,36,66,0.55)]">
                <img
                  src={logoUrl}
                  alt={siteName}
                  className="w-full h-full object-contain"
                  referrerPolicy="no-referrer"
                />
              </div>
              <div className="min-w-0">
                <div className="text-[11px] font-bold tracking-[0.12em] text-[#ff4d6d]">
                  {pageConfig.badgeText}
                </div>
                <div className="text-sm sm:text-base font-bold text-white/90 mt-0.5">
                  تطبيق {siteName} · APK موحد
                </div>
              </div>
            </div>

            <div className="space-y-3">
              <h2 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold text-white leading-[1.2] tracking-tight">
                {pageConfig.heroTitle}
              </h2>
              <p className="text-sm sm:text-base text-zinc-300 leading-relaxed max-w-xl">
                {pageConfig.heroDescription}
              </p>
            </div>

            {pageConfig.showCounter && (
              <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1.5 pt-2 border-t border-white/[0.08]">
                <div className="flex items-baseline gap-1.5" dir="ltr">
                  <span className="text-3xl sm:text-4xl font-extrabold text-white tabular-nums tracking-tight">
                    +{stats.displayCount}
                  </span>
                </div>
                <div className="text-xs sm:text-sm text-zinc-400">
                  {pageConfig.counterLabel}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-4 pt-2">
              <button
                type="button"
                onClick={() => triggerHiddenDownload(currentDeviceId)}
                className="tv-focusable inline-flex items-center justify-center gap-3 min-h-[52px] px-8 py-3.5 rounded-xl bg-gradient-to-l from-[#ff4d6d] via-[#ff1f4b] to-[#be123c] text-white font-extrabold text-sm sm:text-base shadow-[0_16px_42px_-12px_rgba(255,31,75,0.75)] hover:brightness-110 active:scale-[0.98] transition-all cursor-pointer"
              >
                <Download className="w-5 h-5" />
                <span>{pageConfig.ctaLabel}</span>
              </button>
              {enabledDevices.length > 0 && pageConfig.secondaryCtaLabel && (
                <a
                  href="#device-downloads"
                  className="tv-focusable inline-flex items-center min-h-[52px] px-5 text-sm font-bold text-zinc-300 hover:text-white transition-colors"
                >
                  {pageConfig.secondaryCtaLabel}
                </a>
              )}
            </div>

            {pageConfig.metaStrip && (
              <p className="text-xs text-zinc-400 pt-1">{pageConfig.metaStrip}</p>
            )}
          </div>

          {pageConfig.showShowcaseImage && (
            <div className="relative lg:col-span-6 h-[260px] sm:h-[340px] lg:h-full lg:min-h-[490px] w-full overflow-hidden">
              <img
                src={resolvedShowcaseSrc}
                alt={`تطبيق ${siteName} على شاشات التلفزيون والتابلت والهاتف الذكي`}
                className="w-full h-full object-cover object-center lg:scale-[1.03]"
                referrerPolicy="no-referrer"
              />
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t lg:bg-gradient-to-l from-[#0b0608] via-[#0b0608]/35 to-transparent" />
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0b0608]/80 via-transparent to-[#0b0608]/20" />
            </div>
          )}
        </div>
      </motion.section>

      {/* Inline confirmation banner */}
      {pageConfig.showDownloadNotice && lastStartedInfo && (
        <motion.div
          initial={{opacity: 0, y: -8}}
          animate={{opacity: 1, y: 0}}
          role="status"
          aria-live="polite"
          className="flex items-center gap-3 px-5 py-3.5 rounded-2xl bg-[#1a0b12] border border-[#ff2442]/35 text-sm text-zinc-100"
        >
          <CheckCircle2 className="w-5 h-5 text-[#ff4d6d] shrink-0" />
          <span>
            <strong className="text-white">{lastStartedInfo.title}</strong> —{' '}
            {pageConfig.downloadNoticeText}
          </span>
        </motion.div>
      )}

      {/* Clickable Device Download Cards */}
      {enabledDevices.length > 0 && (
        <section id="device-downloads" className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
            <div>
              <h2 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
                اختر جهازك وابدأ التحميل فوراً
              </h2>
              <p className="text-sm text-zinc-400 mt-1">
                الضغط على أيقونة أي جهاز ينزّل نفس النسخة الرسمية المتوافقة مع شاشتك
              </p>
            </div>
            {pageConfig.showCounter && (
              <div className="text-xs font-semibold text-zinc-400 tabular-nums" dir="ltr">
                {stats.displayCount} Total Downloads
              </div>
            )}
          </div>

          <div
            className={`grid grid-cols-1 gap-4 sm:gap-5 ${
              enabledDevices.length === 1
                ? 'md:grid-cols-1 max-w-xl'
                : enabledDevices.length === 2
                  ? 'md:grid-cols-2'
                  : 'md:grid-cols-3'
            }`}
          >
            {enabledDevices.map((device, index) => {
              const Icon = device.icon;
              const isSelected = currentDeviceId === device.id;
              const deviceCount = stats.byPlatform[device.id];
              return (
                <motion.button
                  key={device.id}
                  type="button"
                  initial={{opacity: 0, y: 16}}
                  animate={{opacity: 1, y: 0}}
                  transition={{
                    duration: 0.4,
                    delay: 0.08 * index,
                    ease: [0.22, 1, 0.36, 1],
                  }}
                  onClick={() => triggerHiddenDownload(device.id)}
                  aria-label={`تحميل تطبيق ${siteName} لـ ${device.title}`}
                  className={`tv-focusable group relative flex flex-col justify-between text-right rounded-2xl p-6 sm:p-7 min-h-[250px] border transition-all duration-300 cursor-pointer overflow-hidden ${
                    isSelected
                      ? 'bg-[#17090f] border-[#ff2442]/60 shadow-[0_20px_50px_-18px_rgba(255,36,66,0.45)]'
                      : 'bg-[#0e080b] border-white/[0.08] hover:border-[#ff2442]/40 hover:bg-[#14090e]'
                  }`}
                >
                  <span
                    className={`pointer-events-none absolute inset-x-0 top-0 h-[2px] transition-opacity ${
                      isSelected
                        ? 'bg-gradient-to-l from-transparent via-[#ff2442] to-transparent opacity-100'
                        : 'bg-gradient-to-l from-transparent via-[#ff2442]/60 to-transparent opacity-0 group-hover:opacity-100'
                    }`}
                  />

                  <div className="space-y-5">
                    <div className="flex items-start justify-between gap-4">
                      <div
                        className={`w-14 h-14 rounded-2xl flex items-center justify-center transition-all duration-300 ${
                          isSelected
                            ? 'bg-[#ff2442] text-white shadow-[0_10px_28px_-8px_rgba(255,36,66,0.8)]'
                            : 'bg-white/[0.05] text-[#ff4d6d] group-hover:bg-[#ff2442]/15'
                        }`}
                      >
                        <Icon className="w-7 h-7" />
                      </div>
                      {pageConfig.showPlatformCounts && (
                        <span className="text-xs font-semibold text-zinc-400 tabular-nums pt-1">
                          {deviceCount.toLocaleString('en-US')} تحميل
                        </span>
                      )}
                    </div>

                    <div className="space-y-2">
                      <h3 className="text-lg sm:text-xl font-extrabold text-white">
                        {device.title}
                      </h3>
                      <p className="text-xs sm:text-sm text-zinc-400 leading-relaxed">
                        {device.subtitle}
                      </p>
                    </div>
                  </div>

                  <div className="pt-6 mt-4 border-t border-white/[0.07] flex items-center justify-between gap-3">
                    <span className="text-[11px] font-medium text-zinc-500">
                      {device.compatibility}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1.5 text-xs sm:text-sm font-extrabold transition-colors whitespace-nowrap ${
                        isSelected ? 'text-[#ff4d6d]' : 'text-white group-hover:text-[#ff4d6d]'
                      }`}
                    >
                      <Download className="w-4 h-4" />
                      <span>{device.actionLabel}</span>
                    </span>
                  </div>
                </motion.button>
              );
            })}
          </div>
        </section>
      )}

      {/* Installation Guide */}
      {pageConfig.showInstallGuide && activeDeviceInfo && (
        <section className="space-y-6 pt-4 border-t border-white/[0.08]">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <h2 className="text-xl sm:text-2xl font-extrabold text-white">
                خطوات التثبيت السريعة
              </h2>
              <p className="text-xs sm:text-sm text-zinc-400 mt-1">
                دليل مبسط لتثبيت التطبيق على {activeDeviceInfo.shortLabel}
              </p>
            </div>

            {enabledDevices.length > 1 && (
              <div
                role="tablist"
                aria-label="اختيار جهاز التثبيت"
                className="inline-flex items-center p-1 rounded-xl bg-white/[0.04] border border-white/[0.08] self-start"
              >
                {enabledDevices.map((device) => {
                  const TabIcon = device.icon;
                  const active = currentDeviceId === device.id;
                  return (
                    <button
                      key={device.id}
                      role="tab"
                      type="button"
                      aria-selected={active}
                      onClick={() => setSelectedDevice(device.id)}
                      className={`tv-focusable inline-flex items-center gap-2 min-h-[40px] px-3.5 sm:px-4 rounded-lg text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
                        active ? 'bg-[#ff2442] text-white' : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      <TabIcon className="w-4 h-4" />
                      <span>{device.shortLabel}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 sm:gap-8">
            {activeDeviceInfo.steps.map((step) => (
              <div
                key={`${activeDeviceInfo.id}-${step.num}`}
                className="space-y-2.5 border-t border-white/[0.09] pt-5"
              >
                <div className="text-xs font-extrabold tracking-[0.14em] text-[#ff4d6d] tabular-nums">
                  {step.num}
                </div>
                <h3 className="text-base font-bold text-white">{step.title}</h3>
                <p className="text-xs sm:text-sm text-zinc-400 leading-relaxed">{step.detail}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Highlights */}
      {pageConfig.showHighlights && pageConfig.highlights.length > 0 && (
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 sm:gap-8 py-8 border-y border-white/[0.08]">
          {pageConfig.highlights.map((item, idx) => {
            const HighlightIcon = HIGHLIGHT_ICONS[idx % HIGHLIGHT_ICONS.length];
            return (
              <div key={`${item.title}-${idx}`} className="space-y-2.5">
                <HighlightIcon className="w-5 h-5 text-[#ff4d6d]" />
                <h3 className="text-sm sm:text-base font-bold text-white">{item.title}</h3>
                <p className="text-xs sm:text-sm text-zinc-400 leading-relaxed">{item.desc}</p>
              </div>
            );
          })}
        </section>
      )}
    </div>
  );
}
