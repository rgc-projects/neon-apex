# NEON APEX — 3D Arcade Racing (Web + Android + Windows)

A single-codebase, triple-platform 3D arcade racing game fusing high-speed twilight & sunlit highways, decoupled slip-angle drifting, deep vehicle customization, and procedural synthwave audio — built with **Vite + TypeScript + Three.js (WebGL2) + Web Audio API + `@rgc/game-kit v0.1.3`**, deployed to **Cloudflare Workers / DreamStar Studio R2 Portal**, packaged for **Android (Capacitor 7 + TapSDK v4)**, and shipped natively on **Windows (`.NET 8 + WebView2`)**.

- **Web Live**: `https://neon-apex.gcrdev.top` · Studio Portal: `https://games.gcrdev.top/play/neon-apex`
- **Privacy Policy**: `https://neon-apex.gcrdev.top/privacy.html`
- **TapTap Store (Android + Windows)**: `https://www.taptap.cn/app/1105827`
- **Current Baseline**: `v2.4.0` (Android `versionCode 20` · Windows `2.4.0.0`) with **v2.5.0-staging** integrated on `main`

---

## Key Features

- **11 Distinct Original Handcrafted Circuits / 27 Total Playable Routes** (*11 Standard + 7 Reverse + 8 Solo Sector Time Trials + 1 Driver License Challenge*):
  | # | Circuit | Chinese Name | Length | Max Bank | Default Laps | Highlights |
  | :-: | :--- | :--- | :---: | :---: | :---: | :--- |
  | 1 | Neon Bayshore Expwy | 霓虹湾岸高速 | 3.85 km | 30° | 3 | Elevated urban night highway, 90° ramps & 30° skyline bowl |
  | 2 | Hyperion Bay Bridge | 海湾跨海大桥 | 4.16 km | 34° | 3 | Golden-hour suspension bridge, 34° ocean bowl & flowing S-curves |
  | 3 | Sub-Zero Express Tunnel | 地下高速隧道 | 3.40 km | 35° | 3 | Vaulted concrete tunnels, giant vents & 35° high-banked bowl |
  | 4 | Shadow Pine Pass | 苍松暗夜盘山道 | 3.68 km | 34° | 3 | Moonlit alpine pass, pine fog & 4 varied-bank downhill hairpins |
  | 5 | Emerald Harbor GP | 翡翠海港街道赛 | 4.10 km | 11° | 3 | Precision 4°–11° low-bank technical street hairpins & harbor tunnel |
  | 6 | Apex Grand Island | 极境环岛大满贯 | 11.9 km | 34° | 2 | Multi-biome coastal tour: city, bridge, volcano, tunnel & lighthouse |
  | 7 | Astral Island GP | 星穹环岛耐力赛 | 60.7 km | 32° | 1 | Full-scale 60.7 km island endurance course with 160+ bends & hyper straight |
  | 8 | Crimson 72 Bends | 赤崖 72 拐云端天路 | 7.32 km | 18° | 2 | High-altitude plateau stacked Z-hairpins (154m drop, R=39m bends) |
  | 9 | Aurora Fjord Labyrinth | 极光星湾 24 弯迷宫 | 20.8 km | 20° | 1 | 11-arm radial basalt fjord labyrinth under animated northern lights |
  | 10 | Apex Nightfall Touge | 极夜苍穹 · 极限蛇形天道 | 26.1 km | 35° | 1 | 5 extreme-banked rollercoaster serpentine ribbons, 5 hairpins & 3 straights |
  | 11 | Solar Redrock Canyon | 烈日红岩峡谷 | 5.41 km | 28° | 3 | Bright sunlit desert canyon, 30m wide curves, 4 natural stone arches & 28° sunbowl |

- **5 Playable GT & S-Class Hypercars (Offline Draco-Compressed 3D GLB Models + 6-Tier Rank / PI)**:
  - **APEX-V12** (*Balanced · Stock `A 762` → Max `S2 908`*) — All-round GT3 downforce and predictable drift control.
  - **PHANTOM-X** (*Top Speed · Stock `S1 806` → Max `S2 921`*) — Low-drag endurance speed weapon with quad super-nitro thrust.
  - **KATANA-RS** (*Drift Master · Stock `A 786` → Max `S2 916`*) — Lightweight mountain drift coupe with swan-neck GT3 wing and rapid boost charging.
  - **VALKYRIE-GT** (*S-Class Hyper · Stock `S1 896` → Max `S2 947`*) — Flagship wedge hypercar with biplane DRS wing and rock-solid high-bank grip.
  - **ECLIPSE-EVO** (*EV Prototype · Stock `S2 900` → Max `X 950`*) — Quad-motor stealth-carbon electric hypercar with cyan plasma thrusters and peak corner-exit torque.

- **Deep Customization Workshop 2.0, Car Dealership & Share Codes**:
  - **Mechanical & Tuning**: 6 upgrade slots, 20 performance parts, 5 horizontal-tradeoff tuning sliders, aero downforce PI calculation, and layered engine audio synthesis.
  - **Visual & Liveries**: 9 paint materials, multi-layer procedural liveries, 12 curated motorsport presets, 8 forged rims, 8 spoilers, and 5 dynamic 3D exhaust assemblies.
  - **Compact Base32 Share Codes**: Export and import tune/livery builds with automatic missing-parts delta checkout and rollback safety.
  - **Dedicated Dealership & Economy**: 10× realistic CR economy, sound rev preview, showroom test drive, 18 achievements (`540,000 CR` total), 4-tier PI-matched AI rivals, and `+15%` Purist no-assist bonus.

- **AAA Showroom UI v5.0 & Custom Mobile Touch HUD**:
  - Zero-jitter 3-column Global Navigation Shell (`0px` tab shift), offline `Chakra Petch` racing typography, balanced Lobby, Master–Detail Track Atlas with luminous top-down blueprints, and 3-column Side-Split Showroom for both My Garage and Car Dealership.
  - Drag-and-drop **Touch HUD Layout Editor** (3 presets + 2 cloud slots + `NAH1` layout share codes + 60s preview drive) and 1-tap in-race steering switch (**Floating Joystick / Left-Right Buttons / Tilt Gyro**).
  - **Two-Pass Fresnel Hologram Ghost Car** (IndexedDB LRU storage, solo runs) and 3-tier Steering Assist (`Standard / Sport / Manual`) + optional Beginner Speed Assist.

- **Unified Profile V2, TapTap Cloud Save & Bilingual i18n (`简体中文` / `English`)**:
  - Dual-slot atomic local saves, CRDT domain merge, raw-DEFLATE `NAP2` backup codes, `.neonapex` file export/import, and Android TapSDK v4 login/cloud sync.
  - Zero-reload bilingual UI, standalone privacy policy (`public/privacy.html`), and first-launch privacy consent modal.

---

## Controls

| Input | Action |
| :--- | :--- |
| `W / S` or `↑ / ↓` | Throttle / Brake & Tap-Brake Drift (hold in green zone during `3-2-1` for **Perfect Start**) |
| `A / D` or `← / →` | Steer (tighten apex, side-pull, or counter-steer out of drifts) |
| `Space` (Hold) | Handbrake Drift (release after charging for Tier 1–3 Drift Boost) |
| `Shift` / `E` / `N` | Nitro / Super Nitro (≥82% triggers Overdrive boost) |
| `C` / `R` / `M` / `Esc` | Camera (`CHASE`/`HOOD`) / Track Reset / Mute / Pause |
| `F9` *(DEV only)* | Toggle Studio Apex Lab 3.0 & Proving Ground (0-byte stripped in production builds) |
| `F11` / `Alt+Enter` | Toggle Borderless Fullscreen (Windows Desktop client) |
| **Mobile Touch** | Floating Analog Joystick / Left-Right Buttons / Tilt Gyro (1-tap HUD cycle) + customizable right thumb-arc (`DRIFT` / `NITRO` / `BRAKE` / `GAS`) |

---

## Local Development, Testing & Multi-Platform Packaging

```bash
# 1. Install dependencies & run local dev server
npm install
npm run dev

# 2. Type-check, run all core unit test suites, and verify 3-target production strip gate
npx tsc --noEmit
node scripts/run-tests.mjs economy_perf share_codes profile_p0 cloud_p3 ads_tapadn hud_layout shop_achievements rank_ai_assists
npm run check:strip

# 3. Build web / TapTap / Android targets
npm run build
npm run build:taptap
npm run pack:android

# 4. Preview or deploy live to Cloudflare Workers
npm run preview
npm run deploy:dry
npm run deploy
```

### Android APK / AAB (Capacitor 7)
- **Automated Cloud Build (Recommended)**: Pushing to `main` or a `v*` tag triggers **Actions → Build Android Release** (`.github/workflows/build-android.yml`), outputting versioned `NEON-APEX-v<version>-android.apk` and `.aab`.
- **Local Sync**: `npm run pack:android` / `npm run android:open` (requires JDK 21 + Android SDK 35).

### Windows Desktop Client (`.NET 8 + WebView2`)
- Source lives in `desktop/` (`NeonApexDesktop.csproj`, `Program.cs`, `MainForm.cs`, `app.ico`).
- Build & package self-contained `win-x64` release bundle:
  ```powershell
  npm run build
  dotnet publish desktop\NeonApexDesktop.csproj -c Release -r win-x64 --self-contained true -o releases\NEON-APEX-v2.4.0-win64
  Copy-Item -Recurse -Force dist releases\NEON-APEX-v2.4.0-win64\www
  Compress-Archive -Path releases\NEON-APEX-v2.4.0-win64\* -DestinationPath releases\NEON-APEX-v2.4.0-win64.zip -Force
  ```

---

## Documentation Index

| Document | Purpose |
| :--- | :--- |
| [CHANGELOG.md](./CHANGELOG.md) | Synchronized Web / Android / Windows / TapTap release & staging history |
| [AGENTS.md](./AGENTS.md) | Engineering architecture, strict invariants, CSS/WebView/SDK pitfalls & AI agent guide |
| [docs/HANDOFF.md](./docs/HANDOFF.md) | Project handover, phase-by-phase work summary, release checklist & backlog |
| [docs/TESTING.md](./docs/TESTING.md) | 4-layer QA matrix, automated test suites, strip gate & multi-viewport benchmarks |
| [docs/CUSTOMIZATION_AND_LAB_DESIGN.md](./docs/CUSTOMIZATION_AND_LAB_DESIGN.md) | Customization Garage 2.0, performance/PI math & Studio Lab 3.0 architecture |
| [docs/TRACK_AND_DRIFT_DESIGN.md](./docs/TRACK_AND_DRIFT_DESIGN.md) | Circuit geometry proportions, banking rules, zero-clipping terrain & drift physics spec |

---

## Credits & License

- Game source code & procedural assets: **MIT License**.
- Bundled Offline Fonts (`src/assets/fonts/`): *Chakra Petch* (SIL Open Font License 1.1).
- Bundled Offline Draco-Compressed 3D Vehicle Models (`public/models/`):
  - `supercar.glb`: *Ferrari 458 Italia* by `vicent091036`, licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
  - `phantom-p1.glb`: *2015 McLaren P1 GTR* (Draco-optimized offline mesh).
  - `katana-m4.glb`: *BMW M4 Competition M Package* by `SRT Performance`, licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) (quadrant-split articulated wheels, Draco-optimized offline mesh).
  - `valkyrie-aventador.glb`: *Lamborghini Aventador* (from MIT-licensed Three.js configurator asset, Draco-optimized offline mesh).
  - `eclipse-concept.glb`: *Khronos glTF Car Concept* by Eric Chadwick / Darmstadt Graphics Group (based on CC0 model by Unity Fan), licensed under [CC BY 4.0 International](https://creativecommons.org/licenses/by/4.0/).
  - All vehicles are dynamically enhanced with procedural automotive clearcoat PBR materials, multi-layer liveries, articulated front steering, glowing brake rotors, dynamic exhausts, tailored GT3 carbon aero, and reactive afterburner / electric plasma thrusters.
