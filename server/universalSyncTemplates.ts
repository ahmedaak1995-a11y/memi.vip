export interface UniversalSyncContext {
  origin: string;
  packageName: string;
  siteName: string;
  silentSyncIntervalMinutes: number;
  apiKeyHint?: string;
  introBackdropUrl: string;
  introLogoUrl: string;
  introDurationMs: number;
  introLogoScale: number;
  introLogoOpacity: number;
  introBgOverlayOpacity: number;
  introLogoEffect: string;
  introEnabled: boolean;
  introShowSkipButton: boolean;
  introMode?: 'poster' | 'video';
  introVideoUrl?: string;
  introVideoFit?: 'cover' | 'contain';
  introVideoMuted?: boolean;
  introVideoOverlayLogo?: boolean;
}

export function buildUniversalSyncConfigJson(ctx: UniversalSyncContext): string {
  const payload = {
    name: `MIMI Universal Sync Config — Mobile & Android TV (${ctx.siteName})`,
    schemaVersion: '1.0.0',
    apiVersion: '5.0.0',
    packageName: ctx.packageName,
    targets: ['android-mobile', 'android-tablet', 'android-tv', 'google-tv', 'tv-box'],
    sameFileForMobileAndTv: true,
    baseUrl: `${ctx.origin}/api/v5/`,
    androidBridgeUrl: `${originSafe(ctx.origin)}/api/android/`,
    compatibleAliases: [
      `${ctx.origin}/api/v4/`,
      `${ctx.origin}/api/v3/`,
      `${ctx.origin}/api/v2/`,
      `${ctx.origin}/api/v1/`,
    ],
    auth: {
      required: true,
      header: 'X-API-Key',
      keyHint: ctx.apiKeyHint || 'mimi2027 (or configured permanent key from /mimi)',
      supportsBearerFallback: true,
    },
    endpoints: {
      bootstrap: `${ctx.origin}/api/v5/bootstrap`,
      manifest: `${ctx.origin}/api/android/manifest`,
      silentSync: `${ctx.origin}/api/android/silent-sync`,
      deltaSyncEtag: `${ctx.origin}/api/v5/sync`,
      liveUpdatesSse: `${ctx.origin}/api/android/live`,
      publicLiveEventsSse: `${ctx.origin}/api/public/live-events`,
      home: `${ctx.origin}/api/v5/home`,
      uiLayouts: `${ctx.origin}/api/v5/ui-layouts`,
      designSystem: `${ctx.origin}/api/v5/design-system`,
      fullCatalog: `${ctx.origin}/api/v5/full-catalog`,
      syncStatus: `${ctx.origin}/api/v5/sync/status`,
      catalog: `${ctx.origin}/api/v5/catalog/{category}?page={page}`,
      series: `${ctx.origin}/api/v5/series/{id}`,
      watch: `${ctx.origin}/api/v5/watch/{id}?includeStreams=1`,
      streamBundle: `${ctx.origin}/api/android/stream-bundle/{id}`,
      search: `${ctx.origin}/api/v5/search?q={query}`,
      actor: `${ctx.origin}/api/android/actor?name={actorName}`,
      health: `${ctx.origin}/api/v5/health`,
      embedPlayerTemplate: `${ctx.origin}/?embed=1&id={id}`,
    },
    autoSync: {
      permanentSyncEnabled: true,
      nonDestructiveMerge: true,
      realtimeSseEnabled: true,
      periodicWorkManagerMinutes: Math.max(15, ctx.silentSyncIntervalMinutes || 15),
      mobilePollSeconds: 60,
      tabletPollSeconds: 60,
      tvPollSeconds: 60,
      retryBackoffMs: [2000, 5000, 15000, 30000],
      useEtagConditionalRequests: true,
      persistOfflineCache: true,
    },
    intro: {
      mode: ctx.introMode === 'video' ? 'video' : 'cinema-logo',
      enabled: ctx.introEnabled,
      backdropUrl: ctx.introBackdropUrl,
      logoUrl: ctx.introLogoUrl,
      videoUrl: ctx.introVideoUrl || `${ctx.origin}/assets/mimi-intro-drama.mp4`,
      videoFit: ctx.introVideoFit || 'cover',
      videoMuted: ctx.introVideoMuted ?? true,
      videoOverlayLogo: ctx.introVideoOverlayLogo ?? false,
      showLoadingBar: false,
      logoEffect: ctx.introLogoEffect,
      logoScale: ctx.introLogoScale,
      logoOpacity: ctx.introLogoOpacity,
      bgOverlayOpacity: ctx.introBgOverlayOpacity,
      durationMs: ctx.introDurationMs,
      showText: false,
      showFrame: false,
      showSkipButton: ctx.introShowSkipButton,
    },
    player: {
      engine: 'jetpack-media3',
      media3Version: '1.11.2',
      jsBridgeName: 'MimiMedia3Bridge',
      supportsHls: true,
      supportsDash: true,
      supportsMp4: true,
      supportsDpadRemote: true,
      seekStepSeconds: 10,
    },
    downloads: {
      universalKotlin: `${ctx.origin}/api/android/sdk/MimiUniversalSync.kt?download=1`,
      universalJson: `${ctx.origin}/api/android/sdk/mimi-universal-sync-config.json?download=1`,
      universalTypeScript: `${ctx.origin}/api/v5/sdk/MimiUniversalSync.ts?download=1`,
    },
  };
  return JSON.stringify(payload, null, 2);
}

function originSafe(origin: string): string {
  return (origin || '').replace(/\/+$/, '');
}

export function buildUniversalSyncKotlin(ctx: UniversalSyncContext): string {
  const cleanOrigin = originSafe(ctx.origin);
  return `// MimiUniversalSync.kt — Unified Content Delivery & Permanent Auto-Sync
// Works identically on BOTH Android Mobile (Phone/Tablet) AND Android TV / Google TV / TV Box.
// Package: ${ctx.packageName}
// Base Origin: ${cleanOrigin}
//
// Features:
//  - Single drop-in file for Mobile + Android TV (auto-detects TV via UiModeManager)
//  - Permanent X-API-Key authentication header
//  - Persistent offline cache (SharedPreferences) for instant startup with zero blank screens
//  - Revision & ETag conditional sync so devices never re-download unchanged content
//  - Real-time SSE listener (/api/android/live) with automatic exponential backoff reconnect
//  - Background periodic WorkManager worker (survives app close & device reboot)
//  - Live intro/poster/logo sync directly from the Admin Dashboard (/mimi)

package ${ctx.packageName}.sync

import android.app.UiModeManager
import android.content.Context
import android.content.SharedPreferences
import android.content.res.Configuration
import android.os.Handler
import android.os.Looper
import android.util.Log
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.URLEncoder
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject

object MimiUniversalSync {
    private const val TAG = "MimiUniversalSync"
    private const val PREFS_NAME = "mimi_universal_sync_cache_v1"
    private const val KEY_REVISION = "cached_revision"
    private const val KEY_ETAG = "cached_etag"
    private const val KEY_HOME_JSON = "cached_home_json"
    private const val KEY_MANIFEST_JSON = "cached_manifest_json"
    private const val KEY_LAST_SYNC_AT = "last_sync_at_ms"
    private const val KEY_CATALOG_PREFIX = "cached_catalog_"
    private const val KEY_SERIES_PREFIX = "cached_series_"
    private const val PERIODIC_WORK_NAME = "mimi_permanent_sync_worker"

    const val DEFAULT_ORIGIN = "${cleanOrigin}"
    const val DEFAULT_API_KEY = "mimi2027"
    const val AUTH_HEADER = "X-API-Key"

    data class SyncPayload(
        val updated: Boolean,
        val revision: Long,
        val fromCache: Boolean,
        val manifest: JSONObject?,
        val home: JSONObject?,
        val error: String? = null
    )

    interface Listener {
        fun onContentUpdated(revision: Long, homeJson: JSONObject?, manifestJson: JSONObject?)
        fun onConnectionChanged(connected: Boolean) {}
    }

    private var appContext: Context? = null
    private var baseOrigin: String = DEFAULT_ORIGIN
    private var apiKey: String = DEFAULT_API_KEY
    private var tvMode: Boolean = false
    private val listeners = mutableSetOf<Listener>()
    private val sseRunning = AtomicBoolean(false)
    private var sseThread: Thread? = null
    private val mainHandler = Handler(Looper.getMainLooper())

    private val httpClient: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(25, TimeUnit.SECONDS)
            .writeTimeout(15, TimeUnit.SECONDS)
            .retryOnConnectionFailure(true)
            .build()
    }

    private val sseClient: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(0, TimeUnit.MILLISECONDS) // keep SSE alive permanently
            .retryOnConnectionFailure(true)
            .build()
    }

    /**
     * Call once in Application.onCreate() or MainActivity.onCreate()
     * on BOTH Android Mobile and Android TV.
     */
    @Synchronized
    fun init(
        context: Context,
        origin: String = DEFAULT_ORIGIN,
        permanentApiKey: String = DEFAULT_API_KEY,
        periodicIntervalMinutes: Long = ${Math.max(15, ctx.silentSyncIntervalMinutes || 15)}L
    ) {
        val ctx = context.applicationContext
        appContext = ctx
        baseOrigin = origin.trim().trimEnd('/')
        if (permanentApiKey.isNotBlank()) apiKey = permanentApiKey.trim()
        tvMode = detectTelevision(ctx)

        schedulePermanentWorker(ctx, periodicIntervalMinutes)
        startRealtimeSse()
        Log.i(TAG, "Initialized (isTV=$tvMode, origin=$baseOrigin)")
    }

    fun isTelevision(): Boolean = tvMode

    fun addListener(listener: Listener) {
        synchronized(listeners) { listeners.add(listener) }
    }

    fun removeListener(listener: Listener) {
        synchronized(listeners) { listeners.remove(listener) }
    }

    fun getCachedRevision(): Long = prefs()?.getLong(KEY_REVISION, 0L) ?: 0L

    fun getCachedHome(): JSONObject? = readJson(KEY_HOME_JSON)

    fun getCachedManifest(): JSONObject? = readJson(KEY_MANIFEST_JSON)

    fun getCachedCatalog(category: String, page: Int): JSONObject? =
        readJson("\${KEY_CATALOG_PREFIX}\${category}_\$page")

    fun getCachedSeries(seriesId: String): JSONObject? =
        readJson("\${KEY_SERIES_PREFIX}\${seriesId}")

    fun getCachedUiLayout(deviceType: String = if (tvMode) "tv" else "mobile"): JSONObject? {
        val manifest = getCachedManifest() ?: return null
        val layouts = manifest.optJSONObject("uiLayouts") ?: return null
        val devices = layouts.optJSONObject("devices") ?: return null
        return devices.optJSONObject(deviceType) ?: devices.optJSONObject("mobile")
    }

    /**
     * Instant permanent sync with ETag & revision comparison.
     * Safe to invoke on startup, resume, pull-to-refresh, or WorkManager background wake.
     */
    suspend fun syncNow(force: Boolean = false): SyncPayload = withContext(Dispatchers.IO) {
        val p = prefs()
        val localRev = if (force) 0L else (p?.getLong(KEY_REVISION, 0L) ?: 0L)
        val localEtag = if (force) "" else (p?.getString(KEY_ETAG, "") ?: "")
        val url = "$baseOrigin/api/android/silent-sync?sinceRevision=\$localRev"

        try {
            val reqBuilder = Request.Builder()
                .url(url)
                .header(AUTH_HEADER, apiKey)
                .header("X-Mimi-Device", if (tvMode) "android-tv" else "android-mobile")
            if (localEtag.isNotBlank()) {
                reqBuilder.header("If-None-Match", localEtag)
            }

            httpClient.newCall(reqBuilder.build()).execute().use { res ->
                if (res.code == 304) {
                    return@withContext SyncPayload(
                        updated = false,
                        revision = localRev,
                        fromCache = true,
                        manifest = getCachedManifest(),
                        home = getCachedHome()
                    )
                }
                if (!res.isSuccessful) {
                    return@withContext SyncPayload(
                        updated = false,
                        revision = localRev,
                        fromCache = true,
                        manifest = getCachedManifest(),
                        home = getCachedHome(),
                        error = "HTTP \${res.code}"
                    )
                }

                val body = res.body?.string().orEmpty()
                val root = JSONObject(body)
                val data = root.optJSONObject("data") ?: root
                val remoteRev = data.optLong("revision", localRev)
                val changed = force || remoteRev > localRev || getCachedHome() == null

                val editor = p?.edit()
                res.header("ETag")?.let { editor?.putString(KEY_ETAG, it) }
                editor?.putLong(KEY_REVISION, remoteRev)
                editor?.putLong(KEY_LAST_SYNC_AT, System.currentTimeMillis())

                var manifest = data.optJSONObject("manifest")
                if (manifest == null) {
                    manifest = fetchManifestInternal()
                }
                if (manifest != null) {
                    editor?.putString(KEY_MANIFEST_JSON, manifest.toString())
                }

                var home = data.optJSONObject("home")
                if (home == null && changed) {
                    home = fetchJson("/api/v5/home")?.optJSONObject("data")
                }
                if (home != null) {
                    editor?.putString(KEY_HOME_JSON, home.toString())
                }
                editor?.apply()

                if (changed) {
                    notifyListeners(remoteRev, home ?: getCachedHome(), manifest ?: getCachedManifest())
                }

                return@withContext SyncPayload(
                    updated = changed,
                    revision = remoteRev,
                    fromCache = false,
                    manifest = manifest ?: getCachedManifest(),
                    home = home ?: getCachedHome()
                )
            }
        } catch (err: Exception) {
            Log.w(TAG, "syncNow fallback to cache: \${err.message}")
            return@withContext SyncPayload(
                updated = false,
                revision = localRev,
                fromCache = true,
                manifest = getCachedManifest(),
                home = getCachedHome(),
                error = err.message
            )
        }
    }

    suspend fun fetchCatalog(category: String, page: Int = 1): JSONObject? = withContext(Dispatchers.IO) {
        val json = fetchJson("/api/v5/catalog/\$category?page=\$page")
        if (json != null) {
            prefs()?.edit()?.putString("\${KEY_CATALOG_PREFIX}\${category}_\$page", json.toString())?.apply()
            return@withContext json
        }
        return@withContext getCachedCatalog(category, page)
    }

    suspend fun fetchSeries(seriesId: String): JSONObject? = withContext(Dispatchers.IO) {
        val json = fetchJson("/api/android/series/\$seriesId")
            ?: fetchJson("/api/v5/series/\$seriesId")
        if (json != null) {
            prefs()?.edit()?.putString("\${KEY_SERIES_PREFIX}\${seriesId}", json.toString())?.apply()
            return@withContext json
        }
        return@withContext getCachedSeries(seriesId)
    }

    suspend fun fetchStreamBundle(episodeId: String): JSONObject? = withContext(Dispatchers.IO) {
        fetchJson("/api/android/stream-bundle/\$episodeId")
            ?: fetchJson("/api/v5/stream/\$episodeId")
    }

    suspend fun search(query: String): JSONObject? = withContext(Dispatchers.IO) {
        val encoded = URLEncoder.encode(query.trim(), "UTF-8")
        fetchJson("/api/v5/search?q=\$encoded")
    }

    suspend fun fetchManifest(): JSONObject? = withContext(Dispatchers.IO) {
        fetchManifestInternal() ?: getCachedManifest()
    }

    private fun fetchManifestInternal(): JSONObject? {
        val root = fetchJson("/api/android/manifest") ?: return null
        val manifest = root.optJSONObject("data") ?: root
        prefs()?.edit()?.putString(KEY_MANIFEST_JSON, manifest.toString())?.apply()
        return manifest
    }

    private fun fetchJson(path: String): JSONObject? {
        return try {
            val req = Request.Builder()
                .url("$baseOrigin\$path")
                .header(AUTH_HEADER, apiKey)
                .header("X-Mimi-Device", if (tvMode) "android-tv" else "android-mobile")
                .build()
            httpClient.newCall(req).execute().use { res ->
                if (!res.isSuccessful) return null
                val raw = res.body?.string().orEmpty()
                if (raw.isBlank()) null else JSONObject(raw)
            }
        } catch (err: Exception) {
            Log.w(TAG, "GET \$path failed: \${err.message}")
            null
        }
    }

    /**
     * Permanent Server-Sent Events listener with automatic backoff reconnect.
     * Immediately triggers content & intro refresh when /mimi or crawlers push updates.
     */
    fun startRealtimeSse() {
        if (!sseRunning.compareAndSet(false, true)) return
        sseThread = Thread {
            val backoffs = longArrayOf(2000L, 5000L, 12000L, 25000L)
            var attempt = 0
            while (sseRunning.get()) {
                try {
                    val req = Request.Builder()
                        .url("$baseOrigin/api/android/live")
                        .header(AUTH_HEADER, apiKey)
                        .header("Accept", "text/event-stream")
                        .header("X-Mimi-Device", if (tvMode) "android-tv" else "android-mobile")
                        .build()

                    sseClient.newCall(req).execute().use { res ->
                        if (!res.isSuccessful) throw IllegalStateException("SSE HTTP \${res.code}")
                        attempt = 0
                        notifyConnection(true)
                        val reader = BufferedReader(InputStreamReader(res.body!!.byteStream()))
                        var line: String?
                        while (sseRunning.get() && reader.readLine().also { line = it } != null) {
                            val current = line ?: continue
                            if (current.startsWith("data:")) {
                                val dataRaw = current.removePrefix("data:").trim()
                                try {
                                    val payload = JSONObject(dataRaw)
                                    val rev = payload.optLong("revision", 0L)
                                    if (rev > getCachedRevision()) {
                                        val p = prefs()
                                        val localRev = p?.getLong(KEY_REVISION, 0L) ?: 0L
                                        if (rev > localRev) {
                                            Log.i(TAG, "New revision #\$rev received via SSE")
                                            val manifest = fetchManifestInternal()
                                            val home = fetchJson("/api/v5/home")?.optJSONObject("data")
                                            val edit = p?.edit()?.putLong(KEY_REVISION, rev)
                                                ?.putLong(KEY_LAST_SYNC_AT, System.currentTimeMillis())
                                            if (home != null) edit?.putString(KEY_HOME_JSON, home.toString())
                                            edit?.apply()
                                            notifyListeners(rev, home ?: getCachedHome(), manifest ?: getCachedManifest())
                                        }
                                    }
                                } catch (_: Exception) {
                                    // ignore keep-alive pings
                                }
                            }
                        }
                    }
                } catch (err: Exception) {
                    notifyConnection(false)
                    Log.w(TAG, "SSE disconnected, reconnecting: \${err.message}")
                    val waitMs = backoffs[attempt.coerceAtMost(backoffs.lastIndex)]
                    attempt++
                    try {
                        Thread.sleep(waitMs)
                    } catch (_: InterruptedException) {
                        break
                    }
                }
            }
        }.apply {
            isDaemon = true
            name = "MimiUniversalSSE"
            start()
        }
    }

    fun stopRealtimeSse() {
        sseRunning.set(false)
        sseThread?.interrupt()
        sseThread = null
    }

    fun schedulePermanentWorker(context: Context, intervalMinutes: Long = 15L) {
        val safeMinutes = intervalMinutes.coerceAtLeast(15L)
        val constraints = Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .build()
        val request = PeriodicWorkRequestBuilder<MimiPermanentSyncWorker>(
            safeMinutes,
            TimeUnit.MINUTES
        )
            .setConstraints(constraints)
            .build()
        WorkManager.getInstance(context).enqueueUniquePeriodicWork(
            PERIODIC_WORK_NAME,
            ExistingPeriodicWorkPolicy.KEEP,
            request
        )
    }

    private fun detectTelevision(context: Context): Boolean {
        val uiMode = context.getSystemService(Context.UI_MODE_SERVICE) as? UiModeManager
        if (uiMode?.currentModeType == Configuration.UI_MODE_TYPE_TELEVISION) return true
        return context.packageManager.hasSystemFeature("android.software.leanback")
    }

    private fun notifyListeners(revision: Long, home: JSONObject?, manifest: JSONObject?) {
        val snapshot = synchronized(listeners) { listeners.toList() }
        mainHandler.post {
            snapshot.forEach { it.onContentUpdated(revision, home, manifest) }
        }
    }

    private fun notifyConnection(connected: Boolean) {
        val snapshot = synchronized(listeners) { listeners.toList() }
        mainHandler.post {
            snapshot.forEach { it.onConnectionChanged(connected) }
        }
    }

    private fun prefs(): SharedPreferences? =
        appContext?.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    private fun readJson(key: String): JSONObject? {
        val raw = prefs()?.getString(key, null) ?: return null
        return try {
            JSONObject(raw)
        } catch (_: Exception) {
            null
        }
    }
}

/**
 * WorkManager worker that permanently keeps Mobile & Android TV content updated
 * even when the app is closed or running in the background.
 */
class MimiPermanentSyncWorker(
    appContext: Context,
    params: WorkerParameters
) : CoroutineWorker(appContext, params) {
    override suspend fun doWork(): Result {
        MimiUniversalSync.init(applicationContext)
        val payload = MimiUniversalSync.syncNow(force = false)
        return if (payload.error == null || payload.fromCache) {
            Result.success()
        } else {
            Result.retry()
        }
    }
}
`;
}

export function buildUniversalSyncTypeScript(ctx: UniversalSyncContext): string {
  const cleanOrigin = originSafe(ctx.origin);
  return `/**
 * MimiUniversalSync.ts — Unified Content Delivery & Permanent Auto-Sync (Mobile / React Native / Web / Smart TV)
 * Origin: ${cleanOrigin}
 * Auth Header: X-API-Key: mimi2027 (or your configured secret from /mimi)
 */

export interface MimiIntroConfig {
  enabled: boolean;
  backdropUrl: string;
  logoUrl: string;
  logoEffect: string;
  logoScale: number;
  logoOpacity: number;
  bgOverlayOpacity: number;
  durationMs: number;
  showSkipButton: boolean;
}

export interface MimiSyncSnapshot {
  revision: number;
  etag?: string;
  savedAt: number;
  manifest?: Record<string, unknown>;
  home?: Record<string, unknown>;
}

const STORAGE_KEY = 'mimi_universal_sync_v1';

export class MimiUniversalSyncClient {
  private origin: string;
  private apiKey: string;
  private eventSource: EventSource | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private listeners = new Set<(snap: MimiSyncSnapshot) => void>();

  constructor(origin = '${cleanOrigin}', apiKey = 'mimi2027') {
    this.origin = origin.replace(/\\/+$/, '');
    this.apiKey = apiKey;
  }

  private headers(extra?: Record<string, string>): Record<string, string> {
    return {
      'X-API-Key': this.apiKey,
      ...(extra || {}),
    };
  }

  readCache(): MimiSyncSnapshot | null {
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
      return raw ? (JSON.parse(raw) as MimiSyncSnapshot) : null;
    } catch {
      return null;
    }
  }

  private writeCache(snap: MimiSyncSnapshot): void {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(snap));
      }
    } catch {
      // Ignore quota errors
    }
  }

  onUpdate(cb: (snap: MimiSyncSnapshot) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  async syncNow(force = false): Promise<MimiSyncSnapshot> {
    const cached = this.readCache();
    const localRev = force ? 0 : (cached?.revision || 0);
    const headers = this.headers(
      !force && cached?.etag ? {'If-None-Match': cached.etag} : undefined,
    );
    const res = await fetch(
      \`\${this.origin}/api/android/silent-sync?sinceRevision=\${localRev}\`,
      {headers},
    );
    if (res.status === 304 && cached) return cached;
    if (!res.ok) {
      if (cached) return cached;
      throw new Error(\`Sync failed: HTTP \${res.status}\`);
    }
    const body = await res.json();
    const data = body?.data || body;
    const snap: MimiSyncSnapshot = {
      revision: Number(data?.revision || localRev),
      etag: res.headers.get('ETag') || cached?.etag,
      savedAt: Date.now(),
      manifest: data?.manifest || cached?.manifest,
      home: data?.home || cached?.home,
    };
    this.writeCache(snap);
    this.listeners.forEach((fn) => fn(snap));
    return snap;
  }

  startPermanentAutoSync(pollSeconds = 25): void {
    void this.syncNow(false).catch(() => {});
    if (typeof EventSource !== 'undefined' && !this.eventSource) {
      try {
        this.eventSource = new EventSource(\`\${this.origin}/api/public/live-events\`);
        this.eventSource.addEventListener('update', () => {
          void this.syncNow(false).catch(() => {});
        });
      } catch {
        // Fallback polling below handles sync
      }
    }
    if (!this.pollTimer) {
      this.pollTimer = setInterval(() => {
        void this.syncNow(false).catch(() => {});
      }, Math.max(20, pollSeconds) * 1000);
    }
  }

  stop(): void {
    this.eventSource?.close();
    this.eventSource = null;
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }
}
`;
}
