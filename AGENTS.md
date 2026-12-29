# AGENTS.md — NEON APEX Engineering & AI Agent Guide

This document is the authoritative operating manual for AI coding agents and human engineers working on **NEON APEX** (`top.gcrdev.neonapex`). Read this file (alongside workspace root `E:\AI\google\AGENTS.md`) before modifying rendering, physics, tracks, progression, customization, UI, i18n, or Android/Windows packaging.

---

## 1. Project Identity & Architecture

- **Product**: **NEON APEX** — 3D Photorealistic Arcade Racing Game (`v2.5.7` released baseline; `v2.5.8-staging` on `main` with modern PBR world visuals, spatial chunking & AAA dual benchmark suite).
- **Single-Codebase, Triple-Platform Stack**:
  - **Web**: Vite 6 + TypeScript 5.6 + Three.js `^0.170.0` (WebGL2 + EffectComposer + MSAA/SMAA + Jimenez 2014 `MipmapBloomPass` + Texel-Scaled Shadows + Zero-PointLight Streetlight Asphalt Pools + Interior-Parallax City Skyline Kit) + 100% Procedural Web Audio API + 8 Streamed Original BGM Tracks + **`@rgc/game-kit v0.1.3`**, deployed to **Cloudflare Workers Static Assets** (`neon-apex.gcrdev.top`) and synced automatically to DreamStar Studio Portal R2 (`games.gcrdev.top/play/neon-apex`) via `.github/workflows/deploy-r2.yml`.
  - **Android Native**: **Capacitor 7** (`capacitor.config.ts` + `android/`) wrapping `./dist` for 100% offline execution inside Android System WebView (`top.gcrdev.neonapex`), with **TapSDK `v4.11.3`** (login + cloud save) and **TapADN `5.3.5.6`** (rewarded ads, currently switch-hidden via `adsEnabled: false`), compiled via GitHub Actions (`.github/workflows/build-android.yml`).
  - **Windows Desktop Native**: Self-contained `.NET 8 WinForms + WebView2` launcher (`desktop/NeonApexDesktop.csproj` → `NEON-APEX.exe`), mapping `./www/` (`./dist` copy) to virtual host `app.neonapex.local` for zero-port 100% offline gameplay.
- **GitHub Repository**: `https://github.com/rgc-projects/neon-apex` (production branch: `main`).
- **TapTap Store Identity**: Developer `518531` (逐梦星空工作室), App ID `1105827` (`https://www.taptap.cn/app/1105827`).
- **Version Sync Invariant**: Every formal release bump MUST stay synchronized across `package.json`, `android/app/build.gradle` (`versionCode` + `versionName`), `desktop/NeonApexDesktop.csproj`, and `CHANGELOG.md`.

---

## 2. Repository Structure & Module Map

```text
neon-apex/
├── index.html                        # App shell: Locked Global Nav Shell, Balanced Lobby, Side-Split Garage, Track Atlas, Settings, HUD, Touch Controls, Pause, Results
├── vite.config.ts                    # base: './', es2022 target, manualChunks: { three }, @rgc/game-kit strip plugin
├── rgc.config.ts                     # @rgc/game-kit v0.1.3 multi-target config (web / taptap 1105827 / android top.gcrdev.neonapex; adsEnabled: false)
├── wrangler.jsonc                    # Cloudflare Workers Static Assets (directory: ./dist, SPA fallback)
├── capacitor.config.ts               # Capacitor 7 config (appId: top.gcrdev.neonapex, webDir: dist, https scheme)
├── CHANGELOG.md                      # Synchronized Web / Android / Windows / TapTap release & staging history
├── .github/workflows/
│   ├── build-android.yml             # CI: Node 22 + JDK 21 + Gradle 8.11.1 -> NEON-APEX-v<ver>-android.apk & .aab
│   └── deploy-r2.yml                 # Reusable RGC Portal R2 auto-publish on push to main
├── desktop/                          # Self-contained .NET 8 + WebView2 Windows launcher (bin/ & obj/ gitignored)
├── public/
│   ├── privacy.html                  # Standalone Chinese privacy policy page (live at /privacy.html)
│   ├── models/                       # 5 bundled Draco-compressed GLBs + pre-rendered car thumbnails
│   ├── world/                        # Poly Haven CC0 HDRIs, 2K sky domes, 2K scanned PBR road textures & Draco+WebP cliff/foliage kits
│   ├── audio/bgm/                    # 8 normalized original theme soundtrack MP3s (streamed with 650ms crossfade)
│   ├── draco/                        # Offline Draco WASM decoder (zero runtime CDN requests)
│   ├── manifest.json                 # PWA fullscreen manifest (start_url: "./")
│   └── _headers                      # Cloudflare immutable asset caching headers
├── android/                          # Capacitor 7 Android native project (TapSDK v4.11.3 + TapADN 5.3.5.6; arm64-v8a / armeabi-v7a)
├── scripts/
│   ├── run-tests.mjs                 # Automated Node test runner (26 suites incl. benchmark_metrics, world_lighting, world_surfaces raycast audit, track_visibility, instance_buckets, frame_pacer, runtime_recovery)
│   ├── check_dev_stripping.mjs       # 3-target production gate (taptap / android / web): 0 src/dev leakage + bundle size report (standalone app budget: 512 MB)
│   ├── check_webview_compat.mjs      # Chrome 70 / ES2018 WebView compatibility gate (0 inset:/:has()/complex :not()/ES2020+ syntax)
│   └── benchmark_perf.mjs            # Zero-dependency Chrome CDP automated GPU/FPS/visual regression benchmark CLI
├── docs/
│   ├── CUSTOMIZATION_AND_LAB_DESIGN.md  # Customization Garage 2.0, PI/aero math & Studio Lab 3.0 design
│   ├── TRACK_AND_DRIFT_DESIGN.md        # Track geometry, banking, zero-clipping & drift physics specification
│   ├── TESTING.md                       # 4-layer QA matrix, test suites, strip gate & multi-viewport benchmarks
│   └── HANDOFF.md                       # Project handover, work summary, tooling inventory & backlog
└── src/
    ├── main.ts                       # DOMContentLoaded -> new GameEngine()
    ├── types.ts                      # Shared interfaces (CarSpec, TrackConfig, InputState, RacerHUDTelemetry, etc.)
    ├── style.css                     # Full responsive theme (AAA UI v5.0: Locked Shell, Tactical Chamfer Buttons, Balanced Lobby, Side-Split Showroom, Portrait)
    ├── assets/fonts/                 # Offline Chakra Petch 700 normal & italic WOFF2 (20.5 KB total, zero CDN)
    ├── i18n/i18n.ts                  # Reactive zh-CN / en-US dictionary, DOM binder, localized car/track getters
    ├── settings/SettingsManager.ts   # Graphics / Controls / Audio settings, GPU auto-tiering & custom HUD layouts
    ├── platform/NativeBridge.ts      # Capacitor.isNativePlatform()-guarded StatusBar, Haptics, Orientation, Back Button, TapSDK/TapADN bridges
    ├── game/GameEngine.ts            # Main loop, dynamic WebGL2/Direct render pipeline, shader prewarm, showroom framing & race state machine
    ├── config/                       # cars.ts (5 supercars), tracks.ts (11 circuits), isleOfManTrack, nujiangTrack, auroraFjordTrack, superAkinaTrack, etc.
    ├── track/                        # TrackSpline.ts, TrackBuilder.ts, SceneryBuilder.ts, TrackVariant.ts, PilotRoadside.ts, DaytimeTerrain.ts, DaytimeLandmarks.ts, ViaductSupports.ts, BuildSteps.ts, spatial/{TrackChunkIndex,VisibleRangePool,TrackVisibility,InstanceBuckets}.ts
    ├── render/                       # Modular PBR world rendering: lighting/{WorldLighting,SunShadowController}, post/MipmapBloomPass, road/{RoadSurfaceMaterial,RoadsideGeometry}, terrain/TriplanarTerrainMaterial, assets/{EnvironmentKitLoader,Foliage,LocalGLTF}, world/{AerialPerspective,SceneryLOD,WaterMaterial,WorldMaterialLibrary}
    ├── runtime/                      # FramePacer.ts, RaceFeedbackBus.ts, RuntimeRecovery.ts, FrameDiagnostics.ts, GpuFrameTimer.ts, BenchmarkMetrics.ts, BenchmarkRun.ts
    ├── race/                         # RaceRoute.ts, RaceProgress.ts, GhostSystem.ts (two-pass Fresnel GLB hologram + IndexedDB LRU)
    ├── records/RecordsManager.ts     # Records v2/v3 keyed by track:route:direction:mode:laps:rulesetVersion
    ├── progression/                  # Unified ProfileRepository/ProfileSlots (NAP2 raw-DEFLATE), TapCloudSession, RewardedAdService, CurrencyManager, CarShop, AchievementCatalog/Manager, MasteryManager, CosmeticManager, PerformanceCalculator/Manager, VehicleMechanicalLoadout, VehicleVisualLoadout, LiveryPresets, SavedBuilds, ShareCodeCodec
    ├── vehicle/                      # CarPhysics.ts, CarModel.ts (multi-GLB normalizer, liveries, 8 rims, 8 spoilers, 5 exhausts), SupercarLoader.ts
    ├── ai/AIDriver.ts                # 4-tier PI-matched AI with legal 6-slot builds, apex hunting & 5-chassis diversity
    ├── camera/CameraController.ts    # Chase/Hood modes, ultrawide mobile FOV compensation, drift lookahead, draw distance
    ├── audio/AudioEngine.ts          # Zero-asset Web Audio 6-gear layered engine synth, screech, nitro, SFX & synthwave BGM
    ├── vfx/                          # ParticleSystem.ts, SkidMarkSystem.ts, SpeedLinesOverlay.ts, DestructibleProps.ts
    ├── ui/
    │   ├── AppShellNav.ts            # Unified zero-jitter global navigation shell & page routing
    │   ├── MenuUI.ts                 # Balanced Lobby, 1-Tap Race Setup Sheet, Master–Detail Track Atlas & Side-Split My Garage
    │   ├── DealershipUI.ts           # Side-Split Car Dealership Showroom (filters, sound preview, showroom test drive, purchase)
    │   ├── GarageUI.ts               # Customization Workshop 2.0 (performance, tuning, aero, rims, liveries, presets, share codes)
    │   ├── AchievementsModal.ts      # 18-achievement showcase & claim modal
    │   ├── SettingsUI.ts             # Multi-tab Settings Hub (Graphics + Benchmark trigger / Controls + Chase Cam Style / Audio + BGM Radio / Save / Language)
    │   ├── BenchmarkUI.ts            # Live cinematic benchmark telemetry HUD & post-run AAA summary modal (Avg / 1% Low / 0.1% Low / P95 / P99 / GPU ms / timeline chart)
    │   ├── HudLayoutEditor.ts        # Drag-and-drop mobile touch HUD layout editor (3 presets, 2 cloud slots, NAH1 share codes, 60s preview)
    │   ├── HUD.ts / TouchControls.ts / ResultsUI.ts / PrivacyModal.ts
    │   └── components/               # TrackPosterArt.ts, UiIcons.ts, VehiclePerformanceStrip.ts, VehicleSelectorCard.ts, LiveryControls.ts, SharePanel.ts, SaveTab.ts, TapAccountBar.ts, TapGuestPrompt.ts, RewardedVideo.ts
    └── dev/                          # DEV-ONLY (0-byte stripped in prod): DevApexLab.ts, StudioStage.ts, ProvingGroundTrack.ts, MountAudit.ts, etc.
```

---

## 3. Hard Engineering Invariants (Do Not Break)

### A. Single-Codebase Parity, DEV Stripping & Bundle Budget
1. **Zero-Byte `src/dev/` Stripping, Standalone Bundle Budget & Chrome 70 WebView Gate (`npm run check:strip` + `check_webview_compat.mjs`)**:
   - Production builds across `taptap`, `android`, and `web` MUST contain `0` `src/dev` modules and `0` lab symbols. NEON APEX ships as a standalone Android APK / Windows Desktop / Web app (`rgc.config.ts` `maxBundleMB: 512`, current dist `~35.3 MB` including 8 BGM tracks + Poly Haven CC0 2K PBR/HDRI/Draco world assets), while `node scripts/check_webview_compat.mjs` MUST pass with `0` issues (Chrome 70 / ES2018 target, `0` CSS `inset:` / `:has()` / complex `:not(A B)`).
   - **NEVER put `#dev-apex-lab-pill` or `devlab-open` selectors inside `src/style.css`** — keep all Dev Lab CSS injected strictly from `src/dev/DevApexLab.ts` so it strips cleanly in production!
2. **Zero Handling Drift**: Keep stock vehicle specs in `src/config/cars.ts` and core baseline handling in `src/vehicle/CarPhysics.ts` untouched unless explicitly requested by the user.
3. **Desktop WebGL2 Fidelity Must Stay Untouched**: On desktop browsers (`!isMobileDevice()`), `SettingsManager.detectRecommendedPreset()` MUST default to `'ultra'` (DPR cap `2.0`, 4× WebGL2 MSAA + HDR `UnrealBloomPass` + `SMAAPass`, `9800m` far plane).
4. **Offline-Safe Asset Loading**: Resolve static files in `public/` using `import.meta.env.BASE_URL` (with `base: './'`). Keep `Chakra Petch` WOFF2 fonts bundled in `src/assets/fonts/`. Never introduce runtime CDN URLs.
5. **Web-Safe Native Guarding**: Isolate Capacitor / TapSDK / TapADN bridges inside `src/platform/NativeBridge.ts` guarded by `Capacitor.isNativePlatform()`.

### B. Android TapSDK v4 & TapADN 5.3.5.6 Invariants
1. **ABI Filter**: Keep `abiFilters 'arm64-v8a', 'armeabi-v7a'` in `android/app/build.gradle` (TapADN `5.3.5.6` ships ARM `.so` binaries only; omitting this breaks `libdirichlet.so` on x86_64 emulators and inflates APK size).
2. **Session Restore Order**: Always await `TapInitCallback` before attempting silent TapTap session restoration (`4ea6494`).
3. **Ads Remote Switch & Debug Logs**: Keep `defaultRemoteConfig: { adsEnabled: false }` in `rgc.config.ts` until formal software copyright & TapADN media approval is granted, and keep verbose TapADN logs gated behind `BuildConfig.DEBUG`.

### C. Mobile & Android WebView Performance Rules
1. **No Per-Frame `backdrop-filter: blur()` During Mobile Racing**: Keep `backdrop-filter: none !important` on `body.touch-mode` and `body.native-app` in-race HUD and touch buttons.
2. **No Expensive 2D Canvas Effects at 60 Hz**: Keep `#minimap-canvas` static outline cached offscreen (`minimapBgCanvas`), throttle dot redraws to ~20 Hz (`48ms`), and NEVER use `ctx.shadowBlur`.
3. **Dispose GPU Resources on Pipeline Switch**: Explicitly `.dispose()` replaced `EffectComposer` / `WebGLRenderTarget` / customizer geometries/materials to prevent Android WebView OOM.
4. **Zero Per-Frame GC Allocations**: Reuse scratch `THREE.Vector3` instances inside `GameEngine` and physics loops.

### D. Pure i18n Discipline (`zh` / `en`)
1. **No Mixed Bilingual Slashes**: Never hardcode mixed `"ENGLISH / 中文"` labels in HTML or TS; every visible UI string must come from `src/i18n/i18n.ts`.
2. **Symmetric Dictionaries**: Every key in `ZH` requires a matching key in `EN`; every track in `TRACK_CONFIGS` requires English metadata in `TRACK_EN_DESC`.

### E. Gameplay Opt-In Defaults, Lighting & Track Safety
1. **Assist Switches Default to `false`**: `neon_apex_allow_drift_nitro`, `neon_apex_enable_straight_overdrive`, `neon_apex_enable_hyper_nitro`, and `speedAssist` default to `false`.
2. **Track Geometry**: Every new or modified circuit MUST follow `docs/TRACK_AND_DRIFT_DESIGN.md` (`minSep3D >= 100m`, zero bridge/terrain clipping, 4-mode drift validation).
3. **Lighting & Tone Mapping**: Keep `THREE.ACESFilmicToneMapping`, restrained charcoal asphalt (`#212835`–`#282c36`), steep `dirRimLight` (`y >= 155`), and preset-independent `graphics.brightness` (`0.8–1.4`).

### F. CSS, Shell Bar & WebGL Compositing Pitfalls (Already Solved — Preserve!)
1. **Zero-Jitter Global Shell Bar**: Keep `.app-shell-bar` as a 3-column CSS Grid (`grid-template-columns: 1fr auto 1fr;`) with `.shell-left { justify-self: start }`, `.shell-nav-tabs { justify-self: center }`, and `.shell-right { justify-self: end }` so switching between `NEON APEX` and `← 返回大厅` causes **0 px** horizontal shift.
2. **`backdrop-filter` Fixed Containing Block Trap**: Any ancestor with `backdrop-filter` (`.glass-panel`) becomes a containing block for `position: fixed` descendants. Keep `#race-mods-popover` as a direct child of `.hub-body` (sibling of `#hub-race-card`), never inside `.glass-panel`.
3. **WebGL `position: relative` Dropdown Invisibility Bug**: Keep `#garage-car-dropdown` as `position: static` inside `.garage-v2-drawer`.
4. **Chromium Short-Landscape WebGL Compositor Bug**: Inside `@media (max-height: 540px)`, full-screen modals (`#circuit-catalog-modal`, `#settings-modal`) MUST use opaque `#070d1c` / `#090f24` backgrounds with `backdrop-filter: none`, `isolation: isolate`, and `transform: translateZ(0)`.
5. **No CSS Nesting**: Keep all `@media` blocks top-level for Android WebView API 23 compatibility.

### G. 3D Photorealistic Outer-Scenery, Viaduct Preservation & 165Hz Performance Invariants
1. **Preserve Original Elevated & Interlaced Viaduct Structure**: When upgrading outer-scenery visuals, NEVER attach continuous side-fill embankments (`verge_bank`) or solid retaining walls onto elevated viaducts or interlaced mountain passes (such as Isle of Man Snaefell mountain section or Nujiang 72-hairpin pass). Only grade terrain to meet the road in naturally flat residential/town zones (e.g., Isle of Man's 4 flat town segments via `townGradeAt` directly modulating `ribGeo` with ~270m smooth slope transitions + selective town pier omission).
2. **Exact Rendered-Triangle Placement & Automated Raycast Gate**: Every terrain-grounded building, tree, shrub, or rock MUST sample its Y coordinate against the **exact rendered terrain triangle mesh** (e.g., `createManxSurfaceSampler` + `THREE.Raycaster`), never against a loose or downsampled height approximation. All placement invariants (0 buried, 0 floating, 0 submerged, 0 road intersections across forward & reverse runs) MUST remain asserted in `scripts/test_world_surfaces.ts`.
3. **Dual-Scale Macro/Micro Triplanar Rock & Organic Snow**: For towering mountain ranges (e.g., Nujiang 72-hairpin), use dual-scale triplanar sampling (`78m` macro strata + `14m` micro fracture) with `260×260` domain-warped eroded ridged massifs and low-frequency snowline undulation to eliminate repetitive tiling and angular low-poly peaks.
4. **High-Refresh (120/165Hz) Shadow, LOD & Precompile Discipline**:
   - Use daytime/nighttime tiered texel-snapped directional shadows (`Ultra` daytime `1536² / 84m`, night `1024² / 64m`), and disable `castShadow` / `customDepthMaterial` on dense micro-foliage (`shrub_04`) and distant `'mid'` rock LOD buckets.
   - Keep `precompileScene()` covering all 6 active racers (player + 5 AI) and every unique hidden scenery/kit material so switching vehicles or crossing spatial chunks never triggers 100ms+ shader-compilation hitches.
   - Before and after any rendering, scenery, or lighting change, run `node scripts/benchmark_perf.mjs --label <name> --preset ultra` and compare against baseline (`--baseline`) to verify Avg FPS, 1% Low, Avg CPU/GPU ms, Draw Calls, and Triangles stay regression-free.
5. **AAA 3-Layer Lighting, Specular AA & Karis Mipmap Bloom Invariants**:
   - **Never revert to `UnrealBloomPass`**: Keep `src/render/post/MipmapBloomPass.ts` (5-mip Jimenez 2014 13-tap Karis-weighted downsample + 9-tap tent upsample with `NaN/Inf` sanitization) to guarantee circular optical bloom with zero hard-edged square fireflies and ~17% lower GPU cost.
   - **Preserve Tokuyoshi–Kaplanyan Specular AA** in `src/vehicle/ChassisPaint.ts` (`dFdx`/`dFdy` normal-variance roughness & clearcoatRoughness widening on creases only, keeping broad curved panels mirror-glossy).
   - **Keep HDRI IBL Firefly Clamp at `16 → 32`** in `src/render/lighting/WorldLighting.ts` (`clampIblRadiance`): prevents FP16 `+Infinity` overflow from 65k–110k Pure Sky sun discs while preserving vibrant sunlit IBL fill across cars, chrome, and roads (never crush back to `3.5 → 7.0`).
   - **Preserve `phantom-p1.glb` Wheel Strip**: Keep the `carbonMat` (`Vehicle_Exterior_mm_misc`) factory caliper removal inside `CarModel.ts` `spinPivot` and its regression assertion in `scripts/test_glb_mounts.ts`.

---

## 4. Essential Commands & Environment Notes

### Development, Testing & Packaging
```powershell
npm install
npm run dev                  # Local Vite dev server (or: npx vite --port 5174 --strictPort)
npx tsc --noEmit             # Strict TypeScript check
node scripts/run-tests.mjs   # Full automated unit & invariant suite (26 suites incl. world_surfaces, world_lighting, track_visibility, instance_buckets, benchmark_metrics)
npm run check:strip          # 3-target production build + 0 src/dev leakage + standalone bundle budget gate
node scripts/check_webview_compat.mjs  # Chrome 70 / ES2018 syntax & CSS WebView compatibility gate
node scripts/benchmark_perf.mjs --label dev-check --preset ultra  # Automated headless Chrome CDP GPU/CPU/FPS benchmark + golden captures
npm run build                # Web target build -> ./dist
npm run build:taptap         # TapTap target build
npm run pack:android         # Build + sync Capacitor Android project
npm run deploy:dry           # Verify Web build + Cloudflare Workers bundle dry-run
```

### Windows + WSL GitHub Push Rule
- PowerShell on Windows is **Windows PowerShell 5.1** (never chain with `&&`; use `;`).
- **ALL GitHub remote operations** (`git push`, `gh repo`, `gh run`, PRs, tags) MUST run through **WSL `gh` (`rgc318`)**:
  ```powershell
  wsl bash -lc "cd /mnt/e/AI/google/neon-apex && gh auth setup-git && git status -sb && git push origin main"
  ```
- Never run `git push --force`, delete remote branches, or upload to TapTap without explicit user confirmation.

### Local Web First vs. Android Testing
- Prefer fast local Web verification (`http://127.0.0.1:5174/`) for all UI, gameplay, customization, and economy work; use Android emulators or physical devices only when testing native Capacitor / TapSDK / TapADN bridges.
- Local Android APK compilation runs via GitHub Actions (`.github/workflows/build-android.yml`, Ubuntu + Node 22 + JDK 21 + Android SDK 35 + Gradle 8.11.1).

---

## 5. Mandatory Pre-Commit Verification Gate

Before committing or pushing to `main`:
1. `npx tsc --noEmit` exits `0`.
2. Automated unit & invariant suites pass (`node scripts/run-tests.mjs`, or targeted suites covering all changed subsystems including `world_surfaces`, `world_lighting`, `track_visibility`, `instance_buckets`, `benchmark_metrics`, `frame_pacer`, `runtime_recovery`).
3. `npm run check:strip` exits `0` across all 3 targets (`taptap`, `android`, `web`) with `0` `src/dev` leakage, and `node scripts/check_webview_compat.mjs` exits `0`.
4. Any UI, CSS, model, scenery, or VFX change MUST be verified in a real browser across **Desktop (`1600×900`)**, **Mobile Landscape (`915×412`)**, and **Mobile Portrait (`390×844`)** with every keyframe screenshot visually inspected (`0` console/WebGL errors, `0` clipping, `0` horizontal overflow), plus `node scripts/benchmark_perf.mjs` when modifying rendering/scenery/lighting.
5. Verify `git diff --stat -- src/config/cars.ts src/vehicle/CarPhysics.ts` is empty whenever handling was not meant to change.
