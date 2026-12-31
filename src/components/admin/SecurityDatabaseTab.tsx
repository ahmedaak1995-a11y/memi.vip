import {type User} from 'firebase/auth';
import {
  Check,
  Code2,
  Copy,
  Database,
  Download,
  FileCode2,
  KeyRound,
  Lock,
  Radio,
  Shield,
  Smartphone,
  Trash2,
  Tv,
} from 'lucide-react';
import {useEffect, useState} from 'react';
import type {AdminSnapshot, AndroidBridgeSettings} from '../../types.ts';
import {clearStaleContentCaches} from '../../lib/catalogCache.ts';
import {
  formatCloudErrorMessage,
  isVerifiedAdminUser,
  saveSiteConfigInCloud,
} from '../../lib/cloudStore.ts';
import {ApiDocsView} from '../ApiDocsView.tsx';
import {type AdminDashboardPayload, type NotifyFn, safeReadJson} from './types.ts';

interface SecurityDatabaseTabProps {
  data: AdminDashboardPayload;
  username: string;
  cloudUser: User | null;
  onUsernameUpdated: (next: string) => void;
  onRefresh: () => Promise<void>;
  onSignInGoogle: () => Promise<void>;
  onNotify: NotifyFn;
}

const inputCls =
  'w-full h-10 px-3 rounded-lg bg-[#0c0508] border border-white/[0.1] focus:border-[#ff1f4b] focus:outline-none text-sm text-zinc-100 placeholder:text-zinc-600 transition-colors';

export function SecurityDatabaseTab({
  data,
  username,
  cloudUser,
  onUsernameUpdated,
  onRefresh,
  onSignInGoogle,
  onNotify,
}: SecurityDatabaseTabProps) {
  const {snapshot} = data;

  // Credentials
  const [currentPassword, setCurrentPassword] = useState('');
  const [newUsername, setNewUsername] = useState(username);
  const [newPassword, setNewPassword] = useState('');
  const [savingCreds, setSavingCreds] = useState(false);

  // API Key
  const [permanentKey, setPermanentKey] = useState('');
  const [copiedKey, setCopiedKey] = useState(false);
  const [customKeyDraft, setCustomKeyDraft] = useState('');
  const [savingKey, setSavingKey] = useState(false);
  const [showApiDocs, setShowApiDocs] = useState(false);

  // Android Bridge
  const [bridge, setBridge] = useState<AndroidBridgeSettings>(snapshot.androidBridge);
  const [savingBridge, setSavingBridge] = useState(false);
  const [copiedItemId, setCopiedItemId] = useState<string | null>(null);

  // Sync & Reset
  const [syncingCloud, setSyncingCloud] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [resettingDb, setResettingDb] = useState(false);

  useEffect(() => {
    setNewUsername(username);
  }, [username]);

  useEffect(() => {
    setBridge(snapshot.androidBridge);
  }, [snapshot.androidBridge]);

  useEffect(() => {
    let active = true;
    fetch('/api/admin/permanent-key', {credentials: 'include'})
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (active && json?.ok && typeof json.apiKey === 'string') {
          setPermanentKey(json.apiKey);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const handleChangeCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPassword || !newPassword) {
      onNotify('err', 'أدخل كلمة المرور الحالية والجديدة');
      return;
    }
    setSavingCreds(true);
    try {
      const res = await fetch('/api/admin/change-password', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        credentials: 'include',
        body: JSON.stringify({
          currentPassword,
          newUsername: newUsername.trim() || username,
          newPassword,
        }),
      });
      const json = await safeReadJson<{ok?: boolean; error?: string; username?: string}>(res);
      if (!res.ok || !json?.ok) {
        onNotify('err', json?.error || 'تعذر تحديث بيانات الدخول');
        return;
      }
      setCurrentPassword('');
      setNewPassword('');
      if (json.username) onUsernameUpdated(json.username);
      onNotify('ok', 'تم تحديث بيانات حساب الإدارة');
    } catch {
      onNotify('err', 'تعذر الاتصال بالخادم');
    } finally {
      setSavingCreds(false);
    }
  };

  const handleCopyKey = async () => {
    if (!permanentKey) return;
    try {
      await navigator.clipboard.writeText(permanentKey);
      setCopiedKey(true);
      setTimeout(() => setCopiedKey(false), 1800);
      onNotify('ok', 'تم نسخ مفتاح API');
    } catch {
      onNotify('err', 'تعذر النسخ التلقائي');
    }
  };

  const handleCopyValue = async (id: string, value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedItemId(id);
      setTimeout(() => setCopiedItemId((prev) => (prev === id ? null : prev)), 1800);
      onNotify('ok', `تم نسخ رابط ${label}`);
    } catch {
      onNotify('err', 'تعذر النسخ التلقائي');
    }
  };

  const handleSetCustomKey = async (e: React.FormEvent) => {
    e.preventDefault();
    const key = customKeyDraft.trim();
    if (!key) return;
    setSavingKey(true);
    try {
      const res = await fetch('/api/admin/api-key/set', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        credentials: 'include',
        body: JSON.stringify({key}),
      });
      const json = await safeReadJson<{ok?: boolean; error?: string}>(res);
      if (!res.ok || !json?.ok) {
        onNotify('err', json?.error || 'تعذر حفظ المفتاح');
        return;
      }
      setPermanentKey(key);
      setCustomKeyDraft('');
      await onRefresh();
      onNotify('ok', 'تم تحديث مفتاح API الدائم');
    } catch {
      onNotify('err', 'تعذر الاتصال بالخادم');
    } finally {
      setSavingKey(false);
    }
  };

  const handleSaveBridge = async () => {
    setSavingBridge(true);
    try {
      const res = await fetch('/api/admin/android-bridge', {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        credentials: 'include',
        body: JSON.stringify(bridge),
      });
      const json = await safeReadJson<{
        ok?: boolean;
        error?: string;
        androidBridge?: AndroidBridgeSettings;
      }>(res);
      if (!res.ok || !json?.ok) {
        onNotify('err', json?.error || 'تعذر حفظ إعدادات Android');
        return;
      }
      if (json.androidBridge) setBridge(json.androidBridge);
      onNotify('ok', 'تم حفظ إعدادات تطبيق Android');
    } catch {
      onNotify('err', 'تعذر الاتصال بالخادم');
    } finally {
      setSavingBridge(false);
    }
  };

  const handleRotateBridgeToken = async () => {
    setSavingBridge(true);
    try {
      const res = await fetch('/api/admin/android-bridge/rotate-token', {
        method: 'POST',
        credentials: 'include',
      });
      const json = await safeReadJson<{
        ok?: boolean;
        error?: string;
        androidBridge?: AndroidBridgeSettings;
      }>(res);
      if (!res.ok || !json?.ok) {
        onNotify('err', json?.error || 'تعذر تدوير الرمز');
        return;
      }
      if (json.androidBridge) setBridge(json.androidBridge);
      onNotify('ok', 'تم تدوير رمز المزامنة لتطبيق Android');
    } catch {
      onNotify('err', 'تعذر الاتصال بالخادم');
    } finally {
      setSavingBridge(false);
    }
  };

  const [copyingBlueprint, setCopyingBlueprint] = useState(false);

  const handleCopyBlueprint = async () => {
    setCopyingBlueprint(true);
    try {
      const res = await fetch('/api/admin/export-android-blueprint?format=md', {
        credentials: 'include',
      });
      if (!res.ok) {
        onNotify('err', 'تعذر تجهيز ملف البناء الكامل للنسخ');
        return;
      }
      const md = await res.text();
      await navigator.clipboard.writeText(md);
      onNotify('ok', 'تم نسخ ملف بناء تطبيق الأندرويد الكامل — الصقه مباشرة في Google AI Studio');
    } catch {
      onNotify('err', 'تعذر النسخ التلقائي — يمكنك تحميل ملف .md مباشرة');
    } finally {
      setCopyingBlueprint(false);
    }
  };

  const handleSyncFirestore = async () => {
    if (!cloudUser || !isVerifiedAdminUser(cloudUser)) {
      onNotify('err', 'سجّل الدخول بحساب Google الإداري المعتمد للمزامنة مع Firestore');
      return;
    }
    setSyncingCloud(true);
    try {
      await saveSiteConfigInCloud(cloudUser, snapshot.settings);
      onNotify('ok', 'تم رفع الإعدادات إلى Firestore بنجاح');
    } catch (err) {
      onNotify('err', formatCloudErrorMessage(err));
    } finally {
      setSyncingCloud(false);
    }
  };

  const handleResetDatabaseAndCache = async () => {
    setResettingDb(true);
    try {
      const res = await fetch('/api/admin/database/reset', {
        method: 'POST',
        credentials: 'include',
      });
      const json = await safeReadJson<{ok?: boolean; error?: string}>(res);
      if (!res.ok || !json?.ok) {
        onNotify('err', json?.error || 'تعذر تنظيف الكاش وقاعدة البيانات');
        return;
      }
      clearStaleContentCaches();
      setConfirmResetOpen(false);
      await onRefresh();
      onNotify('ok', 'تم تفريغ الكاش والسجلات القديمة بنجاح مع الإبقاء على بيانات المستخدمين');
    } catch {
      onNotify('err', 'تعذر الاتصال بالخادم');
    } finally {
      setResettingDb(false);
    }
  };

  const isCloudAdmin = Boolean(cloudUser && isVerifiedAdminUser(cloudUser));

  return (
    <div className="space-y-6">
      {/* Database Sync & Reset */}
      <section className="rounded-xl bg-[#111118] border border-white/[0.07] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/[0.06] pb-3">
          <div>
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <Database className="w-4 h-4 text-[#ff1f4b]" />
              قواعد البيانات والكاش
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5 tabular-nums">
              عناصر الكاش الحالية: {data.system.cacheEntries} · Node {data.system.nodeVersion}
            </p>
          </div>
          {!isCloudAdmin && (
            <button
              type="button"
              onClick={() => void onSignInGoogle()}
              className="h-9 px-3.5 rounded-lg border border-white/[0.1] hover:bg-white/[0.05] text-xs font-semibold text-zinc-100 whitespace-nowrap"
            >
              ربط حساب Google الإداري
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            disabled={syncingCloud}
            onClick={() => void handleSyncFirestore()}
            className="h-11 px-4 rounded-lg border border-white/[0.1] hover:bg-white/[0.04] text-sm font-semibold text-zinc-100 flex items-center justify-center gap-2 whitespace-nowrap disabled:opacity-50"
          >
            <Shield className={`w-4 h-4 ${syncingCloud ? 'animate-spin' : ''}`} />
            مزامنة Firestore
          </button>

          <button
            type="button"
            onClick={() => setConfirmResetOpen(true)}
            className="h-11 px-4 rounded-lg border border-red-500/30 text-red-300 hover:bg-red-500/10 text-sm font-semibold flex items-center justify-center gap-2 whitespace-nowrap"
          >
            <Trash2 className="w-4 h-4" />
            تصفير الكاش والسجلات
          </button>
        </div>

        {cloudUser && (
          <p className="text-xs text-zinc-400">
            حساب السحابة المرتبط: <span className="text-zinc-200">{cloudUser.email}</span>
          </p>
        )}
      </section>

      {/* Admin Credentials */}
      <section className="rounded-xl bg-[#111118] border border-white/[0.07] p-5 space-y-4">
        <h2 className="text-sm font-bold text-white flex items-center gap-2 border-b border-white/[0.06] pb-3">
          <Lock className="w-4 h-4 text-[#ff1f4b]" />
          بيانات دخول لوحة التحكم
        </h2>
        <form onSubmit={handleChangeCredentials} className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <input
            type="text"
            value={newUsername}
            onChange={(e) => setNewUsername(e.target.value)}
            placeholder="اسم المستخدم الجديد"
            className={inputCls}
          />
          <input
            type="password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            placeholder="كلمة المرور الحالية"
            className={inputCls}
          />
          <input
            type="password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="كلمة المرور الجديدة"
            className={inputCls}
          />
          <div className="md:col-span-3 flex justify-end">
            <button
              type="submit"
              disabled={savingCreds}
              className="h-10 px-5 rounded-lg bg-[#ff1f4b] hover:bg-[#ff3b61] text-white font-bold text-sm whitespace-nowrap disabled:opacity-50"
            >
              {savingCreds ? 'جارٍ التحديث...' : 'تحديث بيانات الدخول'}
            </button>
          </div>
        </form>
      </section>

      {/* Permanent API Key & Docs */}
      <section className="rounded-xl bg-[#111118] border border-white/[0.07] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-white/[0.06] pb-3">
          <h2 className="text-sm font-bold text-white flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-[#ff1f4b]" />
            مفتاح API الدائم
          </h2>
          <button
            type="button"
            onClick={() => setShowApiDocs((v) => !v)}
            className="h-8 px-3 rounded-lg border border-white/[0.1] hover:bg-white/[0.05] text-xs font-medium text-zinc-200 flex items-center gap-1.5 whitespace-nowrap"
          >
            <Code2 className="w-3.5 h-3.5" />
            {showApiDocs ? 'إخفاء التوثيق' : 'عرض توثيق API'}
          </button>
        </div>

        <div className="flex gap-2">
          <input
            type="text"
            dir="ltr"
            readOnly
            value={permanentKey || data.system.permanentApiKeyMeta.maskedPreview || 'غير متوفر'}
            className={`${inputCls} font-mono text-xs`}
          />
          <button
            type="button"
            onClick={() => void handleCopyKey()}
            disabled={!permanentKey}
            className="h-10 px-3.5 rounded-lg border border-white/[0.1] hover:bg-white/[0.05] text-zinc-200 text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-40"
          >
            {copiedKey ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
            نسخ
          </button>
        </div>

        <form onSubmit={handleSetCustomKey} className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            dir="ltr"
            value={customKeyDraft}
            onChange={(e) => setCustomKeyDraft(e.target.value)}
            placeholder="تعيين مفتاح مخصص جديد..."
            className={inputCls}
          />
          <button
            type="submit"
            disabled={savingKey || !customKeyDraft.trim()}
            className="h-10 px-4 rounded-lg border border-white/[0.1] hover:bg-white/[0.05] text-xs font-semibold text-zinc-100 whitespace-nowrap shrink-0 disabled:opacity-40"
          >
            {savingKey ? 'جارٍ الحفظ...' : 'تحديث المفتاح'}
          </button>
        </form>

        {showApiDocs && (
          <div className="pt-4 border-t border-white/[0.06]">
            <ApiDocsView embedded permanentApiKey={permanentKey} />
          </div>
        )}
      </section>

      {/* Android Bridge */}
      <section className="rounded-xl bg-[#111118] border border-white/[0.07] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-white/[0.06] pb-3">
          <h2 className="text-sm font-bold text-white flex items-center gap-2">
            <Smartphone className="w-4 h-4 text-[#ff1f4b]" />
            ربط تطبيق Android
          </h2>
          <span className="text-xs text-zinc-400 tabular-nums">
            متصلون الآن: {data.system.liveAndroidClients}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <label className="space-y-1.5 text-xs text-zinc-400">
            <span>معرّف الحزمة (Package Name)</span>
            <input
              type="text"
              dir="ltr"
              value={bridge.packageName}
              onChange={(e) => setBridge({...bridge, packageName: e.target.value})}
              className={inputCls}
            />
          </label>
          <label className="space-y-1.5 text-xs text-zinc-400">
            <span>الحد الأدنى للإصدار (Version Code)</span>
            <input
              type="number"
              min={1}
              value={bridge.minVersionCode}
              onChange={(e) =>
                setBridge({...bridge, minVersionCode: Number(e.target.value) || 1})
              }
              className={`${inputCls} tabular-nums`}
            />
          </label>
          <label className="flex items-center gap-2.5 text-sm text-zinc-200 cursor-pointer">
            <input
              type="checkbox"
              checked={bridge.enabled}
              onChange={(e) => setBridge({...bridge, enabled: e.target.checked})}
              className="accent-[#ff1f4b] w-4 h-4"
            />
            تفعيل المزامنة الصامتة
          </label>
          <label className="flex items-center gap-2.5 text-sm text-zinc-200 cursor-pointer">
            <input
              type="checkbox"
              checked={bridge.requireToken}
              onChange={(e) => setBridge({...bridge, requireToken: e.target.checked})}
              className="accent-[#ff1f4b] w-4 h-4"
            />
            طلب رمز التحقق (Token)
          </label>
        </div>

        <div className="flex flex-wrap gap-2 justify-end pt-1">
          <button
            type="button"
            disabled={savingBridge}
            onClick={() => void handleRotateBridgeToken()}
            className="h-9 px-3.5 rounded-lg border border-white/[0.1] hover:bg-white/[0.05] text-xs font-medium text-zinc-200 whitespace-nowrap disabled:opacity-50"
          >
            تدوير الرمز
          </button>
          <button
            type="button"
            disabled={savingBridge}
            onClick={() => void handleSaveBridge()}
            className="h-9 px-4 rounded-lg bg-[#ff1f4b] hover:bg-[#ff3b61] text-white font-bold text-xs whitespace-nowrap disabled:opacity-50"
          >
            {savingBridge ? 'جارٍ الحفظ...' : 'حفظ الإعدادات'}
          </button>
        </div>

        {/* Complete Ready-to-Send Google AI Studio Android Build Pack */}
        <div className="pt-5 mt-2 border-t border-white/[0.07] space-y-5">
          <div className="rounded-2xl bg-gradient-to-l from-[#ff1f4b]/14 via-[#14070d] to-[#0c0508] border border-[#ff1f4b]/35 p-4 sm:p-5 space-y-3.5 shadow-[0_14px_34px_-18px_rgba(255,31,75,0.4)]">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="space-y-1">
                <h3 className="text-sm sm:text-base font-extrabold text-white flex items-center gap-2">
                  <Smartphone className="w-4 h-4 text-[#ff6b86]" />
                  ملف بناء تطبيق الأندرويد الكامل (جاهز للإرسال إلى Google AI Studio)
                </h3>
                <p className="text-xs text-zinc-300 leading-relaxed max-w-2xl">
                  يتضمن كامل مواصفات وأكواد Kotlin + Jetpack Compose + Media3 1.11.2، الانترو السينمائي بصورة واحدة تتبدّل كل دخول مع حركة شعار احترافية مثل نتفليكس بدون نيون أو كلمات أو شريط تحميل أو تخطي، واجهات الموبايل والتابلت والتلفزيون (Android TV / Leanback)، تحكم الريموت كنترول الكامل (D-Pad &amp; Media Keys)، وإعدادات شعار المشغل والمؤثرات والمزامنة التلقائية كل 60 ثانية.
                </p>
              </div>
              <span className="text-[11px] font-mono text-[#ff8fa3] whitespace-nowrap shrink-0">
                Android · Tablet · TV · Media3
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <a
                href="/api/admin/export-android-blueprint?format=md&download=1"
                download="MIMI_ANDROID_AI_STUDIO_BLUEPRINT.md"
                className="inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-[#ff1f4b] hover:bg-[#ff3b61] text-white text-xs font-extrabold transition-colors whitespace-nowrap"
              >
                <Download className="w-4 h-4" />
                <span>تحميل الملف الكامل (.md) لـ Google AI Studio</span>
              </a>

              <button
                type="button"
                disabled={copyingBlueprint}
                onClick={() => void handleCopyBlueprint()}
                className="inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.15] text-white text-xs font-bold transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
              >
                <Copy className="w-3.5 h-3.5 text-[#ff8fa3]" />
                <span>{copyingBlueprint ? 'جارٍ التجهيز...' : 'نسخ الملف بالكامل للحافظة'}</span>
              </button>

              <a
                href="/api/admin/export-android-blueprint?format=json&download=1"
                download="mimi-android-build-manifest.json"
                className="inline-flex items-center gap-2 h-10 px-3.5 rounded-xl bg-[#0b0408] hover:bg-white/[0.07] border border-white/[0.12] text-zinc-200 text-xs font-bold transition-colors whitespace-nowrap"
              >
                <FileCode2 className="w-3.5 h-3.5 text-[#ff8fa3]" />
                <span>ملف الإعدادات والواجهات (JSON)</span>
              </a>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-[#fcfaf4] flex items-center gap-2">
                <Tv className="w-4 h-4 text-[#ff6b86]" />
                ملفات الربط الكلية والصامتة (موبايل · تابلت · Android TV)
              </h3>
              <p className="text-xs text-zinc-400 mt-1">
                جاهزة للتحميل المباشر مع ربط دائم وتدفق تلقائي للمحتوى كل 60 ثانية دون خسارة البيانات، ودعم كامل للريموت كنترول (D-Pad) ومشغل Media3 على الموبايل والتابلت و Android TV.
              </p>
            </div>
            <span className="text-[11px] font-mono-nums text-[#ff6b86]/90 shrink-0">
              17 ملف ربط · مزامنة كل 60ث
            </span>
          </div>

          <div className="space-y-3">
            <p className="text-xs font-bold text-[#ff8fa3] flex items-center gap-1.5">
              <FileCode2 className="w-3.5 h-3.5" />
              ملفات المزامنة الصامتة ودعم Android TV / Media3
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
              {[
                {file: 'MIMI_ANDROID_AI_STUDIO_BLUEPRINT.md', label: 'مخطط بناء الأندرويد الكامل', desc: 'ملف جاهز لـ Google AI Studio بكل شيء'},
                {file: 'mimi-android-build-manifest.json', label: 'مانيفست البناء والواجهات JSON', desc: 'الموبايل + التابلت + TV + الريموت'},
                {file: 'MimiUniversalSync.kt', label: 'المزامنة الصامتة الشاملة (Kotlin)', desc: 'موبايل + تابلت + TV + SSE تلقائي'},
                {file: 'mimi-universal-sync-config.json', label: 'إعدادات الربط الكلية JSON', desc: 'روابط البث والمزامنة والشعارات'},
                {file: 'MimiUniversalSync.ts', label: 'عميل المزامنة (TS / React Native)', desc: 'مزامنة صامتة للويب والموبايل'},
                {file: 'MimiTvMainActivity.kt', label: 'واجهة Android TV & Google TV', desc: 'جسر WebView + تحكم الريموت الكامل'},
                {file: 'MimiMedia3PlayerActivity.kt', label: 'مشغل Media3 / ExoPlayer الأصلي', desc: 'HLS/MP4 + اختصارات D-Pad بالريموت'},
                {file: 'AndroidManifest-TV-snippet.xml', label: 'توافق Leanback Manifest', desc: 'تعريف التلفزيون والشاشات الكبيرة'},
                {file: 'build-media3-deps.gradle.kts', label: 'اعتماديات Gradle Media3', desc: 'إعدادات البناء الجاهزة للأندرويد'},
                {file: 'MimiSilentSyncWorker.kt', label: 'عامل الخلفية (WorkManager)', desc: 'تحديث صامت دوري بدون تدخل المستخدم'},
                {file: 'mimi-android-config.json', label: 'إعدادات جسر Android الأساسية', desc: 'الحد الأدنى للإصدار وحالة التحديث'},
              ].map((item) => {
                const origin = typeof window !== 'undefined' ? window.location.origin : '';
                const url = `${origin}/api/android/sdk/${item.file}?download=1`;
                return (
                  <div
                    key={item.file}
                    className="rounded-xl bg-[#0c0508] border border-white/[0.08] hover:border-[#ff8fa3]/35 p-3 flex items-center justify-between gap-2 transition-colors"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p className="text-xs font-bold text-[#fcfaf4] truncate">{item.label}</p>
                      <p dir="ltr" className="text-[11px] font-mono text-[#ff8fa3]/80 truncate">
                        {item.file}
                      </p>
                      <p className="text-[10.5px] text-zinc-500 truncate">{item.desc}</p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleCopyValue(item.file, url, item.file)}
                        title="نسخ رابط الملف"
                        aria-label={`نسخ رابط ${item.file}`}
                        className="w-8 h-8 rounded-lg bg-white/[0.04] hover:bg-white/[0.1] text-zinc-300 hover:text-white flex items-center justify-center cursor-pointer transition-colors"
                      >
                        {copiedItemId === item.file ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <a
                        href={`/api/android/sdk/${item.file}?download=1`}
                        download={item.file}
                        title="تحميل الملف"
                        aria-label={`تحميل ${item.file}`}
                        className="w-8 h-8 rounded-lg bg-[#e11d48]/15 hover:bg-[#e11d48]/28 border border-[#ff8fa3]/30 text-[#ff6b86] flex items-center justify-center transition-colors"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </a>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Multi-Platform SDK v5 Files */}
          <div className="space-y-3">
            <p className="text-xs font-bold text-[#ff8fa3] flex items-center gap-1.5">
              <Code2 className="w-3.5 h-3.5" />
              ملفات الربط متعددة المنصات (SDK v5.0.0)
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {[
                {file: 'mimi-app-config.json', label: 'ملف الإعدادات الشامل'},
                {file: 'mimi-client.ts', label: 'TypeScript / React Native'},
                {file: 'mimi_api_client.dart', label: 'Flutter / Dart'},
                {file: 'MimiApiClient.kt', label: 'Android / Kotlin TV'},
                {file: 'MimiAPIClient.swift', label: 'iOS / iPadOS / tvOS'},
                {file: 'integration-guide.md', label: 'دليل الربط الكامل'},
              ].map((sdk) => (
                <a
                  key={sdk.file}
                  href={`/api/v5/sdk/${sdk.file}?download=1`}
                  download={sdk.file}
                  className="rounded-xl bg-[#0c0508] border border-white/[0.08] hover:border-[#ff8fa3]/38 px-3.5 py-2.5 flex items-center justify-between gap-2 transition-colors"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-zinc-100 truncate">{sdk.label}</p>
                    <p dir="ltr" className="text-[11px] font-mono text-zinc-400 truncate">
                      {sdk.file}
                    </p>
                  </div>
                  <Download className="w-3.5 h-3.5 text-[#ff6b86] shrink-0" />
                </a>
              ))}
            </div>
          </div>

          {/* Live Silent Sync Endpoints */}
          <div className="space-y-3">
            <p className="text-xs font-bold text-[#ff8fa3] flex items-center gap-1.5">
              <Radio className="w-3.5 h-3.5" />
              روابط المزامنة الحية والـ API المباشرة
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {[
                {id: 'ep-manifest', path: '/api/android/manifest', label: 'بيان التطبيق (Manifest)'},
                {id: 'ep-silent', path: '/api/android/silent-sync', label: 'المزامنة الصامتة'},
                {id: 'ep-live', path: '/api/android/live', label: 'البث اللحظي (SSE)'},
                {id: 'ep-boot', path: '/api/v5/bootstrap', label: 'إقلاع التطبيق الشامل'},
                {id: 'ep-sync', path: '/api/v5/sync', label: 'مزامنة المكتبة (ETag)'},
                {id: 'ep-openapi', path: '/api/v5/openapi.json', label: 'مواصفات OpenAPI v5'},
              ].map((ep) => {
                const origin = typeof window !== 'undefined' ? window.location.origin : '';
                const fullUrl = `${origin}${ep.path}`;
                return (
                  <button
                    key={ep.id}
                    type="button"
                    onClick={() => void handleCopyValue(ep.id, fullUrl, ep.label)}
                    className="rounded-xl bg-[#0c0508] border border-white/[0.08] hover:border-[#ff8fa3]/35 px-3 py-2.5 flex items-center justify-between gap-2 text-right cursor-pointer transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-[11.5px] font-bold text-zinc-100 truncate">{ep.label}</p>
                      <p dir="ltr" className="text-[10.5px] font-mono text-zinc-400 truncate">
                        {ep.path}
                      </p>
                    </div>
                    {copiedItemId === ep.id ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* Safe In-UI Confirmation Modal for Database/Cache Reset */}
      {confirmResetOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 overflow-y-auto flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl bg-[#111118] border border-white/[0.1] p-6 space-y-4">
            <h3 className="text-base font-bold text-white">تأكيد تصفير الكاش والسجلات</h3>
            <p className="text-sm text-zinc-400 leading-relaxed">
              سيتم حذف ذاكرة التخزين المؤقت في الخادم والمتصفح وإعادة بناء الفهرس من المصدر الرئيسي
              مع الحفاظ التام على حسابات المستخدمين والمفضلة وسجل المشاهدة في السحابة.
            </p>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={resettingDb}
                onClick={() => setConfirmResetOpen(false)}
                className="h-9 px-4 rounded-lg border border-white/[0.1] hover:bg-white/[0.05] text-xs font-semibold text-zinc-200"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={resettingDb}
                onClick={() => void handleResetDatabaseAndCache()}
                className="h-9 px-4 rounded-lg bg-[#ff1f4b] hover:bg-[#ff3b61] text-white font-bold text-xs disabled:opacity-50"
              >
                {resettingDb ? 'جارٍ التنفيذ...' : 'نعم، تصفير الآن'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
