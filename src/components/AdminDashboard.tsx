import {signInWithPopup, type User} from 'firebase/auth';
import {
  ArrowRight,
  Clapperboard,
  Download,
  Globe,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  MessageSquare,
  Palette,
  RefreshCw,
  Save,
  Share2,
  Shield,
  X,
} from 'lucide-react';
import {useCallback, useEffect, useState} from 'react';
import type {SiteSettings} from '../types.ts';
import {MIMI_ICON_URL, MIMI_LOGO_FALLBACK} from '../lib/branding.ts';
import {
  clearStaleContentCaches,
  normalizeSiteSettings,
  writeCachedSiteConfig,
} from '../lib/catalogCache.ts';
import {clearSectionClientCache} from '../lib/sectionClientCache.ts';
import {isVerifiedAdminUser, saveSiteConfigInCloud} from '../lib/cloudStore.ts';
import {auth, googleProvider} from '../lib/firebase.ts';
import {AppearanceTab} from './admin/AppearanceTab.tsx';
import {CommunitySupportTab} from './admin/CommunitySupportTab.tsx';
import {ContentTab} from './admin/ContentTab.tsx';
import {DownloadPageTab} from './admin/DownloadPageTab.tsx';
import {OverviewTab} from './admin/OverviewTab.tsx';
import {SecurityDatabaseTab} from './admin/SecurityDatabaseTab.tsx';
import {SourcesServersTab} from './admin/SourcesServersTab.tsx';
import {
  type AdminDashboardPayload,
  type AdminSectionId,
  type NotifyFn,
  safeReadJson,
} from './admin/types.ts';
import {SocialAutoPublisherTab} from './SocialAutoPublisherTab.tsx';

interface AdminDashboardProps {
  onExitAdmin: () => void;
  onSettingsUpdated?: (updated: SiteSettings) => void;
  onCatalogMutated?: () => void;
}

const NAV_ITEMS: Array<{
  id: AdminSectionId;
  label: string;
  icon: typeof LayoutDashboard;
}> = [
  {id: 'overview', label: 'نظرة عامة', icon: LayoutDashboard},
  {id: 'appearance', label: 'المظهر والانترو', icon: Palette},
  {id: 'download', label: 'صفحة التحميل', icon: Download},
  {id: 'content', label: 'المختارات والمحتوى', icon: Clapperboard},
  {id: 'sources', label: 'المصادر والسيرفرات', icon: Globe},
  {id: 'social', label: 'النشر التلقائي', icon: Share2},
  {id: 'community', label: 'التعليقات والدعم', icon: MessageSquare},
  {id: 'system', label: 'الأمان وقاعدة البيانات', icon: Shield},
];

const inputCls =
  'w-full h-11 px-3.5 rounded-xl bg-[#070306] border border-white/[0.1] focus:border-[#ff1f4b] focus:outline-none text-sm text-white placeholder:text-zinc-600 transition-colors';

export function AdminDashboard({
  onExitAdmin,
  onSettingsUpdated,
  onCatalogMutated,
}: AdminDashboardProps) {
  const [checkingSession, setCheckingSession] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [username, setUsername] = useState('');

  // Login / Setup form
  const [loginUser, setLoginUser] = useState('');
  const [loginPass, setLoginPass] = useState('');
  const [authError, setAuthError] = useState('');
  const [authBusy, setAuthBusy] = useState(false);

  // Dashboard state
  const [activeSection, setActiveSection] = useState<AdminSectionId>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [dashboard, setDashboard] = useState<AdminDashboardPayload | null>(null);
  const [loadingDash, setLoadingDash] = useState(false);
  const [settingsDraft, setSettingsDraft] = useState<SiteSettings | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [toast, setToast] = useState<{tone: 'ok' | 'err'; message: string} | null>(null);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [cloudUser, setCloudUser] = useState<User | null>(auth.currentUser);

  useEffect(() => {
    const unsub = auth.onAuthStateChanged((user) => {
      setCloudUser(user);
    });
    return () => unsub();
  }, []);

  // Ensure no leftover scroll lock from intro/modals can freeze Admin touch scrolling
  useEffect(() => {
    document.body.style.overflow = '';
    document.documentElement.style.overflow = '';
    window.scrollTo(0, 0);
    return () => {
      document.body.style.overflow = '';
      document.documentElement.style.overflow = '';
    };
  }, []);

  // Lock background scroll only while the mobile drawer is actively open
  useEffect(() => {
    if (!mobileMenuOpen) {
      document.body.style.overflow = '';
      return;
    }
    if (window.innerWidth < 1024) {
      document.body.style.overflow = 'hidden';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [mobileMenuOpen]);

  const notify: NotifyFn = useCallback((tone, message) => {
    setToast({tone, message});
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const loadDashboard = useCallback(async () => {
    setLoadingDash(true);
    try {
      const res = await fetch('/api/admin/dashboard', {credentials: 'include'});
      if (res.status === 401) {
        setAuthenticated(false);
        return;
      }
      if (!res.ok) {
        notify('err', 'تعذر تحميل بيانات لوحة التحكم');
        return;
      }
      const data = await safeReadJson<AdminDashboardPayload>(res);
      if (data?.ok) {
        const normalized = normalizeSiteSettings(data.snapshot.settings, data.snapshot.settings);
        setDashboard({
          ...data,
          snapshot: {...data.snapshot, settings: normalized},
        });
        setSettingsDraft(normalized);
      }
    } catch {
      notify('err', 'تعذر الاتصال بالخادم');
    } finally {
      setLoadingDash(false);
    }
  }, [notify]);

  useEffect(() => {
    let active = true;
    fetch('/api/admin/session', {credentials: 'include'})
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (!active) return;
        if (json?.authenticated) {
          setAuthenticated(true);
          setUsername(json.username || 'admin');
          setNeedsSetup(false);
          void loadDashboard();
        } else {
          setAuthenticated(false);
          setNeedsSetup(Boolean(json?.needsSetup));
        }
      })
      .catch(() => {
        if (active) setAuthError('تعذر التحقق من الجلسة الحالية');
      })
      .finally(() => {
        if (active) setCheckingSession(false);
      });
    return () => {
      active = false;
    };
  }, [loadDashboard]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    if (!loginUser.trim() || !loginPass) {
      setAuthError('أدخل اسم المستخدم وكلمة المرور');
      return;
    }
    setAuthBusy(true);
    try {
      const endpoint = needsSetup ? '/api/admin/setup' : '/api/admin/login';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        credentials: 'include',
        body: JSON.stringify({username: loginUser.trim(), password: loginPass}),
      });
      const json = await safeReadJson<{ok?: boolean; error?: string; username?: string}>(res);
      if (!res.ok || !json?.ok) {
        setAuthError(json?.error || 'فشل تسجيل الدخول');
        return;
      }
      setAuthenticated(true);
      setNeedsSetup(false);
      setUsername(json.username || loginUser.trim());
      setLoginPass('');
      await loadDashboard();
    } catch {
      setAuthError('تعذر الاتصال بالخادم');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogout = async () => {
    try {
      await fetch('/api/admin/logout', {method: 'POST', credentials: 'include'});
    } catch {
      // ignore
    }
    setAuthenticated(false);
    setDashboard(null);
    setSettingsDraft(null);
  };

  const handleSaveSettings = useCallback(
    async (override?: SiteSettings) => {
      const target = override || settingsDraft;
      if (!target) return;
      setSavingSettings(true);
      try {
        const res = await fetch('/api/admin/settings', {
          method: 'PUT',
          headers: {'Content-Type': 'application/json'},
          credentials: 'include',
          body: JSON.stringify(target),
        });
        const json = await safeReadJson<{ok?: boolean; error?: string; settings?: SiteSettings}>(res);
        if (!res.ok || !json?.ok) {
          notify('err', json?.error || 'تعذر حفظ الإعدادات');
          return;
        }
        const saved = normalizeSiteSettings(json.settings || target, target);
        setSettingsDraft(saved);
        setDashboard((prev) =>
          prev ? {...prev, snapshot: {...prev.snapshot, settings: saved}} : prev,
        );
        writeCachedSiteConfig(saved);
        onSettingsUpdated?.(saved);

        if (cloudUser && isVerifiedAdminUser(cloudUser)) {
          void saveSiteConfigInCloud(cloudUser, saved).catch(() => {});
        }
        notify('ok', 'تم حفظ الإعدادات وتحديث المنصة');
      } catch {
        notify('err', 'تعذر الاتصال بالخادم أثناء الحفظ');
      } finally {
        setSavingSettings(false);
      }
    },
    [settingsDraft, notify, onSettingsUpdated, cloudUser],
  );

  const isSettingsDirty = Boolean(
    settingsDraft &&
      dashboard?.snapshot?.settings &&
      JSON.stringify(settingsDraft) !== JSON.stringify(dashboard.snapshot.settings),
  );

  const handleExitAdminSafe = useCallback(async () => {
    if (isSettingsDirty && settingsDraft && !savingSettings) {
      await handleSaveSettings(settingsDraft);
    }
    onExitAdmin();
  }, [isSettingsDirty, settingsDraft, savingSettings, handleSaveSettings, onExitAdmin]);

  const handleForceSync = useCallback(async () => {
    setBusyAction('sync');
    try {
      const res = await fetch('/api/admin/sync', {
        method: 'POST',
        credentials: 'include',
      });
      const json = await safeReadJson<{ok?: boolean; error?: string}>(res);
      if (!res.ok || !json?.ok) {
        notify('err', json?.error || 'تعذر تحديث الكتالوج');
        return;
      }
      await loadDashboard();
      onCatalogMutated?.();
      notify('ok', 'تم تحديث الكتالوج بنجاح');
    } catch {
      notify('err', 'تعذر الاتصال بالخادم');
    } finally {
      setBusyAction(null);
    }
  }, [loadDashboard, onCatalogMutated, notify]);

  const handleRunDedupe = useCallback(async () => {
    setBusyAction('dedupe');
    try {
      const res = await fetch('/api/admin/dedupe/run', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        credentials: 'include',
        body: JSON.stringify({dryRun: false}),
      });
      const json = await safeReadJson<{
        ok?: boolean;
        error?: string;
        report?: {totalRemoved?: number};
      }>(res);
      if (!res.ok || !json?.ok) {
        notify('err', json?.error || 'تعذر تنظيف التكرارات');
        return;
      }
      const removed = json.report?.totalRemoved ?? 0;
      await loadDashboard();
      onCatalogMutated?.();
      notify('ok', `تم حذف ${removed} عنصر مكرر`);
    } catch {
      notify('err', 'تعذر الاتصال بالخادم');
    } finally {
      setBusyAction(null);
    }
  }, [loadDashboard, onCatalogMutated, notify]);

  const handleConfirmReset = useCallback(async () => {
    setBusyAction('reset');
    try {
      const res = await fetch('/api/admin/database/reset', {
        method: 'POST',
        credentials: 'include',
      });
      const json = await safeReadJson<{ok?: boolean; error?: string}>(res);
      if (!res.ok || !json?.ok) {
        notify('err', json?.error || 'تعذر تصفير الكاش والسجلات');
        return;
      }
      clearStaleContentCaches();
      clearSectionClientCache();
      setConfirmResetOpen(false);
      await loadDashboard();
      notify('ok', 'تم تصفير الكاش والسجلات القديمة بنجاح');
    } catch {
      notify('err', 'تعذر الاتصال بالخادم');
    } finally {
      setBusyAction(null);
    }
  }, [loadDashboard, notify]);

  const handleSignInGoogle = useCallback(async () => {
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      setCloudUser(cred.user);
      if (isVerifiedAdminUser(cred.user)) {
        notify('ok', 'تم ربط حساب الإدارة السحابي بنجاح');
      } else {
        notify('err', 'هذا الحساب غير مصرح له كمالك سحابي للمنصة');
      }
    } catch {
      notify('err', 'تم إلغاء أو تعذر تسجيل الدخول بحساب Google');
    }
  }, [notify]);

  const currentNav = NAV_ITEMS.find((n) => n.id === activeSection) || NAV_ITEMS[0];

  if (checkingSession) {
    return (
      <div
        dir="rtl"
        className="min-h-dvh bg-[#060305] text-zinc-400 flex items-center justify-center text-sm"
      >
        جارٍ التحقق من جلسة الإدارة...
      </div>
    );
  }

  if (!authenticated) {
    return (
      <div
        dir="rtl"
        className="min-h-dvh bg-[#060305] text-white flex flex-col items-center justify-center p-4"
      >
        <div className="w-full max-w-sm rounded-2xl bg-[#10060b] border border-[#ff1f4b]/20 shadow-[0_24px_60px_-20px_rgba(255,31,75,0.22)] p-7 space-y-6">
          <div className="flex flex-col items-center text-center gap-3">
            <img
              src={MIMI_ICON_URL}
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).src = MIMI_LOGO_FALLBACK;
              }}
              alt="ميمي"
              className="h-11 w-auto object-contain drop-shadow-[0_4px_18px_rgba(255,31,75,0.4)]"
            />
            <div>
              <h1 className="text-lg font-bold text-white">
                {needsSetup ? 'إعداد حساب الإدارة' : 'لوحة إدارة ميمي'}
              </h1>
              <p className="text-xs text-zinc-400 mt-1">
                {needsSetup
                  ? 'أنشئ اسم المستخدم وكلمة المرور للوصول إلى لوحة التحكم.'
                  : 'سجّل الدخول لإدارة المنصة والمحتوى وقواعد البيانات.'}
              </p>
            </div>
          </div>

          <form onSubmit={handleAuthSubmit} className="space-y-3.5">
            <label className="block space-y-1.5 text-xs text-zinc-400">
              <span>اسم المستخدم</span>
              <input
                type="text"
                autoComplete="username"
                value={loginUser}
                onChange={(e) => setLoginUser(e.target.value)}
                placeholder="admin"
                className={inputCls}
              />
            </label>
            <label className="block space-y-1.5 text-xs text-zinc-400">
              <span>كلمة المرور</span>
              <input
                type="password"
                autoComplete={needsSetup ? 'new-password' : 'current-password'}
                value={loginPass}
                onChange={(e) => setLoginPass(e.target.value)}
                placeholder="••••••••"
                className={inputCls}
              />
            </label>

            {authError && (
              <div className="rounded-lg bg-red-500/10 border border-red-500/25 px-3 py-2 text-xs text-red-300">
                {authError}
              </div>
            )}

            <button
              type="submit"
              disabled={authBusy}
              className="w-full h-11 rounded-lg bg-[#ff1f4b] hover:bg-[#ff3b61] text-white font-extrabold text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
            >
              <Lock className="w-4 h-4" />
              {authBusy ? 'جارٍ التحقق...' : needsSetup ? 'إنشاء الحساب والدخول' : 'تسجيل الدخول'}
            </button>
          </form>

          <button
            type="button"
            onClick={onExitAdmin}
            className="w-full h-10 rounded-lg border border-white/[0.08] hover:bg-white/[0.04] text-xs font-medium text-zinc-300 flex items-center justify-center gap-1.5 transition-colors"
          >
            <ArrowRight className="w-3.5 h-3.5" />
            العودة إلى الموقع
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      dir="rtl"
      data-no-gesture="true"
      className="min-h-dvh bg-[#060305] text-zinc-100 flex flex-col lg:flex-row w-full touch-pan-y"
    >
      {/* Mobile Sidebar Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/70 lg:hidden touch-none"
          onClick={() => setMobileMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 right-0 z-50 w-64 max-w-[82vw] bg-[#10060b] border-l border-[#ff1f4b]/15 flex flex-col transition-transform duration-200 lg:sticky lg:top-0 lg:h-dvh lg:translate-x-0 lg:pointer-events-auto lg:visible lg:shrink-0 ${
          mobileMenuOpen
            ? 'translate-x-0 pointer-events-auto visible'
            : 'translate-x-full pointer-events-none invisible'
        }`}
      >
        <div className="h-16 px-4 border-b border-white/[0.08] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src={MIMI_ICON_URL}
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).src = MIMI_LOGO_FALLBACK;
              }}
              alt="ميمي"
              className="h-7 w-auto object-contain shrink-0 drop-shadow-[0_2px_10px_rgba(255,31,75,0.4)]"
            />
            <div className="min-w-0">
              <div className="text-xs font-bold text-[#ff8fa3] truncate">لوحة الإدارة</div>
              <div className="text-[11px] text-zinc-400 truncate">{username}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="lg:hidden p-1.5 rounded-lg text-zinc-400 hover:bg-white/[0.06]"
            aria-label="إغلاق القائمة"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto overscroll-contain touch-pan-y p-3 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveSection(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`w-full h-10 px-3 rounded-xl flex items-center gap-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#FF2442] text-white font-extrabold shadow-[0_6px_18px_-6px_rgba(255,36,66,0.7)]'
                    : 'text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-100'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-white/[0.07] space-y-1.5 shrink-0">
          <button
            type="button"
            onClick={() => void handleExitAdminSafe()}
            className="w-full h-9 px-3 rounded-xl border border-white/[0.08] hover:bg-white/[0.05] text-xs font-medium text-zinc-200 flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
          >
            <ArrowRight className="w-3.5 h-3.5" />
            {isSettingsDirty ? 'حفظ وعرض الموقع' : 'عرض الموقع'}
          </button>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="w-full h-9 px-3 rounded-xl hover:bg-red-500/10 text-xs font-medium text-zinc-400 hover:text-red-300 flex items-center justify-center gap-2 whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            تسجيل الخروج
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 h-16 px-4 sm:px-6 bg-[#0E0D12]/90 backdrop-blur-xl border-b border-white/[0.08] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-white/[0.08] text-zinc-300 hover:bg-white/[0.05] shrink-0"
              aria-label="فتح القائمة"
            >
              <Menu className="w-4 h-4" />
            </button>
            <h1 className="text-base font-extrabold text-white truncate">{currentNav.label}</h1>
            <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-md bg-[#F5B700]/15 border border-[#F5B700]/35 text-[#F5B700] text-[10.5px] font-mono-nums font-bold shrink-0">
              3iskk.xyz
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {(activeSection === 'appearance' || activeSection === 'sources' || isSettingsDirty) &&
            settingsDraft ? (
              <button
                type="button"
                disabled={savingSettings}
                onClick={() => void handleSaveSettings()}
                className={`h-9 px-4 rounded-xl text-white font-extrabold text-xs flex items-center gap-2 whitespace-nowrap disabled:opacity-50 cursor-pointer ${
                  isSettingsDirty
                    ? 'bg-emerald-600 hover:bg-emerald-500 shadow-[0_6px_18px_-6px_rgba(16,185,129,0.65)]'
                    : 'bg-[#FF2442] hover:bg-[#ff4a65]'
                }`}
              >
                <Save className="w-3.5 h-3.5" />
                {savingSettings
                  ? 'جارٍ الحفظ...'
                  : isSettingsDirty
                    ? 'حفظ التغييرات الآن'
                    : 'حفظ الإعدادات'}
              </button>
            ) : (
              <button
                type="button"
                disabled={busyAction === 'sync' || loadingDash}
                onClick={() => void handleForceSync()}
                className="h-9 px-4 rounded-xl bg-[#FF2442] hover:bg-[#ff4a65] text-white font-extrabold text-xs flex items-center gap-2 whitespace-nowrap disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${busyAction === 'sync' ? 'animate-spin' : ''}`}
                />
                تحديث الكتالوج
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 pb-14 max-w-6xl w-full mx-auto space-y-5 touch-pan-y">
          {toast && (
            <div
              role="status"
              className={`rounded-xl px-4 py-3 text-sm font-medium border flex items-center justify-between gap-3 ${
                toast.tone === 'ok'
                  ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-200'
                  : 'bg-red-500/10 border-red-500/25 text-red-200'
              }`}
            >
              <span>{toast.message}</span>
              <button
                type="button"
                onClick={() => setToast(null)}
                className="text-current opacity-70 hover:opacity-100 shrink-0"
                aria-label="إغلاق التنبيه"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {loadingDash && !dashboard ? (
            <div className="py-20 text-center text-sm text-zinc-500">
              جارٍ تحميل بيانات المنصة...
            </div>
          ) : !dashboard || !settingsDraft ? (
            <div className="py-16 text-center space-y-3">
              <p className="text-sm text-zinc-400">تعذر تحميل بيانات لوحة التحكم.</p>
              <button
                type="button"
                onClick={() => void loadDashboard()}
                className="h-9 px-4 rounded-lg bg-[#ff1f4b] text-white font-extrabold text-xs"
              >
                إعادة المحاولة
              </button>
            </div>
          ) : (
            <>
              {activeSection === 'overview' && (
                <OverviewTab
                  data={dashboard}
                  busyAction={busyAction}
                  onForceSync={handleForceSync}
                  onRunDedupe={handleRunDedupe}
                  onResetCache={async () => setConfirmResetOpen(true)}
                  onNavigate={setActiveSection}
                />
              )}

              {activeSection === 'appearance' && (
                <AppearanceTab
                  settings={settingsDraft}
                  saving={savingSettings}
                  onChange={setSettingsDraft}
                  onSave={handleSaveSettings}
                  onNotify={notify}
                />
              )}

              {activeSection === 'download' && (
                <DownloadPageTab
                  onNotify={notify}
                  onExitToDownload={onExitAdmin}
                />
              )}

              {activeSection === 'content' && (
                <ContentTab
                  snapshot={dashboard.snapshot}
                  onRefresh={loadDashboard}
                  onCatalogMutated={onCatalogMutated}
                  onNotify={notify}
                />
              )}

              {activeSection === 'sources' && (
                <SourcesServersTab
                  externalSources={dashboard.snapshot.externalSources}
                  settings={settingsDraft}
                  savingSettings={savingSettings}
                  onChangeSettings={setSettingsDraft}
                  onSaveSettings={handleSaveSettings}
                  onRefresh={loadDashboard}
                  onCatalogMutated={onCatalogMutated}
                  onNotify={notify}
                />
              )}

              {activeSection === 'social' && (
                <SocialAutoPublisherTab
                  onToast={(message, tone) => notify(tone || 'ok', message)}
                />
              )}

              {activeSection === 'community' && <CommunitySupportTab onNotify={notify} />}

              {activeSection === 'system' && (
                <SecurityDatabaseTab
                  data={dashboard}
                  username={username}
                  cloudUser={cloudUser}
                  onUsernameUpdated={setUsername}
                  onRefresh={loadDashboard}
                  onSignInGoogle={handleSignInGoogle}
                  onNotify={notify}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Confirmation Modal for Overview Cache/Log Reset */}
      {confirmResetOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 overflow-y-auto flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl bg-[#10060b] border border-white/[0.1] p-6 space-y-4">
            <h3 className="text-base font-bold text-white">تأكيد تصفير الكاش والسجلات</h3>
            <p className="text-sm text-zinc-400 leading-relaxed">
              سيتم تفريغ ذاكرة التخزين المؤقت في الخادم والمتصفح وإعادة بناء الفهرس من المصدر الرئيسي
              مع الحفاظ التام على حسابات المستخدمين والمفضلة وسجل المشاهدة.
            </p>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={busyAction === 'reset'}
                onClick={() => setConfirmResetOpen(false)}
                className="h-9 px-4 rounded-lg border border-white/[0.1] hover:bg-white/[0.05] text-xs font-semibold text-zinc-200"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={busyAction === 'reset'}
                onClick={() => void handleConfirmReset()}
                className="h-9 px-4 rounded-lg bg-[#ff1f4b] hover:bg-[#ff3b61] text-white font-extrabold text-xs disabled:opacity-50"
              >
                {busyAction === 'reset' ? 'جارٍ التنفيذ...' : 'نعم، تصفير الآن'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
