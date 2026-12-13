# Changelog

All notable changes to **NEON APEX** are documented in this file.  
Version numbers stay synchronized across Web (`package.json`), Android (`android/app/build.gradle`), and Windows Desktop (`desktop/NeonApexDesktop.csproj`).

---

## [2.1.13] — 2026-12-14 *(Unpublished on TapTap — Ready for Packaging)*

- **Android**: `versionCode = 17`, `versionName = "2.1.13"`
- **Windows**: `2.1.13.0` (`NEON-APEX.exe`)

### Added
- **Steering Assist / Auto-Centering System (`转向辅助 / 自动回正`)**:
  - Added 3 selectable driving physics profiles in **Settings → Controls** (`标准辅助 Standard` / `运动半控 Sport` / `硬核手控 Manual`), persisted via `SettingsManager` and hot-applied live in `RacerPhysics`.
  - **Standard**: Keeps the original casual-friendly instant exit straightening and straight-line auto-centering.
  - **Sport**: Reduces auto-centering and curb cushioning while retaining 72% tail-slide momentum on drift exit so counter-steering smoothly catches the nose.
  - **Manual**: Disables straight-line and post-drift auto-centering completely, retains 92% residual tail-slide inertia on drift release, unlocks deeper slip angles & lateral side-pull, and gives crisp active counter-steer catch (`反打拉车头`).
- **In-Race Mobile Steering Mode Quick-Switch**:
  - Upgraded the top-right mobile HUD pill (`#btn-hud-tilt`) from a tilt-only toggle into a 3-way steering cycle (**摇杆 → 按键 → 重力**) so players can switch between Floating Joystick and Left/Right Buttons in one tap without opening Settings.
- **Version & Documentation Governance**:
  - Tracked the Windows `.NET 8 + WebView2` desktop shell (`desktop/`) cleanly in Git (ignoring `desktop/bin/` and `desktop/obj/`).
  - Synced TapTap App ID (`1105827`) and Android package ID (`top.gcrdev.neonapex`) in `rgc.config.ts`.
  - Added this `CHANGELOG.md` and refreshed `README.md`, `docs/HANDOFF.md`, and `AGENTS.md`.

---

## [2.1.12] — 2026-11-28 ~ 2026-11-29 *(Live on TapTap Android + Windows)*

- **TapTap Live Releases**: `V-20261128` (Android), `V-20261128-1` (Store Copy Refresh), `V-20261129` (Windows PC Launch)
- **Android**: `versionCode = 16`, `versionName = "2.1.12"`
- **Windows**: `2.1.12.0` (`NEON-APEX-v2.1.12-win64.zip`, 73.06 MB self-contained `.NET 8 + WebView2`)

### Added
- **Privacy Compliance Suite**:
  - Added standalone Chinese privacy policy page (`public/privacy.html`, live at `https://neon-apex.gcrdev.top/privacy.html`).
  - Added first-launch privacy consent modal (`src/ui/PrivacyModal.ts`) with clean desktop/Android exit support on decline, plus an in-game Privacy Policy entry in Settings.
- **Native Windows Desktop Client (`desktop/`)**:
  - Built self-contained `.NET 8 WinForms + WebView2` wrapper (`NEON-APEX.exe`) with offline virtual host mapping (`app.neonapex.local` → `www/`), Windows 10/11 dark titlebar, multi-size `app.ico`, `F11` / `Alt+Enter` borderless fullscreen, and persistent `%LOCALAPPDATA%\NeonApex\WebView2Data`.
- **Platform Tooling & Portal Publishing**:
  - Integrated `@rgc/game-kit v0.1.1` multi-platform SDK & build gates (`rgc.config.ts`).
  - Added automated Cloudflare R2 web publishing workflow (`.github/workflows/deploy-r2.yml`) for DreamStar Studio Portal (`https://games.gcrdev.top/`).

---

## [2.1.11] — 2026-11-28

- **Android**: `versionCode = 15`, `versionName = "2.1.11"`

### Changed
- **Original Fictional Circuit & Vehicle Naming**:
  - Replaced all real-world place names, highway references, and real vehicle brand references across all 10 circuits, 3D overhead highway gantries (`TrackBuilder.ts`), vehicle configs (`cars.ts`), bilingual dictionaries (`i18n.ts`), and page metadata to ensure full store compliance.

---

## [2.1.7 – 2.1.10] — 2026-11-27 ~ 2026-11-28

### Fixed & Improved
- **v2.1.10**: Fixed `NitroRibbonTrail` stretched-line artifact and restricted ribbon emission strictly to active boost windows.
- **v2.1.9**: Fixed sky dome far-plane black circle and optimized mobile TBDR particle/overdraw budgets.
- **v2.1.8**: Added staged 3A boot loading curtain, GLB/orientation readiness gate, and instant showroom camera snap.
- **v2.1.7**: Redesigned 3A showroom main menu and improved touch reliability on left car-selection taps.

---

## [2.1.0] — 2026-11-27

- **Android**: `versionCode = 4`, `versionName = "2.1.0"`

### Added
- 5 unique offline Draco-compressed 3D `.glb` hypercars (`APEX-V12`, `PHANTOM-X`, `KATANA-RS`, `VALKYRIE-GT`, `ECLIPSE-EVO`) with articulated axle-centered wheels and custom aero/thrusters.
- `RecordsManager` personal best lap / race time / top speed / medal tracking across all 10 circuits (`localStorage`).
- 3 AI rival difficulty tiers (`Rookie / Pro / Apex`), HTML5 Gamepad API support, live Scene Brightness calibration (`80%–140%`), WebGL context-loss recovery, and background auto-pause / audio suspend.
