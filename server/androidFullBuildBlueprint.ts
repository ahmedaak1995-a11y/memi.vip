import type {AndroidBridgeSettings, SiteSettings} from '../src/types.ts';
import {buildDeviceUiLayouts, buildFullPlayerMedia3Config} from './uiDesignSchema.ts';

export interface AndroidBlueprintContext {
  origin: string;
  packageName: string;
  settings: SiteSettings;
  bridge: AndroidBridgeSettings;
  revision: number;
  catalogStats?: {
    seriesCount: number;
    moviesCount: number;
    episodesCount: number;
    latestEpisodesCount: number;
  };
}

function cleanOrigin(origin: string): string {
  return (origin || 'https://example.com').replace(/\/+$/, '');
}

function safePkg(raw?: string): string {
  const s = (raw || 'tv.mimi.app').trim();
  return /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/.test(s) ? s : 'tv.mimi.app';
}

export function buildAndroidBuildManifest(ctx: AndroidBlueprintContext) {
  const origin = cleanOrigin(ctx.origin);
  const pkg = safePkg(ctx.packageName || ctx.bridge.packageName);
  const uiLayouts = buildDeviceUiLayouts(origin, ctx.settings, ctx.revision);
  const playerCfg = buildFullPlayerMedia3Config(origin, ctx.settings);

  return {
    schemaVersion: '3.0.0',
    generator: 'mimi-android-full-build-blueprint',
    generatedAt: new Date().toISOString(),
    app: {
      name: ctx.settings.siteName || 'ميمي',
      tagline: ctx.settings.tagline || 'منصة البث السينمائي العربية',
      packageName: pkg,
      versionName: '5.0.0',
      versionCode: 500,
      minSdk: 24,
      targetSdk: 35,
      compileSdk: 35,
      language: 'ar',
      layoutDirection: 'rtl',
      supportsMobile: true,
      supportsTablet: true,
      supportsAndroidTv: true,
      supportsGoogleTv: true,
      supportsTvBoxRemote: true,
    },
    api: {
      baseUrl: origin,
      authHeader: 'X-API-Key',
      authSecretSource: 'local.properties -> MIMI_API_KEY (never hardcode secrets in repo)',
      syncIntervalSeconds: 60,
      endpoints: {
        home: `${origin}/api/v5/home`,
        featured: `${origin}/api/v5/featured`,
        latest: `${origin}/api/v5/catalog/latest`,
        series: `${origin}/api/v5/catalog/series`,
        movies: `${origin}/api/v5/catalog/movies`,
        archive: `${origin}/api/v5/catalog/archive`,
        search: `${origin}/api/v5/search?q={query}`,
        seriesDetail: `${origin}/api/v5/series/{id}`,
        watchDetail: `${origin}/api/v5/watch/{id}`,
        streams: `${origin}/api/v5/streams/{id}`,
        uiLayouts: `${origin}/api/v5/ui-layouts`,
        designSystem: `${origin}/api/v5/design-system`,
        fullCatalog: `${origin}/api/v5/full-catalog`,
        syncStatus: `${origin}/api/v5/sync/status`,
        androidManifest: `${origin}/api/android/manifest`,
        androidSilentSync: `${origin}/api/android/silent-sync?since={revision}`,
        androidLiveSse: `${origin}/api/android/live`,
        androidStreamBundle: `${origin}/api/android/stream-bundle/{id}`,
      },
    },
    catalogSnapshot: ctx.catalogStats || null,
    intro: uiLayouts.intro,
    remoteControl: uiLayouts.remoteControl,
    theme: uiLayouts.theme,
    branding: uiLayouts.branding,
    sections: uiLayouts.sections,
    player: playerCfg,
    devices: uiLayouts.devices,
    dependencies: {
      kotlin: '2.1.20',
      agp: '8.9.1',
      composeBom: '2025.04.01',
      media3: '1.11.2',
      coil3: '3.1.0',
      okhttp: '4.12.0',
      kotlinxSerialization: '1.8.0',
      workManager: '2.10.0',
      tvMaterial: '1.0.1',
      tvFoundation: '1.0.0-alpha12',
    },
    projectFiles: [
      'settings.gradle.kts',
      'build.gradle.kts',
      'app/build.gradle.kts',
      'app/src/main/AndroidManifest.xml',
      'app/src/main/res/xml/network_security_config.xml',
      'app/src/main/res/values/themes.xml',
      `app/src/main/java/${pkg.replace(/\./g, '/')}/MainActivity.kt`,
      `app/src/main/java/${pkg.replace(/\./g, '/')}/MimiApplication.kt`,
      `app/src/main/java/${pkg.replace(/\./g, '/')}/ui/theme/MimiTheme.kt`,
      `app/src/main/java/${pkg.replace(/\./g, '/')}/ui/intro/CinematicPosterIntro.kt`,
      `app/src/main/java/${pkg.replace(/\./g, '/')}/ui/components/AdaptiveNavigation.kt`,
      `app/src/main/java/${pkg.replace(/\./g, '/')}/ui/components/WatermarkOverlay.kt`,
      `app/src/main/java/${pkg.replace(/\./g, '/')}/ui/screens/HomeScreen.kt`,
      `app/src/main/java/${pkg.replace(/\./g, '/')}/ui/screens/SeriesDetailScreen.kt`,
      `app/src/main/java/${pkg.replace(/\./g, '/')}/ui/screens/SearchAndFavoritesScreens.kt`,
      `app/src/main/java/${pkg.replace(/\./g, '/')}/ui/player/MimiMedia3PlayerScreen.kt`,
      `app/src/main/java/${pkg.replace(/\./g, '/')}/data/MimiModels.kt`,
      `app/src/main/java/${pkg.replace(/\./g, '/')}/data/MimiApiClient.kt`,
      `app/src/main/java/${pkg.replace(/\./g, '/')}/data/MimiSyncWorker.kt`,
    ],
  };
}

export function buildAndroidBuildManifestJson(ctx: AndroidBlueprintContext): string {
  return JSON.stringify(buildAndroidBuildManifest(ctx), null, 2);
}

export function buildAndroidAiStudioBlueprintMarkdown(ctx: AndroidBlueprintContext): string {
  const origin = cleanOrigin(ctx.origin);
  const pkg = safePkg(ctx.packageName || ctx.bridge.packageName);
  const manifest = buildAndroidBuildManifest(ctx);
  const siteName = manifest.app.name;
  const tagline = manifest.app.tagline;
  const accent = manifest.theme.accentCrimson;
  const bg = manifest.theme.background;
  const surface = manifest.theme.surface;
  const playerLogoUrl = manifest.player.watermarkLogoUrl || `${origin}/assets/aistudio/1798527016510_47b8287a.png`;
  const introLogoUrl = manifest.intro.logoUrl || `${origin}/assets/mimi-icon-512.png`;
  const playerEffect = manifest.player.logoEffect;
  const playerSpeed = manifest.player.logoSpeed;
  const playerOpacity = manifest.player.logoOpacity;
  const playerSize = manifest.player.logoSize;
  const playerFrame = manifest.player.logoFrame;
  const watermarkPos = manifest.player.watermarkPosition;
  const introDurationMs = manifest.intro.durationMs;
  const introMode = manifest.intro.mode;
  const stats = ctx.catalogStats;

  return `# ${siteName} — Full Production Android App Blueprint (Google AI Studio Ready)

> **Build Directive for Google AI Studio**: Build a complete, production-ready native **Android (Kotlin + Jetpack Compose + Material 3 + Jetpack Media3 1.11.2 + Android TV Leanback)** application matching every design token, API endpoint, intro specification, adaptive layout, watermark effect, and full D-Pad remote control contract below. Do NOT use mock data — load all content, UI layouts, intro posters, and streaming servers live from the platform API using \`X-API-Key\`.

---

## 1. App Identity & Live Backend Snapshot

- **App Name**: \`${siteName}\`
- **Tagline**: \`${tagline}\`
- **Package Name**: \`${pkg}\`
- **Version**: \`5.0.0\` (\`versionCode = 500\`)
- **SDK**: \`minSdk = 24\`, \`targetSdk = 35\`, \`compileSdk = 35\`
- **Direction & Locale**: Strict **Arabic RTL** (\`LayoutDirection.Rtl\`, \`Cairo\` + \`IBM Plex Sans Arabic\`)
- **Live Server Base URL**: \`${origin}\`
- **Auth Header**: \`X-API-Key: <YOUR_X_API_KEY>\` (read from \`BuildConfig.MIMI_API_KEY\` via \`local.properties\`; NEVER hardcode real keys in source control)
- **Live Sync Interval**: Every **60 seconds** foreground polling + real-time **SSE** listener (\`/api/android/live\`) + **WorkManager** background sync
- **Target Form Factors**: **Mobile** (\`<600dp\`), **Tablet** (\`600dp..839dp\`), **Android TV / Google TV / TV Box** (\`>=840dp\` or \`FEATURE_LEANBACK\`)
${stats ? `- **Current Live Catalog Snapshot**: **${stats.seriesCount}** series · **${stats.moviesCount}** movies · **${stats.episodesCount}** episodes · **${stats.latestEpisodesCount}** latest episodes` : ''}

### Admin-Synced Branding & Assets
- **Site Icon / Intro Icon**: \`${introLogoUrl}\`
- **Horizontal Header Logo**: \`${origin}/assets/mimi-logo-horizontal.png\`
- **Player Watermark Logo**: \`${playerLogoUrl}\`
- **App Icon 512px**: \`${origin}/assets/mimi-icon-512.png\`
- **Fallback Intro Backdrop**: \`${manifest.intro.backdropUrl}\`

### Design Tokens (Obsidian & Crimson Cinema Theme)
- Background: \`${bg}\`
- Elevated Background: \`${manifest.theme.backgroundElevated}\`
- Card/Dock Surface: \`${surface}\`
- Glass Surface: \`${manifest.theme.surfaceGlass}\`
- Primary Crimson Accent: \`${accent}\`
- Soft Crimson Highlight: \`${manifest.theme.accentCrimsonSoft}\`
- Subtle Border: \`rgba(255, 255, 255, 0.09)\`
- Text Primary: \`#FFFFFF\`, Secondary: \`#D4D4D8\`, Muted: \`#A1A1AA\`

---

## 2. Single-Poster Theatrical Cinema Intro (Netflix-Style Ident)

- **Mode**: \`${introMode}\` (default: \`single-latest-poster-cinema\`)
- **Single Poster Per Entry**: Pull candidate posters from \`GET /api/v5/catalog/latest\`, then pick **EXACTLY ONE** poster per app launch and advance a persisted cursor (\`SharedPreferences\`) so **every new visit displays a fresh, different poster** (never cycles through multiple posters inside the same intro).
- **Theatrical 3-Stage Choreography**:
  1. **Backdrop Dolly-In**: Single full-bleed poster fades in from black with slow dolly-in (\`scale 1.12 -> 1.02\`) + deep neutral dark vignette scrim.
  2. **Large Responsive 3D Perspective Pull-In & Glide**: Large unclipped centered app icon (\`fillMaxWidth(0.56f)\`, \`widthIn(min = 210.dp, max = 520.dp)\`, \`heightIn(max = 300.dp)\`, \`ContentScale.Fit\`) lifts from \`0.72 -> 1.045 -> 1.0\` with gentle 3D perspective sway (\`rotationY / rotationX\`) + **one subtle neutral white-silver filmic sheen** masked to the logo silhouette.
  3. **Zoom-Through Camera Exit**: Right before entering Home, the logo zooms through (\`scale 1.0 -> 1.56\`, \`alpha 1 -> 0\`) cleanly into the app.
- **Strict Rules**:
  - **ZERO neon glow** (neutral dark shadow only).
  - **ZERO descriptive text, ZERO titles, ZERO taglines.**
  - **ZERO loading spinner, ZERO progress bar.**
  - **ZERO visible skip button text.**
- **Duration**: \`${introDurationMs}ms\` default; **tap anywhere (or press D-pad OK/BACK on TV)** to trigger exit immediately.
- **Optional Video Mode**: If \`uiLayouts.intro.mode == "video"\`, auto-play \`uiLayouts.intro.videoUrl\` muted with \`Media3\` on a single surface and fall back cleanly to the single latest-episode poster on error.

---

## 3. Adaptive Multi-Device Interfaces

| Device Class | Trigger | Navigation | Hero | Grid Columns | Controls |
| --- | --- | --- | --- | --- | --- |
| **Mobile** | \`width < 600dp\` | Top slim glass bar + Floating Bottom Dock (5 tabs: الرئيسية / المسلسلات / الأفلام / البحث / المفضلة) with swipe + crimson top active bar | \`4:5\` carousel | 2 portrait / 4 landscape | Touch gestures, double-tap ±10s, vertical swipe brightness/volume, pinch zoom, long-press 2× |
| **Tablet** | \`600dp..839dp\` | Compact side \`NavigationRail\` (76dp) + top search/bell bar + split detail pane | \`16:9\` carousel | 3 portrait / 5 landscape | Touch + PiP + server switcher |
| **Android TV / TV Box** | \`>= 840dp\` or \`FEATURE_LEANBACK\` | Expandable Leanback sidebar rail (88dp collapsed / 240dp focused) + clock + overscan-safe margins (24/32dp) | \`21:9\` banner | 5–6 columns | Full D-Pad remote + crimson focus ring (\`3dp\`, \`scale 1.06\`) + MediaSession keys |

---

## 4. Full Remote Control (D-Pad & Media Keys) Contract

Every interactive element (cards, nav items, tabs, server chips, player buttons, settings) MUST be focusable with clear \`DPAD\` spatial navigation and a visible crimson focus ring (\`#FF1F4B\`, \`3dp\`, subtle scale \`1.06x\`).

| Hardware Remote Key | Browse Mode Behavior | Fullscreen Media3 Player Behavior |
| --- | --- | --- |
| \`DPAD_UP\` | Move focus up | Show controls / move to top bar (Title, Server, Sync) |
| \`DPAD_DOWN\` | Move focus down | Show controls / move to scrubber & bottom bar |
| \`DPAD_LEFT\` (RTL next) | Move focus left (next item in RTL) | Seek **+10s** (when controls hidden) or focus next control |
| \`DPAD_RIGHT\` (RTL prev) | Move focus right (prev item in RTL) | Seek **-10s** (when controls hidden) or focus prev control |
| \`DPAD_CENTER\` / \`ENTER\` | Open focused item / click button | Toggle **Play / Pause** (or activate focused control) |
| \`BACK\` | Close drawer/menu -> return to Home -> confirm exit | Close server/sync overlay -> exit fullscreen -> release ExoPlayer cleanly |
| \`MEDIA_PLAY_PAUSE\` | Resume last watching | Toggle Play / Pause |
| \`MEDIA_PLAY\` / \`MEDIA_PAUSE\` | Resume / Pause | Explicit Play / Pause |
| \`MEDIA_FAST_FORWARD\` | N/A | Seek **+10s** |
| \`MEDIA_REWIND\` | N/A | Seek **-10s** |
| \`MEDIA_NEXT\` / \`CHANNEL_UP\` | Scroll section forward | Play **next episode** |
| \`MEDIA_PREVIOUS\` / \`CHANNEL_DOWN\` | Scroll section backward | Play **previous episode** |
| \`MENU\` / \`INFO\` | Open quick filter/search | Open **Server Switcher / A-V Resync / Quality / Aspect / Speed** |
| \`SEARCH\` | Open Search screen | Open Search (releases player cleanly) |

---

## 5. Admin-Synced Media3 Player & Live Watermark Effects

All playback settings come dynamically from \`GET /api/v5/ui-layouts\` (\`player\` object):
- **Engine**: **Jetpack Media3 \`1.11.2\`** (\`ExoPlayer\` + \`HlsMediaSource\` + \`ProgressiveMediaSource\` + \`OkHttpDataSource\` + \`MediaSession\`).
- **Anti-Overlap Guarantee**: Strict single active player instance; \`onStop()\`/\`onDestroy()\`/\`DisposableEffect.onDispose\` immediately calls \`player.stop(); player.clearMediaItems(); player.release()\`. \`launchMode="singleTop"\`.
- **A/V Sync Hardening (Eliminate Audio Lag)**:
  - \`enableTunneling = false\`
  - \`enableAudioOffload = false\`
  - \`enableDecoderFallback = true\`
  - \`handleAudioFocus = true\`
  - \`DefaultLoadControl(minBufferMs=15000, maxBufferMs=50000, bufferForPlaybackMs=2200, bufferForPlaybackAfterRebufferMs=4200)\`
  - Expose manual **"مزامنة الصوت والصورة (A/V Resync)"** action that seeks to \`currentPosition\` cleanly and rebuilds audio clock alignment.
- **Upstream Headers**: Always pass real \`Referer\` & \`User-Agent\` headers returned in \`stream.headers\` from \`/api/v5/streams/{id}\` or \`/api/android/stream-bundle/{id}\` into \`OkHttpDataSource.Factory\`.
- **Clean Static Watermark Logo Overlay (Synced from Admin Panel — ZERO Effects)**:
  - \`visible\`: \`${manifest.player.showWatermark}\`
  - \`logoUrl\`: \`${playerLogoUrl}\`
  - \`corner\`: \`${watermarkPos}\`
  - \`logoEffect\`: \`${playerEffect}\` (pure static, crisp, unstretched emblem — ZERO animation, ZERO glow, ZERO rings, ZERO sheen)
  - \`opacity\`: \`${playerOpacity}\`
  - \`size\`: \`${playerSize}\`
  - \`frame\`: \`${playerFrame}\`

---

## 6. Complete Live API Endpoints (Require \`X-API-Key\`)

- \`GET ${origin}/api/v5/ui-layouts\` — Full theme, intro, remote control keymap, player watermark config, and 3 device layouts
- \`GET ${origin}/api/v5/home\` — Hero featured items, latest episodes, series, movies, custom sections
- \`GET ${origin}/api/v5/catalog/latest?page={n}\` — Latest episodes (also feeds Intro posters!)
- \`GET ${origin}/api/v5/catalog/series?page={n}\` — All series
- \`GET ${origin}/api/v5/catalog/movies?page={n}\` — All movies
- \`GET ${origin}/api/v5/catalog/archive?page={n}\` — Completed series
- \`GET ${origin}/api/v5/search?q={query}\` — Search across catalog
- \`GET ${origin}/api/v5/series/{id}\` — Series details, seasons, episodes, cast
- \`GET ${origin}/api/v5/watch/{id}\` — Episode/movie metadata + next/prev episode IDs
- \`GET ${origin}/api/v5/streams/{id}\` — All playable HLS/MP4/iframe servers with real \`headers\`
- \`GET ${origin}/api/v5/full-catalog\` — Complete synced catalog snapshot
- \`GET ${origin}/api/v5/sync/status\` — Revision & auto-sync health
- \`GET ${origin}/api/android/silent-sync?since={revision}\` — Lightweight delta check (60s polling)
- \`GET ${origin}/api/android/live\` — Real-time Server-Sent Events stream

---

## 7. Complete Project Files (Ready to Create in Android Studio / Google AI Studio)

### 7.1 \`local.properties\` (add your real key locally — do NOT commit)
\`\`\`properties
MIMI_API_KEY=<YOUR_X_API_KEY>
MIMI_BASE_URL=${origin}
\`\`\`

### 7.2 \`settings.gradle.kts\`
\`\`\`kotlin
pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}
rootProject.name = "MimiCinema"
include(":app")
\`\`\`

### 7.3 \`app/build.gradle.kts\`
\`\`\`kotlin
import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
    id("org.jetbrains.kotlin.plugin.serialization")
}

val localProps = Properties().apply {
    val file = rootProject.file("local.properties")
    if (file.exists()) file.inputStream().use { load(it) }
}
val mimiApiKey = localProps.getProperty("MIMI_API_KEY") ?: ""
val mimiBaseUrl = localProps.getProperty("MIMI_BASE_URL") ?: "${origin}"

android {
    namespace = "${pkg}"
    compileSdk = 35

    defaultConfig {
        applicationId = "${pkg}"
        minSdk = 24
        targetSdk = 35
        versionCode = 500
        versionName = "5.0.0"

        buildConfigField("String", "MIMI_API_KEY", "\\"\$mimiApiKey\\"")
        buildConfigField("String", "MIMI_BASE_URL", "\\"\$mimiBaseUrl\\"")
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}

dependencies {
    val composeBom = platform("androidx.compose:compose-bom:2025.04.01")
    implementation(composeBom)
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-tooling-preview")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-extended")
    implementation("androidx.activity:activity-compose:1.10.1")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.8.7")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.8.7")

    // Adaptive Mobile / Tablet / Android TV
    implementation("androidx.compose.material3:material3-window-size-class")
    implementation("androidx.tv:tv-material:1.0.1")
    implementation("androidx.tv:tv-foundation:1.0.0-alpha12")

    // Jetpack Media3 1.11.2 (HLS + MP4 + DASH + OkHttp + MediaSession + UI)
    implementation("androidx.media3:media3-exoplayer:1.11.2")
    implementation("androidx.media3:media3-exoplayer-hls:1.11.2")
    implementation("androidx.media3:media3-exoplayer-dash:1.11.2")
    implementation("androidx.media3:media3-datasource-okhttp:1.11.2")
    implementation("androidx.media3:media3-session:1.11.2")
    implementation("androidx.media3:media3-ui:1.11.2")

    // Networking, Images, JSON & Background Silent Sync
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("com.squareup.okhttp3:okhttp-sse:4.12.0")
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.8.0")
    implementation("io.coil-kt.coil3:coil-compose:3.1.0")
    implementation("io.coil-kt.coil3:coil-network-okhttp:3.1.0")
    implementation("androidx.work:work-runtime-ktx:2.10.0")
}
\`\`\`

### 7.4 \`app/src/main/AndroidManifest.xml\`
\`\`\`xml
<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">

    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />
    <uses-permission android:name="android.permission.WAKE_LOCK" />

    <!-- Optional hardware flags so ONE APK installs on Mobile, Tablet, Android TV & TV Box -->
    <uses-feature android:name="android.hardware.touchscreen" android:required="false" />
    <uses-feature android:name="android.software.leanback" android:required="false" />

    <application
        android:name=".MimiApplication"
        android:allowBackup="false"
        android:label="${siteName}"
        android:supportsRtl="true"
        android:networkSecurityConfig="@xml/network_security_config"
        android:theme="@style/Theme.MimiCinema">

        <activity
            android:name=".MainActivity"
            android:exported="true"
            android:launchMode="singleTop"
            android:supportsPictureInPicture="true"
            android:configChanges="keyboard|keyboardHidden|navigation|orientation|screenSize|screenLayout|smallestScreenSize|uiMode">
            <!-- Mobile / Tablet launcher -->
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
            <!-- Android TV / Google TV Leanback launcher -->
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LEANBACK_LAUNCHER" />
            </intent-filter>
        </activity>
    </application>
</manifest>
\`\`\`

### 7.5 \`app/src/main/java/${pkg.replace(/\./g, '/')}/ui/intro/CinematicPosterIntro.kt\`
\`\`\`kotlin
package ${pkg}.ui.intro

import android.content.Context
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import coil3.compose.AsyncImage
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * Single-Poster Theatrical Cinema Intro (Netflix-Style Ident):
 * - Picks EXACTLY ONE fresh latest-episode poster per app entry (advances cursor in SharedPreferences).
 * - Dramatic 3-stage logo animation: pull-in & settle -> zoom-through exit.
 * - ZERO neon glow, ZERO text, ZERO loading bar, ZERO skip button.
 */
@Composable
fun CinematicPosterIntro(
    posters: List<String>,
    logoUrl: String,
    durationMs: Long = ${introDurationMs}L,
    logoScale: Float = ${manifest.intro.logoScale}f,
    logoOpacity: Float = ${manifest.intro.logoOpacity}f,
    onFinish: () -> Unit,
) {
    val context = LocalContext.current
    val selectedPoster = remember(posters) {
        val list = if (posters.isNotEmpty()) posters else listOf("${manifest.intro.backdropUrl}")
        if (list.size == 1) list.first() else {
            val prefs = context.getSharedPreferences("mimi_intro", Context.MODE_PRIVATE)
            val prevIdx = prefs.getInt("cursor", -1)
            val nextIdx = (prevIdx + 1) % list.size
            prefs.edit().putInt("cursor", nextIdx).apply()
            list[nextIdx]
        }
    }

    val posterScale = remember { Animatable(1.12f) }
    val posterAlpha = remember { Animatable(0f) }
    val iconScale = remember { Animatable(0.72f * logoScale) }
    val iconAlpha = remember { Animatable(0f) }
    val iconRotX = remember { Animatable(16f) }
    val iconRotY = remember { Animatable(0f) }
    val iconOffsetY = remember { Animatable(28f) }
    var exiting by remember { mutableStateOf(false) }

    LaunchedEffect(Unit) {
        launch { posterAlpha.animateTo(0.72f, tween(750, easing = CubicBezierEasing(0.22f, 1f, 0.36f, 1f))) }
        launch { posterScale.animateTo(1.02f, tween(durationMs.toInt(), easing = FastOutSlowInEasing)) }
        launch { iconAlpha.animateTo(logoOpacity, tween(680, easing = CubicBezierEasing(0.16f, 1f, 0.3f, 1f))) }
        launch {
            iconScale.animateTo(1.045f * logoScale, tween(740, easing = CubicBezierEasing(0.16f, 1f, 0.3f, 1f)))
            iconScale.animateTo(1.00f * logoScale, tween(420, easing = FastOutSlowInEasing))
            iconScale.animateTo(1.04f * logoScale, tween(900, easing = FastOutSlowInEasing))
        }
        launch {
            iconOffsetY.animateTo(-6f, tween(740, easing = CubicBezierEasing(0.16f, 1f, 0.3f, 1f)))
            iconOffsetY.animateTo(0f, tween(420, easing = FastOutSlowInEasing))
        }
        launch {
            iconRotX.animateTo(-2f, tween(740, easing = CubicBezierEasing(0.16f, 1f, 0.3f, 1f)))
            iconRotX.animateTo(0f, tween(420, easing = FastOutSlowInEasing))
        }
        launch {
            delay(880L)
            iconRotY.animateTo(-5f, tween(520, easing = FastOutSlowInEasing))
            iconRotY.animateTo(4.5f, tween(580, easing = FastOutSlowInEasing))
            iconRotY.animateTo(0f, tween(440, easing = FastOutSlowInEasing))
        }
        delay((durationMs - 680L).coerceAtLeast(1500L))
        exiting = true
    }

    LaunchedEffect(exiting) {
        if (!exiting) return@LaunchedEffect
        val exitMs = 680
        launch { iconScale.animateTo(1.56f * logoScale, tween(exitMs, easing = CubicBezierEasing(0.55f, 0.05f, 0.25f, 1f))) }
        launch { iconAlpha.animateTo(0f, tween(exitMs)) }
        launch { iconOffsetY.animateTo(-8f, tween(exitMs)) }
        launch { posterScale.animateTo(1.14f, tween(exitMs)) }
        launch { posterAlpha.animateTo(0f, tween(exitMs)) }
        delay(exitMs.toLong())
        onFinish()
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Color(0xFF030203))
            .focusable()
            .onPreviewKeyEvent { ev ->
                if (!exiting && ev.type == KeyEventType.KeyDown &&
                    (ev.key == Key.DirectionCenter || ev.key == Key.Enter || ev.key == Key.Back)
                ) {
                    exiting = true
                    true
                } else false
            }
            .clickable(
                indication = null,
                interactionSource = remember { MutableInteractionSource() },
                onClick = { if (!exiting) exiting = true },
            ),
        contentAlignment = Alignment.Center,
    ) {
        AsyncImage(
            model = selectedPoster,
            contentDescription = null,
            contentScale = ContentScale.Crop,
            modifier = Modifier
                .fillMaxSize()
                .graphicsLayer {
                    scaleX = posterScale.value
                    scaleY = posterScale.value
                    alpha = posterAlpha.value
                },
        )

        // Pure neutral dark vignette scrim (zero neon tint)
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(
                    Brush.radialGradient(
                        colors = listOf(Color(0x33030203), Color(0xB8030203), Color(0xF5030203)),
                    )
                )
        )

        // Large responsive unclipped app icon ONLY — coordinated 3D perspective glide & Netflix zoom-through exit
        AsyncImage(
            model = logoUrl,
            contentDescription = "${siteName}",
            contentScale = ContentScale.Fit,
            modifier = Modifier
                .padding(horizontal = 24.dp)
                .fillMaxWidth(0.56f)
                .widthIn(min = 210.dp, max = 520.dp)
                .heightIn(max = 300.dp)
                .graphicsLayer {
                    cameraDistance = 16f * density
                    scaleX = iconScale.value
                    scaleY = iconScale.value
                    rotationX = iconRotX.value
                    rotationY = iconRotY.value
                    translationY = iconOffsetY.value
                    alpha = iconAlpha.value
                },
        )
    }
}
\`\`\`

### 7.6 \`app/src/main/java/${pkg.replace(/\./g, '/')}/ui/player/MimiMedia3PlayerScreen.kt\`
\`\`\`kotlin
package ${pkg}.ui.player

import android.app.Activity
import android.view.WindowManager
import androidx.annotation.OptIn
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView
import coil3.compose.AsyncImage
import okhttp3.OkHttpClient

@OptIn(UnstableApi::class)
@Composable
fun MimiMedia3PlayerScreen(
    title: String,
    streamUrl: String,
    referer: String,
    watermarkLogoUrl: String = "${playerLogoUrl}",
    watermarkVisible: Boolean = ${manifest.player.showWatermark},
    watermarkOpacity: Float = ${playerOpacity}f,
    watermarkCorner: String = "${watermarkPos}",
    onNextEpisode: (() -> Unit)? = null,
    onPrevEpisode: (() -> Unit)? = null,
    onSwitchServer: () -> Unit = {},
    onBack: () -> Unit,
) {
    val context = LocalContext.current
    var showOverlay by remember { mutableStateOf(false) }

    // Keep screen awake during playback
    DisposableEffect(Unit) {
        val window = (context as? Activity)?.window
        window?.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        onDispose { window?.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) }
    }

    // Hardened ExoPlayer: ZERO tunneling/offload audio drift + strict single-surface release
    val player = remember(streamUrl, referer) {
        val okHttp = OkHttpClient.Builder().build()
        val dataSourceFactory = OkHttpDataSource.Factory(okHttp)
            .setUserAgent("Mozilla/5.0 (Linux; Android 14; TV) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36")
            .setDefaultRequestProperties(if (referer.isNotBlank()) mapOf("Referer" to referer) else emptyMap())

        val renderers = DefaultRenderersFactory(context)
            .setEnableDecoderFallback(true)
            .setAllowedVideoJoiningTimeMs(5000L)

        val loadControl = DefaultLoadControl.Builder()
            .setBufferDurationsMs(15_000, 50_000, 2_200, 4_200)
            .build()

        ExoPlayer.Builder(context, renderers)
            .setMediaSourceFactory(DefaultMediaSourceFactory(dataSourceFactory))
            .setLoadControl(loadControl)
            .setAudioAttributes(
                AudioAttributes.Builder()
                    .setContentType(C.AUDIO_CONTENT_TYPE_MOVIE)
                    .setUsage(C.USAGE_MEDIA)
                    .build(),
                /* handleAudioFocus = */ true,
            )
            .build().apply {
                setMediaItem(MediaItem.fromUri(streamUrl))
                prepare()
                playWhenReady = true
            }
    }

    DisposableEffect(player) {
        onDispose {
            player.stop()
            player.clearMediaItems()
            player.release()
        }
    }

    // Pure static clean watermark — zero animations, zero glow, zero rings.

    val cornerAlign = when (watermarkCorner) {
        "top-left" -> Alignment.TopStart
        "bottom-left" -> Alignment.BottomStart
        "bottom-right" -> Alignment.BottomEnd
        else -> Alignment.TopEnd
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Color.Black)
            .focusable()
            .onPreviewKeyEvent { ev ->
                if (ev.type != KeyEventType.KeyDown) return@onPreviewKeyEvent false
                when (ev.key) {
                    Key.DirectionCenter, Key.Enter, Key.MediaPlayPause -> {
                        if (player.isPlaying) player.pause() else player.play()
                        showOverlay = true
                        true
                    }
                    Key.MediaFastForward, Key.DirectionLeft -> {
                        player.seekTo((player.currentPosition + 10_000L).coerceAtMost(player.duration.coerceAtLeast(0L)))
                        true
                    }
                    Key.MediaRewind, Key.DirectionRight -> {
                        player.seekTo((player.currentPosition - 10_000L).coerceAtLeast(0L))
                        true
                    }
                    Key.MediaNext, Key.ChannelUp -> { onNextEpisode?.invoke(); true }
                    Key.MediaPrevious, Key.ChannelDown -> { onPrevEpisode?.invoke(); true }
                    Key.Menu, Key.Info, Key.DirectionUp, Key.DirectionDown -> {
                        showOverlay = !showOverlay
                        true
                    }
                    Key.Back -> {
                        if (showOverlay) { showOverlay = false; true } else { onBack(); true }
                    }
                    else -> false
                }
            }
    ) {
        AndroidView(
            factory = { ctx ->
                PlayerView(ctx).apply {
                    this.player = player
                    resizeMode = AspectRatioFrameLayout.RESIZE_MODE_FIT
                    useController = true
                    keepScreenOn = true
                }
            },
            modifier = Modifier.fillMaxSize(),
        )

        if (watermarkVisible && watermarkLogoUrl.isNotBlank()) {
            AsyncImage(
                model = watermarkLogoUrl,
                contentDescription = null,
                modifier = Modifier
                    .align(cornerAlign)
                    .padding(horizontal = 24.dp, vertical = 18.dp)
                    .widthIn(min = 68.dp, max = 128.dp)
                    .graphicsLayer {
                        alpha = watermarkOpacity.coerceIn(0.25f, 1f)
                    },
            )
        }

        if (showOverlay) {
            Column(
                modifier = Modifier
                    .align(Alignment.TopCenter)
                    .padding(16.dp)
                    .background(Color(0xCC090407), RoundedCornerShape(14.dp))
                    .border(1.dp, Color(0x40FFFFFF), RoundedCornerShape(14.dp))
                    .padding(horizontal = 16.dp, vertical = 10.dp),
            ) {
                Text(text = title, color = Color.White)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(top = 8.dp)) {
                    Button(
                        onClick = onSwitchServer,
                        colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFFF1F4B)),
                    ) { Text("تبديل السيرفر") }
                    Button(
                        onClick = { player.seekTo(player.currentPosition) },
                        colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF27131B)),
                    ) { Text("مزامنة الصوت") }
                    Button(
                        onClick = onBack,
                        colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF1A1A22)),
                    ) { Text("رجوع") }
                }
            }
        }
    }
}
\`\`\`

### 7.7 \`app/src/main/java/${pkg.replace(/\./g, '/')}/data/MimiApiClient.kt\`
\`\`\`kotlin
package ${pkg}.data

import ${pkg}.BuildConfig
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import java.util.concurrent.TimeUnit

class MimiApiClient(
    private val baseUrl: String = BuildConfig.MIMI_BASE_URL.ifBlank { "${origin}" }.trimEnd('/'),
    private val apiKey: String = BuildConfig.MIMI_API_KEY,
) {
    private val client = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(25, TimeUnit.SECONDS)
        .build()

    suspend fun getJson(path: String): String? = withContext(Dispatchers.IO) {
        val req = Request.Builder()
            .url("\$baseUrl\$path")
            .header("X-API-Key", apiKey)
            .header("Accept", "application/json")
            .get()
            .build()
        client.newCall(req).execute().use { res ->
            if (res.isSuccessful) res.body?.string() else null
        }
    }

    suspend fun fetchUiLayouts() = getJson("/api/v5/ui-layouts")
    suspend fun fetchHome() = getJson("/api/v5/home")
    suspend fun fetchLatest(page: Int = 1) = getJson("/api/v5/catalog/latest?page=\$page")
    suspend fun fetchSeries(page: Int = 1) = getJson("/api/v5/catalog/series?page=\$page")
    suspend fun fetchMovies(page: Int = 1) = getJson("/api/v5/catalog/movies?page=\$page")
    suspend fun fetchSeriesDetail(id: String) = getJson("/api/v5/series/\$id")
    suspend fun fetchStreams(id: String) = getJson("/api/v5/streams/\$id")
    suspend fun checkSilentSync(sinceRevision: Long) = getJson("/api/android/silent-sync?since=\$sinceRevision")
}
\`\`\`

---

## 8. Additional Ready-to-Download Live SDK Files on This Server

- Universal Kotlin Sync Client: \`${origin}/api/android/sdk/MimiUniversalSync.kt?download=1\`
- Universal Sync Config JSON: \`${origin}/api/android/sdk/mimi-universal-sync-config.json?download=1\`
- Full Media3 Player Activity: \`${origin}/api/android/sdk/MimiMedia3PlayerActivity.kt?download=1\`
- Android TV Leanback Host Activity: \`${origin}/api/android/sdk/MimiTvMainActivity.kt?download=1\`
- WorkManager Silent Sync Worker: \`${origin}/api/android/sdk/MimiSilentSyncWorker.kt?download=1\`
- Gradle Media3 Deps: \`${origin}/api/android/sdk/build-media3-deps.gradle.kts?download=1\`
- Leanback Manifest Snippet: \`${origin}/api/android/sdk/AndroidManifest-TV-snippet.xml?download=1\`

---

## 9. Live Synced Admin Configuration Snapshot (JSON)

\`\`\`json
${JSON.stringify(manifest, null, 2)}
\`\`\`
`;
}
