# NEON APEX — 3D Arcade Racing (Web + Android + Windows)

A single-codebase, triple-platform 3D arcade racing game fusing high-speed twilight highways, decoupled slip-angle drifting, and procedural synthwave audio — built with **Vite + TypeScript + Three.js (WebGL2) + Web Audio API**, deployed to **Cloudflare Workers / R2 Portal**, packaged for **Android (Capacitor 7)**, and shipped natively on **Windows (`.NET 8 + WebView2`)**.

- **Web Live**: `https://neon-apex.gcrdev.top` (Privacy Policy: `https://neon-apex.gcrdev.top/privacy.html`)
- **TapTap Store (Android + Windows)**: `https://www.taptap.cn/app/1105827`
- **Current Version**: `v2.1.13` (Android `versionCode 17` · Windows `2.1.13.0`)

---

## Key Features

- **10 Distinct Original Handcrafted Circuits (3.4 km to 60.7 km Endurance)**:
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

- **5 Playable GT & S-Class Hypercars (5 Distinct Offline Draco-Compressed 3D GLB Models)**:
  - **APEX-V12** (*Balanced* / 均衡型) — All-round GT3 downforce and predictable drift control.
  - **PHANTOM-X** (*Top Speed* / 极速型) — Low-drag endurance speed weapon with quad super-nitro thrust.
  - **KATANA-RS** (*Drift Master* / 漂移型) — Lightweight mountain drift coupe with swan-neck GT3 wing and rapid boost charging.
  - **VALKYRIE-GT** (*S-Class Hyper* / S级全能) — Flagship pearl-white S-Class wedge hypercar with biplane DRS wing and rock-solid high-bank grip.
  - **ECLIPSE-EVO** (*EV Prototype* / S级电驱) — Quad-motor stealth-carbon electric hypercar with cyan plasma thrusters, peak corner-exit torque, and lightning drift charging.
- **3-Tier Steering Assist & Counter-Steer Physics (`标准辅助 / 运动半控 / 硬核手控`)**:
  - **Standard**: Casual-friendly auto-centering and crisp exit straightening.
  - **Sport**: Reduced centering assist with post-drift tail-slide momentum for smooth counter-steering.
  - **Manual**: Zero automatic centering, 92% exit tail-slide inertia, expanded slip-angle / lateral side-pull authority, and active counter-steer nose catch.
- **Full Bilingual i18n (`简体中文` / `English`) & Privacy Compliance**:
  - Zero-reload language toggle across menus, all 10 tracks, HUD telemetry, pause, and results.
  - Built-in first-launch privacy consent modal (`src/ui/PrivacyModal.ts`) + standalone `public/privacy.html` page.
- **Commercial-Grade 4-Tab Settings Hub & Mobile Quick-Controls**:
  - **Graphics**: 4 presets (*Low / Medium / High / Ultra*), live Resolution Scale (`75%–150%`), FPS Cap (`30/60/90/120/Max`), Anti-Aliasing (`Off/SMAA/2×MSAA/4×MSAA+SMAA`), Bloom, Particles, Draw Distance, **Scene Brightness (`80%–140%`)**, and Live FPS badge.
  - **Controls**: 3 mobile steering modes (*Floating Joystick / Left-Right Buttons / Tilt Gyro*) with **1-tap HUD quick-cycle**, 3 Steering Assist tiers (*Standard / Sport / Manual*), 3 AI Difficulty tiers (*Rookie / Pro / Apex*), HTML5 Gamepad API support, Auto-Throttle, Steering Sensitivity, Button Scale/Opacity, Haptics, and Camera View (*Chase / Hood*).
  - **Progression**: Per-circuit `localStorage` Best Lap, Best Race Time, Top Speed, and Gold/Silver/Bronze trophies (`🏆 X/10`).
  - **Audio**: 100% procedural Web Audio API engine (6-gear RPM synth, tire screech, nitro jet, SFX, synthwave BGM) with independent sliders and background auto-suspend.

---

## Controls

| Input | Action |
| :--- | :--- |
| `W / S` or `↑ / ↓` | Throttle / Brake & Tap-Brake Drift (hold in green zone during `3-2-1` for **Perfect Start**) |
| `A / D` or `← / →` | Steer (tighten apex, side-pull, or counter-steer out of drifts) |
| `Space` (Hold) | Handbrake Drift (release after charging for Tier 1–3 Drift Boost) |
| `Shift` / `E` / `N` | Nitro / Super Nitro (≥82% triggers Overdrive boost) |
| `C` / `R` / `M` / `Esc` | Camera (`CHASE`/`HOOD`) / Track Reset / Mute / Pause |
| `F11` / `Alt+Enter` | Toggle Borderless Fullscreen (Windows Desktop client) |
| **Mobile Touch** | Floating Analog Joystick / Left-Right Buttons / Tilt Gyro (1-tap HUD cycle) + right thumb-arc (`DRIFT` / `NITRO` / `BRAKE` / `GAS`) |

---

## Local Development & Multi-Platform Packaging

```bash
# 1. Install dependencies & run local dev server
npm install
npm run dev

# 2. Type-check & build production web bundle -> ./dist
npm run build

# 3. Preview production bundle locally
npm run preview

# 4. Deploy live to Cloudflare Workers (or push main for automatic R2 Portal publish)
npm run deploy:dry
npm run deploy
```

### Android APK / AAB (Capacitor 7)
- **Automated Cloud Build (Recommended)**: Pushing to `main` or pushing a `v*` tag triggers **Actions → Build Android Release** (`.github/workflows/build-android.yml`), outputting versioned `NEON-APEX-v<version>-android.apk` and `.aab`.
- **Local Sync**: `npm run pack:android` / `npm run android:open` (requires JDK 21 + Android SDK 35).

### Windows Desktop Client (`.NET 8 + WebView2`)
- Source lives in `desktop/` (`NeonApexDesktop.csproj`, `Program.cs`, `MainForm.cs`, `app.ico`).
- Build & package self-contained `win-x64` release bundle:
  ```powershell
  npm run build
  dotnet publish desktop\NeonApexDesktop.csproj -c Release -r win-x64 --self-contained true -o releases\NEON-APEX-v2.1.13-win64
  Copy-Item -Recurse -Force dist releases\NEON-APEX-v2.1.13-win64\www
  Compress-Archive -Path releases\NEON-APEX-v2.1.13-win64\* -DestinationPath releases\NEON-APEX-v2.1.13-win64.zip -Force
  ```

---

## Documentation Index

| Document | Purpose |
| :--- | :--- |
| [CHANGELOG.md](./CHANGELOG.md) | Synchronized Web / Android / Windows / TapTap release history |
| [AGENTS.md](./AGENTS.md) | Engineering architecture, strict invariants, CSS/WebView pitfalls & AI agent instructions |
| [docs/HANDOFF.md](./docs/HANDOFF.md) | Project handover, TapTap store ops snapshot, dev environment inventory & backlog |
| [docs/TESTING.md](./docs/TESTING.md) | Web multi-viewport QA matrix, Android 16 emulator verification playbook & FPS benchmarks |
| [docs/TRACK_AND_DRIFT_DESIGN.md](./docs/TRACK_AND_DRIFT_DESIGN.md) | Circuit geometry proportions, banking rules, zero-clipping terrain & drift physics spec |

---

## Credits & License

- Game source code & procedural assets: **MIT License**.
- Bundled Offline Draco-Compressed 3D Vehicle Models (`public/models/`):
  - `supercar.glb`: *Ferrari 458 Italia* by `vicent091036`, licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
  - `phantom-p1.glb`: *2015 McLaren P1 GTR* (Draco-optimized offline mesh).
  - `katana-m4.glb`: *BMW M4 Competition M Package* by `SRT Performance`, licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) (quadrant-split articulated wheels, Draco-optimized offline mesh).
  - `valkyrie-aventador.glb`: *Lamborghini Aventador* (from MIT-licensed Three.js configurator asset, Draco-optimized offline mesh).
  - `eclipse-concept.glb`: *Khronos glTF Car Concept* by Eric Chadwick / Darmstadt Graphics Group (based on CC0 model by Unity Fan), licensed under [CC BY 4.0 International](https://creativecommons.org/licenses/by/4.0/).
  - All vehicles are dynamically enhanced with procedural automotive clearcoat PBR materials, articulated front steering, glowing brake rotors, tailored GT3 carbon aero, and reactive afterburner / electric plasma thrusters.
