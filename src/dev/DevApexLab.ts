import * as THREE from 'three';
import { CAR_SPECS } from '../config/cars';
import { TRACK_CONFIGS } from '../config/tracks';
import { i18n, t } from '../i18n/i18n';
import { currencyManager, formatCreditsCompact } from '../progression/CurrencyManager';
import { evaluateCarPerformance } from '../progression/PerformanceCalculator';
import { liveProfile } from '../progression/ProfileRepository';
import { ALL_CAR_IDS } from '../progression/VehicleVisualLoadout';
import { createVehicleSelectorCard } from '../ui/components/VehicleSelectorCard';
import { KIT_PRESETS, type TuningMulState } from './PracticeTuning';
import type { Build } from '../progression/SavedBuilds';
export { tunedSpec } from './PracticeTuning';
import { CommandPalette, PaletteCommand } from './CommandPalette';
import { ComparisonBar } from './ComparisonBar';
import { HotspotOverlay, HotspotTarget } from './HotspotOverlay';
import { lt } from './LabI18n';
import { LabSession, LabSessionSnapshot } from './LabSession';
import { DevHostContext } from './LabTypes';
import { FreeFlyCamera } from './FreeFlyCamera';
import { LivePracticeHUD } from './LivePracticeHUD';
import { enhanceCollapsibleSections, enhancePrecisionSliders } from './PrecisionControls';
import { PROVING_GROUND_TRACK, PROVING_GROUND_ZONES } from './ProvingGroundTrack';
import { StudioBackdropMode, StudioStage } from './StudioStage';
import { PhysicsDynoTab } from './tabs/PhysicsDynoTab';
import { SceneLightTab } from './tabs/SceneLightTab';
import { SocketMemoryTab } from './tabs/SocketMemoryTab';
import { VehicleLabTab } from './tabs/VehicleLabTab';
import { VfxAudioStudioTab } from './tabs/VfxAudioStudioTab';

/** CI stripping sentinel: MUST NEVER appear anywhere in production dist/ builds */
export const DEV_APEX_LAB_SENTINEL = '__NEON_APEX_DEV_LAB_SENTINEL__';

type LabTabId = 'vehicle' | 'dyno' | 'vfx-audio' | 'socket' | 'scene';

const LAB_STYLE_ID = 'dev-apex-lab-style';
const LAB_CSS = `
:root {
  --l3-bg0: rgba(11, 15, 23, 0.94);
  --l3-bg1: rgba(17, 23, 35, 0.92);
  --l3-bg2: rgba(25, 33, 49, 0.95);
  --l3-border: rgba(148, 163, 184, 0.16);
  --l3-border-hi: rgba(56, 189, 248, 0.48);
  --l3-accent: #38bdf8;
  --l3-accent-bg: rgba(56, 189, 248, 0.16);
  --l3-text: #e2e8f0;
  --l3-muted: #94a3b8;
}

body.devlab-open #menu-overlay,
body.devlab-open #garage-overlay {
  opacity: 0 !important;
  pointer-events: none !important;
}
body:not(.in-race) #hud-overlay {
  opacity: 0 !important;
  visibility: hidden !important;
  pointer-events: none !important;
  transition: none !important;
}
body.devlab-pg-free #hud-overlay .hud-rank-box,
body.devlab-pg-free #hud-overlay .hud-center-telemetry {
  display: none !important;
}
body.devlab-pg-drawer-open #hud-overlay .hud-bottom-left {
  opacity: 0 !important;
  pointer-events: none !important;
}

body.devlab-open .app-shell-bar {
  display: none !important;
}

#dev-apex-lab-pill {
  position: fixed;
  right: max(18px, env(safe-area-inset-right));
  top: calc(var(--shell-h, 52px) + env(safe-area-inset-top) + 10px);
  z-index: 9400;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 10px;
  border-radius: 999px;
  border: 1px solid rgba(56, 189, 248, 0.36);
  background: rgba(10, 15, 28, 0.78);
  backdrop-filter: blur(10px);
  color: #cbd5e1;
  font: 700 11px/1 system-ui, "PingFang SC", "Microsoft YaHei", sans-serif;
  cursor: pointer;
  box-shadow: 0 6px 18px rgba(2, 6, 23, 0.45);
  transition: transform 0.15s ease, border-color 0.15s ease, background 0.15s ease;
}
#dev-apex-lab-pill:hover {
  transform: translateY(-1px);
  border-color: #7dd3fc;
  background: rgba(20, 29, 46, 0.96);
  color: #ffffff;
}
.dlab-fab-badge {
  padding: 2px 6px;
  border-radius: 999px;
  background: rgba(56, 189, 248, 0.18);
  color: #7dd3fc;
  font: 700 9.5px/1 ui-monospace, Consolas, monospace;
}
body.in-race #dev-apex-lab-pill,
#dev-apex-lab-pill[hidden],
body.garage-open #dev-apex-lab-pill,
body.dealership-open #dev-apex-lab-pill,
body.shell-subpage #dev-apex-lab-pill,
#dev-apex-lab-pill:disabled,
body.devlab-open #dev-apex-lab-pill,
body.devlab-driving #dev-apex-lab-pill {
  display: none;
}

#dev-apex-lab-panel {
  padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);
  position: fixed;
  top: 0; right: 0; bottom: 0; left: 0;
  z-index: 9500;
  display: flex;
  flex-direction: column;
  pointer-events: none;
  color: var(--l3-text);
  font-family: system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif;
  font-variant-numeric: tabular-nums;
  user-select: none;
}
#dev-apex-lab-panel.hidden {
  display: none;
}
#dev-apex-lab-panel.zen .dlab-topbar,
#dev-apex-lab-panel.zen .dlab-sidebar,
#dev-apex-lab-panel.zen .dlab-dock-wrap,
#dev-apex-lab-panel.zen .dlab-car-dock,
#dev-apex-lab-panel.zen .dlab-perf-card,
#dev-apex-lab-panel.zen .dlab-rail-toggle {
  opacity: 0;
  pointer-events: none;
  transform: translateY(-8px);
}

.dlab-zen-chip {
  position: fixed;
  top: 16px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 9550;
  pointer-events: auto;
  padding: 7px 14px;
  border-radius: 999px;
  border: 1px solid var(--l3-border-hi);
  background: rgba(11, 15, 23, 0.84);
  backdrop-filter: blur(12px);
  color: #e2e8f0;
  font-size: 11.5px;
  font-weight: 600;
  cursor: pointer;
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.5);
}
.dlab-zen-chip.hidden { display: none; }

/* ── Top Automotive HMI Bar ── */
.dlab-topbar {
  pointer-events: auto;
  height: 46px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 0 12px;
  background: var(--l3-bg0);
  backdrop-filter: blur(16px);
  border-bottom: 1px solid var(--l3-border);
  box-shadow: 0 4px 20px rgba(0, 0, 0, 0.45);
  transition: opacity 0.18s ease, transform 0.18s ease;
}
.dlab-top-left, .dlab-top-center, .dlab-top-right {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  flex-shrink: 0;
}
.dlab-top-center { flex-shrink: 1; }
.dlab-top-right .dlab-btn { flex-shrink: 0; padding: 5px 8px; }
.dlab-brand {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  font-weight: 800;
  letter-spacing: 0.03em;
  color: #f8fafc;
  white-space: nowrap;
}
.dlab-dev-pill {
  padding: 2px 6px;
  border-radius: 999px;
  font: 700 9px/1.2 ui-monospace, Consolas, monospace;
  background: rgba(245, 158, 11, 0.14);
  color: #fbbf24;
  border: 1px solid rgba(251, 191, 36, 0.28);
}

.dlab-mode-seg {
  display: inline-flex;
  padding: 2px;
  border-radius: 8px;
  background: rgba(7, 10, 17, 0.85);
  border: 1px solid var(--l3-border);
  gap: 2px;
}
.dlab-mode-seg button {
  border: none;
  border-radius: 6px;
  padding: 5px 10px;
  background: transparent;
  color: var(--l3-muted);
  font: 700 11px/1 system-ui, "PingFang SC", sans-serif;
  cursor: pointer;
  white-space: nowrap;
  transition: all 0.15s ease;
}
.dlab-mode-seg button:hover { color: #f8fafc; }
.dlab-mode-seg button.active {
  background: var(--l3-accent-bg);
  color: #f0f9ff;
  box-shadow: inset 0 0 0 1px var(--l3-border-hi);
}
.dlab-mode-seg button.pg-cta {
  color: #7dd3fc;
}
.dlab-mode-seg button.pg-cta:hover {
  background: rgba(56, 189, 248, 0.22);
  color: #ffffff;
}

.dlab-cmd-trigger {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 8px;
  border-radius: 7px;
  border: 1px solid var(--l3-border);
  background: rgba(7, 10, 17, 0.72);
  color: var(--l3-muted);
  font-size: 10.5px;
  font-weight: 600;
  cursor: pointer;
  min-width: 112px;
  justify-content: space-between;
  white-space: nowrap;
  transition: border-color 0.14s ease, color 0.14s ease;
}
.dlab-cmd-trigger:hover {
  border-color: var(--l3-border-hi);
  color: #e2e8f0;
}

.dlab-kbd {
  display: inline-flex;
  align-items: center;
  padding: 1px 5px;
  border-radius: 4px;
  background: rgba(30, 41, 59, 0.9);
  border: 1px solid rgba(148, 163, 184, 0.25);
  color: #cbd5e1;
  font: 700 9.5px/1.3 ui-monospace, Consolas, monospace;
}

.dlab-metrics {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 5px 9px;
  border-radius: 7px;
  background: rgba(7, 10, 17, 0.72);
  border: 1px solid var(--l3-border);
  font: 600 10.5px/1 ui-monospace, Consolas, monospace;
  color: var(--l3-muted);
  white-space: nowrap;
}
.dlab-metrics b { color: #e2e8f0; font-weight: 700; }

.dlab-pill-group {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border-radius: 7px;
  background: rgba(7, 10, 17, 0.8);
  border: 1px solid var(--l3-border);
}
.dlab-pill-group .dlab-btn {
  padding: 4px 7px;
  border-radius: 5px;
  border-color: transparent;
  background: transparent;
  font-size: 10.5px;
}
.dlab-pill-group .dlab-btn.active {
  background: var(--l3-accent-bg);
  border-color: var(--l3-border-hi);
  color: #f0f9ff;
}

/* ── Main Workspace & Collapsible Left Inspector ── */
.dlab-workspace {
  flex: 1;
  min-height: 0;
  display: flex;
  position: relative;
  pointer-events: none;
}

.dlab-sidebar {
  pointer-events: auto;
  width: 356px;
  max-width: 92vw;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  background: var(--l3-bg1);
  backdrop-filter: blur(18px);
  border-right: 1px solid var(--l3-border);
  box-shadow: 10px 0 32px rgba(0, 0, 0, 0.48);
  overflow: hidden;
  transition: width 0.2s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.18s ease, transform 0.2s ease;
}
.dlab-sidebar.collapsed {
  width: 0;
  border-right-color: transparent;
  opacity: 0;
  pointer-events: none;
}

.dlab-rail-toggle {
  position: absolute;
  top: 12px;
  left: 364px;
  z-index: 20;
  pointer-events: auto;
  width: 26px;
  height: 28px;
  border-radius: 7px;
  border: 1px solid var(--l3-border);
  background: var(--l3-bg0);
  backdrop-filter: blur(12px);
  color: var(--l3-muted);
  font-size: 12px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: left 0.2s cubic-bezier(0.22, 1, 0.36, 1), color 0.14s ease, border-color 0.14s ease;
}
.dlab-rail-toggle.collapsed { left: 10px; }
.dlab-rail-toggle:hover { color: #f8fafc; border-color: var(--l3-border-hi); }

.dlab-tabs {
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  gap: 3px;
  padding: 6px;
  background: rgba(7, 10, 17, 0.55);
  border-bottom: 1px solid var(--l3-border);
}
.dlab-tab {
  border: 1px solid transparent;
  background: transparent;
  color: var(--l3-muted);
  border-radius: 6px;
  padding: 7px 2px;
  font-size: 10.5px;
  font-weight: 700;
  cursor: pointer;
  text-align: center;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  transition: all 0.14s ease;
}
.dlab-tab:hover { color: #f1f5f9; background: rgba(148, 163, 184, 0.08); }
.dlab-tab.active {
  color: #f0f9ff;
  background: var(--l3-accent-bg);
  border-color: var(--l3-border-hi);
}

.dlab-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.dlab-body::-webkit-scrollbar { width: 5px; }
.dlab-body::-webkit-scrollbar-thumb { background: rgba(148, 163, 184, 0.25); border-radius: 99px; }

/* ── Smart Collapsible Inspector Cards ── */
.dlab-sec {
  background: rgba(11, 16, 26, 0.68);
  border: 1px solid var(--l3-border);
  border-radius: 9px;
  padding: 8px 9px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.dlab-sec-t, .dlab-sec-title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  font-size: 10.5px;
  font-weight: 700;
  color: #cbd5e1;
  letter-spacing: 0.02em;
}
.dlab-sec-toggle {
  cursor: pointer;
  padding: 1px 0;
}
.dlab-sec-toggle:hover { color: #f8fafc; }
.dlab-sec-chev {
  color: var(--l3-muted);
  font-size: 10px;
}
.dlab-sec-content {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.dlab-sec.collapsed .dlab-sec-content {
  display: none;
}

.dlab-compare {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr)) 86px;
  gap: 3px;
  padding: 6px 8px;
  border-top: 1px solid var(--l3-border);
  background: rgba(7, 10, 17, 0.72);
}
.dlab-compare .dlab-btn { padding: 5px 1px; font-size: 10px; }

/* ── Grids & Restrained Automotive HMI Buttons ── */
.dlab-grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 5px; }
.dlab-grid-3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 5px; }
.dlab-grid-4 { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 4px; }
.dlab-save-bar {
  position: sticky;
  top: -8px;
  flex-shrink: 0;
  z-index: 3;
  background: #090f1b;
  padding: 5px 0;
}
.dlab-save-bar .dlab-info { grid-column: 1 / -1; }
.dlab-body .dlab-sec { scroll-margin-top: 56px; }
.dlab-sec .dlab-btn, .dlab-save-bar .dlab-btn { min-width: 0; white-space: normal; overflow-wrap: anywhere; }

.dlab-btn {
  border: 1px solid var(--l3-border);
  background: rgba(23, 31, 46, 0.78);
  color: #cbd5e1;
  border-radius: 6px;
  padding: 6px 8px;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  text-align: center;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  transition: all 0.12s ease;
}
.dlab-btn.full { width: 100%; }
.dlab-btn:hover {
  border-color: rgba(148, 163, 184, 0.42);
  background: rgba(33, 44, 65, 0.92);
  color: #f8fafc;
}
.dlab-btn:disabled { opacity: 0.4; cursor: default; }
.dlab-btn.active {
  background: var(--l3-accent-bg);
  border-color: var(--l3-border-hi);
  color: #f0f9ff;
}
.dlab-btn.primary-cta {
  background: linear-gradient(135deg, #0284c7, #2563eb);
  border-color: #38bdf8;
  color: #ffffff;
  font-weight: 700;
  padding: 8px 10px;
}
.dlab-btn.primary-cta:hover {
  filter: brightness(1.08);
}
.dlab-btn.accent {
  background: rgba(245, 158, 11, 0.16);
  border-color: rgba(251, 191, 36, 0.46);
  color: #fde68a;
}
.dlab-btn.accent:hover {
  background: rgba(245, 158, 11, 0.25);
  color: #ffffff;
}
.dlab-btn.danger {
  background: rgba(190, 18, 60, 0.18);
  border-color: rgba(244, 63, 94, 0.42);
  color: #fda4af;
}
.dlab-btn.danger:hover {
  background: rgba(225, 29, 72, 0.3);
  color: #ffffff;
}

.dlab-car-card {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 6px 8px;
  border-radius: 7px;
  border: 1px solid var(--l3-border);
  background: rgba(20, 27, 40, 0.72);
  color: #cbd5e1;
  cursor: pointer;
  text-align: left;
  transition: all 0.12s ease;
}
.dlab-car-card:hover { border-color: rgba(148, 163, 184, 0.4); color: #f8fafc; }
.dlab-car-card.active {
  border-color: var(--l3-border-hi);
  background: var(--l3-accent-bg);
  color: #ffffff;
}
.dlab-car-dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  flex-shrink: 0;
}
.dlab-car-meta { display: flex; flex-direction: column; min-width: 0; }
.dlab-car-name { font-size: 11px; font-weight: 700; line-height: 1.15; }
.dlab-car-sub { font-size: 9.5px; color: var(--l3-muted); }

/* ── Swatches & Color Picker ── */
.dlab-swatch-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
}
.dlab-swatch-lbl {
  font-size: 10.5px;
  color: var(--l3-muted);
  min-width: 48px;
  font-weight: 600;
}
.dlab-dot {
  width: 19px;
  height: 19px;
  border-radius: 50%;
  border: 1.5px solid rgba(255, 255, 255, 0.22);
  cursor: pointer;
  padding: 0;
  transition: transform 0.12s ease, box-shadow 0.12s ease;
}
.dlab-dot:hover { transform: scale(1.1); }
.dlab-dot.active {
  border-color: #ffffff;
  box-shadow: 0 0 0 2px rgba(56, 189, 248, 0.7);
}
.dlab-dot.off {
  background: linear-gradient(135deg, #1e293b 44%, #f43f5e 45%, #f43f5e 55%, #1e293b 56%);
}
.dlab-dot-sm {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  flex-shrink: 0;
  border: 1px solid rgba(255, 255, 255, 0.35);
}
.dlab-swatch-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border: 1px solid var(--l3-border);
  background: rgba(20, 27, 40, 0.8);
  color: #cbd5e1;
  border-radius: 6px;
  padding: 5px 7px;
  font-size: 10.5px;
  font-weight: 600;
  cursor: pointer;
  text-align: left;
  white-space: normal;
  overflow-wrap: anywhere;
  overflow: hidden;
  text-overflow: ellipsis;
  transition: all 0.12s ease;
}
.dlab-swatch-btn:hover {
  border-color: rgba(148, 163, 184, 0.45);
  background: rgba(31, 41, 60, 0.92);
  color: #ffffff;
}
.dlab-swatch-btn.active {
  background: var(--l3-accent-bg);
  border-color: var(--l3-border-hi);
  color: #f0f9ff;
}
.dlab-swatch-strip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.dlab-strip-lbl {
  font-size: 10.5px;
  font-weight: 600;
  color: var(--l3-muted);
  min-width: 44px;
  flex-shrink: 0;
}
.dlab-strip-dots {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 4px;
}
.dlab-color-chip {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  border: 1.5px solid rgba(255, 255, 255, 0.24);
  cursor: pointer;
  padding: 0;
  transition: transform 0.12s ease, box-shadow 0.12s ease;
}
.dlab-color-chip:hover { transform: scale(1.12); }
.dlab-color-chip.active {
  border-color: #ffffff;
  box-shadow: 0 0 0 2px rgba(56, 189, 248, 0.78);
}
.dlab-color-chip.none {
  background: linear-gradient(135deg, #1e293b 43%, #f43f5e 45%, #f43f5e 55%, #1e293b 57%);
}
.dlab-color-input, .dlab-color-picker {
  width: 22px;
  height: 18px;
  padding: 0;
  border: 1px solid var(--l3-border-hi);
  border-radius: 4px;
  background: transparent;
  cursor: pointer;
}

/* ── Industrial Precision Sliders ── */
.dlab-slider-row, .dlab-slider {
  display: grid;
  grid-template-columns: 74px 1fr 52px;
  align-items: center;
  gap: 7px;
  font-size: 10.5px;
  color: #cbd5e1;
}
.dlab-slider-row b, .dlab-slider b, .dlab-fov-wrap b {
  text-align: right;
  font: 700 10.5px/1 ui-monospace, Consolas, monospace;
  color: #7dd3fc;
}
.dlab-num-editable {
  cursor: text;
  padding: 2px 4px;
  border-radius: 4px;
  transition: background 0.12s ease;
}
.dlab-num-editable:hover {
  background: rgba(56, 189, 248, 0.16);
}
.dlab-inline-num {
  width: 48px;
  padding: 1px 3px;
  border-radius: 4px;
  border: 1px solid var(--l3-accent);
  background: #090d14;
  color: #ffffff;
  font: 700 10.5px/1.2 ui-monospace, Consolas, monospace;
  text-align: right;
}

#dev-apex-lab-panel input[type="range"],
#dev-apex-live-hud input[type="range"] {
  -webkit-appearance: none;
  appearance: none;
  width: 100%;
  height: 5px;
  border-radius: 99px;
  background: linear-gradient(
    to right,
    #38bdf8 0%,
    #38bdf8 var(--val-pct, 50%),
    rgba(148, 163, 184, 0.22) var(--val-pct, 50%),
    rgba(148, 163, 184, 0.22) 100%
  );
  outline: none;
  cursor: ew-resize;
}
#dev-apex-lab-panel input[type="range"]::-webkit-slider-thumb,
#dev-apex-live-hud input[type="range"]::-webkit-slider-thumb {
  -webkit-appearance: none;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: #f8fafc;
  border: 2px solid #38bdf8;
  box-shadow: 0 0 8px rgba(56, 189, 248, 0.55);
}
.dlab-reset-flash {
  box-shadow: 0 0 0 2px #34d399 !important;
}

.dlab-info {
  font-size: 10px;
  color: var(--l3-muted);
  line-height: 1.4;
}
.dlab-sticky-actions {
  position: sticky; top: -8px; z-index: 4; flex: none;
  background: #090f1b; padding: 4px 0;
}
.dlab-sticky-actions .vehicle-performance { margin-bottom: 5px; }
.dlab-sticky-actions button { min-height: 32px; }
.dlab-grid-2 .vehicle-card { min-width: 0; gap: 4px; padding: 4px; }
.dlab-grid-2 .vehicle-card img { width: 52px; height: 30px; }
.dlab-grid-2 .vehicle-card .card-name { font-size: 10px; }
.dlab-grid-2 .vehicle-card .card-badge { padding: 2px; font-size: 9px; }
.dlab-v2-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  margin-bottom: 5px;
}
.dlab-pi-badge {
  font: 800 10px/1 ui-monospace, Consolas, monospace;
  padding: 4px 7px;
  border-radius: 6px;
  background: rgba(56, 189, 248, 0.18);
  border: 1px solid rgba(56, 189, 248, 0.45);
  color: #7dd3fc;
}
.dlab-pi-badge.cls-s1 { background: rgba(168, 85, 247, 0.2); border-color: rgba(192, 132, 252, 0.5); color: #e9d5ff; }
.dlab-pi-badge.cls-s2 { background: rgba(244, 63, 94, 0.2); border-color: rgba(251, 113, 133, 0.5); color: #fecdd3; }
.dlab-pi-badge.cls-x { background: rgba(245, 158, 11, 0.24); border-color: rgba(251, 191, 36, 0.6); color: #fde68a; }
.dlab-cr-mini {
  font: 700 10px/1 ui-monospace, Consolas, monospace;
  color: #fde68a;
  margin-left: auto;
}
.dlab-cr-btn {
  padding: 3px 6px !important;
  font-size: 9px !important;
  border-color: rgba(251, 191, 36, 0.45) !important;
  color: #fde68a !important;
}
.dlab-subtabs {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 3px;
  margin-top: 6px;
  padding-top: 6px;
  border-top: 1px solid rgba(148, 163, 184, 0.16);
}
.dlab-subtab {
  padding: 5px 2px;
  border-radius: 6px;
  border: 1px solid rgba(148, 163, 184, 0.22);
  background: rgba(15, 23, 42, 0.65);
  color: #94a3b8;
  font-size: 9.5px;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.dlab-subtab.active {
  border-color: #38bdf8;
  background: rgba(56, 189, 248, 0.22);
  color: #ffffff;
}
.dlab-card-list {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.dlab-choice-card {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 7px 9px;
  border-radius: 8px;
  border: 1px solid rgba(148, 163, 184, 0.22);
  background: rgba(15, 23, 42, 0.7);
  color: #e2e8f0;
  text-align: left;
  cursor: pointer;
}
.dlab-choice-card.active {
  border-color: #38bdf8;
  background: linear-gradient(135deg, rgba(56, 189, 248, 0.2), rgba(99, 102, 241, 0.14));
}
.dlab-choice-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  font-size: 11px;
}
.dlab-choice-card small {
  font-size: 10px;
  color: #94a3b8;
  line-height: 1.3;
}
.dlab-tags { display: inline-flex; gap: 3px; flex-wrap: wrap; }
.dlab-tag {
  font: 700 9px/1 ui-monospace, Consolas, monospace;
  padding: 2px 5px;
  border-radius: 4px;
}
.dlab-tag.pos { background: rgba(56, 189, 248, 0.22); color: #7dd3fc; }
.dlab-tag.neg { background: rgba(244, 63, 94, 0.22); color: #fda4af; }
.dlab-seg-row {
  display: flex;
  gap: 4px;
  padding: 3px;
  border-radius: 8px;
  background: rgba(6, 10, 20, 0.65);
  border: 1px solid rgba(148, 163, 184, 0.18);
}
.dlab-seg-row.wrap { flex-wrap: wrap; }
.dlab-seg-btn {
  flex: 1 1 0;
  min-width: 68px;
  padding: 6px 4px;
  border-radius: 6px;
  border: 1px solid transparent;
  background: transparent;
  color: #94a3b8;
  font-size: 10.5px;
  font-weight: 700;
  cursor: pointer;
}
.dlab-seg-btn.active {
  background: rgba(56, 189, 248, 0.24);
  border-color: rgba(56, 189, 248, 0.55);
  color: #ffffff;
}
.dlab-stat-row {
  display: grid;
  grid-template-columns: 40px 1fr 56px;
  align-items: center;
  gap: 6px;
  font-size: 10px;
  color: #cbd5e1;
}
.dlab-stat-track {
  height: 5px;
  border-radius: 99px;
  background: rgba(148, 163, 184, 0.18);
  overflow: hidden;
}
.dlab-stat-fill {
  height: 100%;
  border-radius: 99px;
  background: linear-gradient(90deg, #38bdf8, #818cf8);
}
.dlab-stat-row b { text-align: right; font-family: ui-monospace, Consolas, monospace; font-size: 10px; }
.dlab-stat-row b.pos { color: #38bdf8; }
.dlab-stat-row b.neg { color: #fb7185; }
.dlab-chart-canvas {
  width: 100%;
  height: 128px;
  border-radius: 7px;
  border: 1px solid var(--l3-border);
  background: #070b12;
  display: block;
}
#dev-apex-lab-panel.inspecting .dlab-car-dock,
#dev-apex-lab-panel.inspecting .dlab-perf-card { display: none; }
.dlab-chart-canvas.dlab-track-map { height: auto; border: 0; cursor: crosshair; touch-action: none; }
.dlab-track-readout { font: 11px/1.5 Consolas, monospace; color: #bae6fd; }
.dlab-bookmarks { display: flex; flex-wrap: wrap; gap: 4px; }
.dlab-bookmarks .dlab-btn { padding: 3px 7px; border-radius: 12px; font-size: 10px; }
body.devlab-pg-free:not(.devlab-pg-drawer-open) #minimap-canvas {
  pointer-events: auto; cursor: crosshair; touch-action: none;
}
.dlab-fft-canvas {
  width: 100%;
  height: 64px;
  border-radius: 7px;
  border: 1px solid var(--l3-border);
  background: #070b12;
  display: block;
}
.dlab-map-canvas {
  width: 100%;
  height: 146px;
  border-radius: 7px;
  border: 1px solid var(--l3-border);
  background: #070b12;
  cursor: crosshair;
  display: block;
}
.dlab-table {
  display: flex;
  flex-direction: column;
  gap: 3px;
  font: 600 10px/1.3 ui-monospace, Consolas, monospace;
}
.dlab-trow {
  display: grid;
  grid-template-columns: 1.1fr 1fr 0.9fr;
  gap: 4px;
  padding: 4px 6px;
  border-radius: 5px;
  background: rgba(15, 23, 42, 0.65);
}

/* ── Floating Viewport Top Car Switcher, Right Performance Index HUD & Bottom Glass Dock ── */
.dlab-stage {
  flex: 1;
  min-width: 0;
  position: relative;
  pointer-events: none;
}
.dlab-car-dock {
  position: absolute;
  top: 10px;
  left: 42px;
  right: 274px;
  z-index: 12;
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
  transition: opacity 0.18s ease, transform 0.18s ease;
}
.dlab-car-dock-inner {
  pointer-events: auto;
  display: flex;
  align-items: center;
  gap: 4px;
  max-width: 100%;
  overflow-x: auto;
  scrollbar-width: none;
  padding: 4px 5px;
  border-radius: 11px;
  background: var(--l3-bg0);
  backdrop-filter: blur(16px);
  border: 1px solid var(--l3-border);
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.52);
}
.dlab-car-dock-inner::-webkit-scrollbar { display: none; }
.dlab-car-dock-label {
  display: none;
}
.dlab-dock-car.vehicle-card {
  flex: 1 1 0;
  min-width: 104px;
  gap: 5px;
  padding: 4px 6px 4px 4px;
  border-radius: 8px;
  background: rgba(18, 25, 39, 0.85);
  border: 1px solid rgba(148, 163, 184, 0.2);
}
.dlab-dock-car.vehicle-card:hover {
  border-color: rgba(56, 189, 248, 0.5);
  background: rgba(25, 36, 56, 0.94);
}
.dlab-dock-car.vehicle-card.active {
  border-color: #38bdf8;
  background: linear-gradient(135deg, rgba(14, 165, 233, 0.24), rgba(59, 130, 246, 0.16));
  box-shadow: 0 0 0 1px rgba(56, 189, 248, 0.35), 0 4px 14px rgba(14, 165, 233, 0.22);
}
.dlab-dock-car.vehicle-card img {
  width: 36px;
  height: 20px;
  object-fit: cover;
  border-radius: 4px;
  flex-shrink: 0;
}
.dlab-dock-car.vehicle-card .card-copy {
  gap: 2px;
  min-width: 0;
}
.dlab-dock-car.vehicle-card .card-name {
  font-size: 9px;
  font-weight: 800;
  letter-spacing: -0.02em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.dlab-dock-car.vehicle-card .card-badge {
  font-size: 8.5px;
  padding: 1px 4px;
  white-space: nowrap;
}
@media (min-width: 1560px) {
  .dlab-car-dock-label {
    display: inline-flex;
    flex: none;
    font-size: 10px;
    font-weight: 800;
    letter-spacing: 0.04em;
    color: #7dd3fc;
    padding: 0 6px 0 3px;
    white-space: nowrap;
    border-right: 1px solid var(--l3-border);
    margin-right: 2px;
  }
  .dlab-dock-car.vehicle-card {
    flex: none;
    gap: 6px;
    padding: 4px 8px 4px 5px;
  }
  .dlab-dock-car.vehicle-card img { width: 54px; height: 27px; }
  .dlab-dock-car.vehicle-card .card-name { font-size: 10.5px; }
  .dlab-dock-car.vehicle-card .card-badge { font-size: 9px; }
}

/* ── Dedicated Right-Side AAA Performance Index Telemetry Card ── */
.dlab-perf-card {
  position: absolute;
  top: 10px;
  right: 12px;
  width: 256px;
  z-index: 14;
  pointer-events: auto;
  border-radius: 12px;
  background: rgba(10, 15, 25, 0.92);
  backdrop-filter: blur(18px);
  border: 1px solid rgba(56, 189, 248, 0.34);
  box-shadow: 0 14px 36px rgba(0, 0, 0, 0.58);
  overflow: hidden;
  transition: opacity 0.18s ease, transform 0.18s ease;
}
.dlab-perf-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 7px 10px;
  background: linear-gradient(90deg, rgba(14, 165, 233, 0.14), rgba(15, 23, 42, 0.5));
  border-bottom: 1px solid var(--l3-border);
}
.dlab-perf-title {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  font-weight: 800;
  color: #f1f5f9;
  letter-spacing: 0.03em;
}
.dlab-perf-tag {
  padding: 2px 6px;
  border-radius: 999px;
  font-size: 9.5px;
  font-weight: 700;
  background: rgba(148, 163, 184, 0.15);
  color: #cbd5e1;
  border: 1px solid rgba(148, 163, 184, 0.24);
}
.dlab-perf-tag.modified {
  background: rgba(56, 189, 248, 0.18);
  color: #7dd3fc;
  border-color: rgba(56, 189, 248, 0.45);
}
.dlab-perf-toggle {
  border: 1px solid var(--l3-border);
  background: rgba(15, 23, 42, 0.8);
  color: #94a3b8;
  border-radius: 5px;
  width: 22px;
  height: 22px;
  font-size: 10px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
.dlab-perf-toggle:hover { color: #ffffff; border-color: var(--l3-border-hi); }
.dlab-perf-card.folded .dlab-perf-body { display: none; }
.dlab-perf-body {
  padding: 9px 11px 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.dlab-perf-hero {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-bottom: 7px;
  border-bottom: 1px solid rgba(148, 163, 184, 0.14);
}
.dlab-perf-pi-wrap {
  display: flex;
  align-items: center;
  gap: 7px;
}
.dlab-perf-rank {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 30px;
  height: 28px;
  padding: 0 6px;
  border-radius: 6px;
  font: 900 13px/1 ui-monospace, Consolas, monospace;
  color: #04101c;
  background: linear-gradient(135deg, #38bdf8, #22d3ee);
  box-shadow: 0 0 12px rgba(56, 189, 248, 0.4);
}
.dlab-perf-rank[data-rank="S1"] { background: linear-gradient(135deg, #c084fc, #818cf8); box-shadow: 0 0 12px rgba(168, 85, 247, 0.42); }
.dlab-perf-rank[data-rank="S2"] { background: linear-gradient(135deg, #fb7185, #f43f5e); color: #fff; box-shadow: 0 0 12px rgba(244, 63, 94, 0.45); }
.dlab-perf-rank[data-rank="X"] { background: linear-gradient(135deg, #fde047, #f59e0b); box-shadow: 0 0 14px rgba(245, 158, 11, 0.5); }
.dlab-perf-pi-num {
  font: 900 22px/1 ui-monospace, Consolas, monospace;
  color: #f8fafc;
}
.dlab-perf-pi-delta {
  font: 800 11px/1 ui-monospace, Consolas, monospace;
  padding: 2px 5px;
  border-radius: 4px;
  background: rgba(34, 211, 238, 0.18);
  color: #34d399;
}
.dlab-perf-pi-delta.neg { background: rgba(244, 63, 94, 0.2); color: #fda4af; }
.dlab-perf-pi-delta:empty { display: none; }
.dlab-perf-car-meta {
  text-align: right;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.dlab-perf-car-name {
  font-size: 11px;
  font-weight: 800;
  color: #e2e8f0;
}
.dlab-perf-speed {
  font: 700 11px/1 ui-monospace, Consolas, monospace;
  color: #7dd3fc;
}
.dlab-perf-rows {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.dlab-perf-row {
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.dlab-perf-row-top {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  font-size: 11px;
}
.dlab-perf-row-lbl {
  color: #cbd5e1;
  font-weight: 700;
}
.dlab-perf-row-nums {
  display: inline-flex;
  align-items: baseline;
  gap: 5px;
  font-family: ui-monospace, Consolas, monospace;
}
.dlab-perf-row-val {
  font-size: 12px;
  font-weight: 800;
  color: #f8fafc;
}
.dlab-perf-row-delta {
  font-size: 10.5px;
  font-weight: 800;
  color: #34d399;
}
.dlab-perf-row-delta.neg { color: #fb7185; }
.dlab-perf-bar {
  position: relative;
  height: 6px;
  border-radius: 99px;
  background: rgba(30, 41, 59, 0.92);
  border: 1px solid rgba(148, 163, 184, 0.14);
  overflow: hidden;
}
.dlab-perf-bar-base {
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  border-radius: 99px;
  background: linear-gradient(90deg, #0284c7, #38bdf8);
  transition: width 0.22s ease;
}
.dlab-perf-bar-gain {
  position: absolute;
  top: 0;
  bottom: 0;
  border-radius: 0 99px 99px 0;
  background: linear-gradient(90deg, #22d3ee, #34d399);
  box-shadow: 0 0 8px rgba(52, 211, 153, 0.65);
  transition: left 0.22s ease, width 0.22s ease;
}
.dlab-perf-bar-loss {
  position: absolute;
  top: 0;
  bottom: 0;
  border-radius: 0 99px 99px 0;
  background: linear-gradient(90deg, #f43f5e, #fb7185);
  box-shadow: 0 0 8px rgba(244, 63, 94, 0.6);
  transition: left 0.22s ease, width 0.22s ease;
}
.dlab-perf-foot {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 5px;
  padding-top: 6px;
  border-top: 1px solid rgba(148, 163, 184, 0.14);
}
.dlab-perf-kpi {
  background: rgba(15, 23, 42, 0.72);
  border: 1px solid rgba(148, 163, 184, 0.15);
  border-radius: 6px;
  padding: 4px 6px;
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.dlab-perf-kpi span { font-size: 9.5px; color: #94a3b8; }
.dlab-perf-kpi b { font: 800 11px/1.2 ui-monospace, Consolas, monospace; color: #e2e8f0; }

.dlab-dock-wrap {
  position: absolute;
  left: 50%;
  bottom: 14px;
  transform: translateX(-50%);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  pointer-events: none;
  width: max-content;
  max-width: calc(100% - 24px);
  transition: opacity 0.18s ease, transform 0.18s ease;
}
.dlab-stage-bar {
  max-width: 100%;
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  justify-content: center;
  gap: 5px;
  padding: 5px 9px;
  border-radius: 11px;
  background: var(--l3-bg0);
  backdrop-filter: blur(16px);
  border: 1px solid var(--l3-border);
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.55);
}
.dlab-stage-bar .dlab-btn {
  padding: 4px 8px;
  font-size: 10.5px;
}
.dlab-dock-sep {
  width: 1px;
  height: 16px;
  background: var(--l3-border);
  margin: 0 2px;
}
.dlab-fov-wrap {
  white-space: nowrap;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding-left: 4px;
  font-size: 10.5px;
  color: var(--l3-muted);
}
.dlab-fov-wrap input { width: 68px; }

/* ── 3D ForzaVista Hotspots ── */
.dlab-hotspots {
  position: fixed;
  top: 0; right: 0; bottom: 0; left: 0;
  z-index: 9480;
  pointer-events: none;
}
.dlab-hotspots.hidden { display: none; }
.dlab-hotspot-pin {
  position: absolute;
  top: 0;
  left: 0;
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 9px 4px 6px;
  border-radius: 999px;
  border: 1px solid rgba(56, 189, 248, 0.65);
  background: rgba(11, 15, 23, 0.86);
  backdrop-filter: blur(8px);
  color: #f0f9ff;
  font-size: 10.5px;
  font-weight: 700;
  cursor: pointer;
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.45);
  transition: border-color 0.14s ease, background 0.14s ease;
}
.dlab-hotspot-pin:hover {
  border-color: #ffffff;
  background: rgba(2, 132, 199, 0.88);
}
.dlab-hotspot-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #38bdf8;
  box-shadow: 0 0 8px #38bdf8;
}

/* ── Command Palette (Ctrl+K) & Shortcuts Modal ── */
.dlab-modal-backdrop {
  position: fixed;
  top: 0; right: 0; bottom: 0; left: 0;
  z-index: 9800;
  background: rgba(4, 7, 13, 0.65);
  backdrop-filter: blur(6px);
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding-top: 10vh;
}
.dlab-modal-backdrop.hidden { display: none; }
.dlab-cmd-card, .dlab-keys-card {
  width: min(560px, 92vw);
  background: rgba(14, 19, 30, 0.98);
  border: 1px solid var(--l3-border-hi);
  border-radius: 12px;
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.7);
  overflow: hidden;
  color: #e2e8f0;
  font-family: system-ui, "PingFang SC", sans-serif;
}
.dlab-cmd-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 14px;
  border-bottom: 1px solid var(--l3-border);
}
.dlab-cmd-search-ic { color: #38bdf8; font-weight: 800; font-size: 14px; }
.dlab-cmd-input {
  flex: 1;
  background: transparent;
  border: none;
  outline: none;
  color: #f8fafc;
  font-size: 13px;
  font-weight: 500;
}
.dlab-cmd-list {
  max-height: 360px;
  overflow-y: auto;
  padding: 6px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.dlab-cmd-group {
  font-size: 10px;
  font-weight: 700;
  color: #64748b;
  padding: 6px 8px 3px;
  letter-spacing: 0.04em;
}
.dlab-cmd-item {
  width: 100%;
  border: 1px solid transparent;
  background: transparent;
  color: #e2e8f0;
  border-radius: 7px;
  padding: 7px 9px;
  display: flex;
  align-items: center;
  gap: 9px;
  cursor: pointer;
  text-align: left;
}
.dlab-cmd-item.selected, .dlab-cmd-item:hover {
  background: var(--l3-accent-bg);
  border-color: var(--l3-border-hi);
}
.dlab-cmd-icon { width: 18px; text-align: center; font-size: 13px; }
.dlab-cmd-text { flex: 1; display: flex; flex-direction: column; min-width: 0; }
.dlab-cmd-title { font-size: 12px; font-weight: 600; color: #f8fafc; }
.dlab-cmd-sub { font-size: 10px; color: var(--l3-muted); }
.dlab-cmd-empty { padding: 24px; text-align: center; color: var(--l3-muted); font-size: 12px; }

.dlab-keys-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 14px;
  border-bottom: 1px solid var(--l3-border);
  font-weight: 700;
  font-size: 13px;
}
.dlab-keys-grid {
  padding: 12px 14px;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px 16px;
}
.dlab-keys-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 11.5px;
  color: #cbd5e1;
}

/* ── Proving Ground Free-Drive HUD & Live-Tune Drawer ── */
#dev-apex-live-hud.dlab-pg-hud {
  position: fixed;
  top: 0; right: 0; bottom: 0; left: 0;
  z-index: 9520;
  pointer-events: none;
  font-family: system-ui, "PingFang SC", "Microsoft YaHei", sans-serif;
  font-variant-numeric: tabular-nums;
  color: #e2e8f0;
}
#dev-apex-live-hud.hidden { display: none; }

.dlab-pg-topbar {
  width: max-content;
  position: fixed;
  top: calc(10px + env(safe-area-inset-top));
  left: 50%;
  transform: translateX(-50%);
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  justify-content: center;
  gap: 7px;
  max-width: calc(100vw - 24px);
  padding: 5px 10px;
  border-radius: 12px;
  background: rgba(11, 15, 23, 0.9);
  backdrop-filter: blur(14px);
  border: 1px solid var(--l3-border-hi);
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.58);
}
.dlab-pg-badge-wrap {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.dlab-pg-title {
  font-size: 11.5px;
  font-weight: 800;
  color: #f8fafc;
}
.dlab-pg-chip {
  padding: 2px 6px;
  border-radius: 999px;
  background: rgba(16, 185, 129, 0.16);
  border: 1px solid rgba(52, 211, 153, 0.4);
  color: #6ee7b7;
  font: 700 9.5px/1.2 ui-monospace, Consolas, monospace;
}
.dlab-pg-zones {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.dlab-pg-zone {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 8px;
  border-radius: 6px;
  border: 1px solid var(--l3-border);
  background: rgba(20, 27, 40, 0.8);
  color: #cbd5e1;
  font-size: 10.5px;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
}
.dlab-pg-zone:hover { border-color: var(--l3-border-hi); color: #ffffff; }
.dlab-pg-zone.active {
  background: var(--l3-accent-bg);
  border-color: var(--l3-border-hi);
  color: #f0f9ff;
}
.dlab-pg-zone kbd {
  font: 700 9px/1 ui-monospace, Consolas, monospace;
  color: #7dd3fc;
  opacity: 0.8;
}
.dlab-pg-actions {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.dlab-pg-drawer {
  position: fixed;
  top: 66px;
  left: 12px;
  bottom: 16px;
  width: 318px;
  max-width: 88vw;
  pointer-events: auto;
  display: flex;
  flex-direction: column;
  border-radius: 12px;
  background: rgba(11, 15, 23, 0.94);
  backdrop-filter: blur(16px);
  border: 1px solid var(--l3-border-hi);
  box-shadow: 0 14px 40px rgba(0, 0, 0, 0.62);
  overflow: hidden;
}
.dlab-pg-drawer-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 10px;
  border-bottom: 1px solid var(--l3-border);
  font-size: 12px;
  font-weight: 800;
}
.dlab-pg-drawer-body {
  flex: 1;
  overflow-y: auto;
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.dlab-pg-sliders {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: 4px;
}

.dlab-pg-hint {
  position: fixed;
  top: 58px;
  left: 50%;
  transform: translateX(-50%);
  color: #bae6fd;
  font-size: 11px;
  padding: 3px 9px;
  background: rgba(11,15,23,.8);
  border-radius: 6px;
}
.dlab-pg-telemetry {
  position: fixed;
  top: 66px;
  right: 12px;
  width: 214px;
  pointer-events: auto;
  padding: 8px 9px;
  border-radius: 11px;
  background: rgba(11, 15, 23, 0.9);
  backdrop-filter: blur(14px);
  border: 1px solid var(--l3-border);
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.55);
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.dlab-pg-tel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 10.5px;
  font-weight: 700;
  color: #cbd5e1;
}
.dlab-pg-tel-head .dlab-btn { padding: 2px 6px; font-size: 9.5px; }

.dlab-pg-timer-status {
  font-size: 10px;
  font-weight: 700;
  padding: 3px 6px;
  border-radius: 5px;
  background: rgba(30, 41, 59, 0.7);
  color: #94a3b8;
  text-align: center;
  margin-bottom: 4px;
}
.dlab-pg-timer-status.armed { background: rgba(16, 185, 129, 0.16); color: #6ee7b7; }
.dlab-pg-timer-status.running { background: rgba(56, 189, 248, 0.18); color: #7dd3fc; }

.dlab-pg-timer-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 4px;
  font: 600 10px/1.25 ui-monospace, Consolas, monospace;
}
.dlab-pg-timer-grid > div {
  background: rgba(15, 23, 42, 0.75);
  border: 1px solid var(--l3-border);
  border-radius: 5px;
  padding: 4px 6px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.dlab-pg-timer-grid > div.wide { grid-column: 1 / -1; flex-direction: row; justify-content: space-between; align-items: center; }
.dlab-pg-timer-grid span { color: #64748b; font-size: 9.5px; }
.dlab-pg-timer-grid b { color: #f8fafc; font-size: 11px; }

.dlab-pg-inputs {
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.dlab-inp-row {
  display: grid;
  grid-template-columns: 28px 1fr;
  align-items: center;
  gap: 6px;
  font: 700 9.5px/1 ui-monospace, Consolas, monospace;
  color: #94a3b8;
}
.dlab-inp-bar {
  position: relative;
  height: 5px;
  border-radius: 99px;
  background: rgba(30, 41, 59, 0.9);
  overflow: hidden;
}
.dlab-inp-bar i {
  position: absolute;
  top: 0;
  bottom: 0;
  left: 0;
  border-radius: 99px;
  transition: width 0.05s linear;
}
.dlab-live-gg {
  width: 100%;
  height: 116px;
  border-radius: 7px;
  border: 1px solid var(--l3-border);
  background: #090d14;
  display: block;
}
.dlab-live-nums {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 4px;
  font: 700 10px/1.2 ui-monospace, Consolas, monospace;
  color: #cbd5e1;
}
.dlab-live-nums b { color: #38bdf8; }

@media (max-height: 540px), (max-width: 1420px) {
  .dlab-pg-hint { display: none; }
  body.devlab-pg-free #hud-overlay .hud-right-tools {
    position: fixed !important;
    /* Override TouchControls' inline placement only during free practice. */
    top: calc(60px + env(safe-area-inset-top)) !important;
    left: 50% !important;
    right: auto !important;
    transform: translateX(-50%) !important;
    justify-content: center;
  }
  .dlab-pg-badge-wrap { display: none; }
}
@media (max-height: 540px), (pointer: coarse) {
  body.devlab-pg-free .dlab-pg-telemetry { display: none; }
  .dlab-pg-actions .dlab-btn { padding: 4px 6px; font-size: 10px; }
}
@media (max-width: 760px) and (orientation: portrait) {
  body.devlab-pg-free #hud-overlay .hud-right-tools {
    top: calc(125px + env(safe-area-inset-top)) !important;
    width: calc(100% - 24px) !important;
  }
  body.touch-mode.devlab-pg-free .hud-bottom-left,
  body.touch-mode.devlab-pg-free .hud-bottom-right { top: calc(170px + env(safe-area-inset-top)); }
  body.devlab-pg-free .dlab-pg-drawer { top: calc(125px + env(safe-area-inset-top)); }
}
@media (max-width: 1420px) {
  .dlab-metrics .dlab-m-mem { display: none; }
}
@media (max-width: 1120px) {
  .dlab-top-center .dlab-metrics, .dlab-dev-pill { display: none; }
  .dlab-topbar { overflow-x: auto; gap: 6px; padding: 0 6px; }
  .dlab-top-left, .dlab-top-center, .dlab-top-right { min-width: max-content; }
  .dlab-car-dock { left: 40px; right: 236px; top: 8px; }
  .dlab-perf-card.folded .dlab-perf-head { padding: 4px 6px; }
  .dlab-perf-card { width: 222px; top: 8px; right: 8px; }
  .dlab-dock-car.vehicle-card img { width: 42px; height: 22px; }
  .dlab-dock-wrap { bottom: 5px; gap: 3px; width: calc(100% - 16px); }
  .dlab-stage-bar {
    width: 100%;
    flex-wrap: nowrap;
    justify-content: flex-start;
    overflow-x: auto;
    scrollbar-width: thin;
    padding: 3px 5px;
    gap: 4px;
  }
  .dlab-stage-bar > * { flex: none; }
  .dlab-stage-bar .dlab-btn { padding: 4px 6px; }
  .dlab-pg-topbar { max-width: calc(100vw - 32px); }
}
@media (max-width: 900px), (pointer: coarse) {
  .dlab-pg-topbar, .dlab-pg-telemetry, .dlab-pg-drawer { backdrop-filter: none !important; }
  .dlab-pg-actions { flex-wrap: wrap; justify-content: center; }
  .dlab-pg-badge-wrap { display: none; }
}
@media (max-width: 1150px) {
  #dev-apex-lab-pill { left: 50%; right: auto; transform: translateX(-50%); top: calc(var(--shell-h, 44px) + env(safe-area-inset-top) + 6px); min-height: 26px; width: max-content; }
  .dlab-subtab { padding:3px 0; white-space:normal; }
  .dlab-topbar button, .dlab-stage-bar button, .dlab-tab { min-height:32px; }
}
@media (max-width: 760px) and (orientation:portrait) {
  #dev-apex-lab-pill { left: auto; right: 12px; transform: none; top: calc(var(--shell-h, 84px) + env(safe-area-inset-top) + 8px); width: max-content; }
  #dev-apex-lab-pill > span:first-child { display:none; }
}
@media (max-width: 980px) {
  .dlab-brand, .dlab-cmd-trigger .dlab-kbd { display: none; }
  .dlab-cmd-trigger { min-width: 0; }
}
@media (max-width: 900px) {
  .dlab-sidebar { width: 300px; }
  .dlab-rail-toggle { left: 306px; }
  .dlab-pg-zones { flex-wrap: wrap; justify-content: center; }
  .dlab-pg-zone { padding: 4px 5px; }

}
@media (max-width: 760px) {
  .dlab-topbar { flex-wrap: wrap; height: auto; padding: 4px 6px; justify-content: center; gap: 4px; }
  .dlab-top-right { gap: 3px; }
  .dlab-top-right .dlab-btn { padding: 4px 6px; }
  .dlab-workspace { flex-direction: column-reverse; }
  .dlab-sidebar { width: 100%; max-width: 100%; height: 48vh; border-right: none; border-top: 1px solid var(--l3-border); }
  .dlab-sidebar.collapsed { width: 100%; height: 0; }
  .dlab-rail-toggle { display: none; }
  .dlab-car-dock { left: 8px; right: 52px; top: 6px; }
  .dlab-perf-card { top: 6px; right: 8px; width: 206px; max-height: calc(100% - 108px); overflow-y: auto; }
  .dlab-perf-card.folded { width: 38px; }
  .dlab-perf-card.folded .dlab-perf-title, .dlab-perf-card.folded .dlab-perf-tag { display: none; }
  .dlab-perf-body { padding: 6px 8px; gap: 5px; }
  .dlab-perf-foot { display: none; }
  .dlab-dock-wrap { bottom: 6px; }
  .dlab-pg-telemetry { display: none; }
  .dlab-pg-drawer { top: calc(98px + env(safe-area-inset-top)); }
}
`;

let activeCleanup: (() => void) | null = null;

export function mountDevApexLab(host: DevHostContext): () => void {
  if (activeCleanup) {
    activeCleanup();
    activeCleanup = null;
  }

  let styleEl = document.getElementById(LAB_STYLE_ID) as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = LAB_STYLE_ID;
    document.head.appendChild(styleEl);
  }
  styleEl.textContent = LAB_CSS;

  const pill = document.createElement('button');
  pill.id = 'dev-apex-lab-pill';
  pill.type = 'button';
  document.body.appendChild(pill);
  const overlays = Array.from(document.querySelectorAll(
    '#settings-modal, #achievements-modal, #car-shop-modal, #race-mods-popover'
  ));
  const syncPill = () => { pill.hidden = overlays.some(el => !el.classList.contains('hidden')); };
  const overlayObserver = new MutationObserver(syncPill);
  overlays.forEach(el => overlayObserver.observe(el, { attributeFilter: ['class'] }));
  syncPill();

  const root = document.createElement('div');
  root.id = 'dev-apex-lab-panel';
  root.className = 'hidden';
  document.body.appendChild(root);

  const zenChip = document.createElement('button');
  zenChip.type = 'button';
  zenChip.className = 'dlab-zen-chip hidden';
  document.body.appendChild(zenChip);

  const studioStage = new StudioStage(host);
  const redraw = () => { if (isOpen) renderActiveTab(); };
  const vehicleTab = new VehicleLabTab(host, redraw, build => startProvingGround(KIT_PRESETS.stock,true,undefined,undefined,build));
  const socketTab = new SocketMemoryTab(host, redraw, () => vehicleTab.applyDraftToCar(), () => syncDockButtons());
  const vfxAudioTab = new VfxAudioStudioTab(host, redraw, (pose) => {
    vehicleTab.applyExternalPose(pose);
  });
  const flight = new FreeFlyCamera(host, speed => {
    const readout = document.getElementById('dlab-fly-speed');
    if (readout) readout.textContent = Math.round(speed) + ' m/s';
  });
  const inspect = (): void => {
    const switching = studioStage.getMode() !== 'track';
    studioStage.setMode('track');
    if (switching) {
      sceneTab.syncFromCurrentScene();
      root.querySelectorAll<HTMLButtonElement>('[data-bg]').forEach(b =>
        b.classList.toggle('active', b.dataset.bg === 'track'));
    }
    if (host.getShowcaseDistance() === undefined) host.teleportShowcaseT(sceneTab.trackT);
    if (!!host.showroomStage.labRaceRenderParity !== sceneTab.parity) host.setLabRaceRenderParity(sceneTab.parity);
  };
  const toggleFlight = (): void => {
    if (socketTab.busy) return;
    if (flight.active) flight.stop();
    else {
      selectTab('scene');
      flight.start();
    }
    renderShell();
  };
  const sceneTab: SceneLightTab = new SceneLightTab(host, redraw, inspect,
    startT => startProvingGround(undefined, false, startT), flight, toggleFlight);
  const changeBackdrop = (mode: StudioBackdropMode): void => {
    pushUndoSnapshot();
    if (mode === 'track' && activeTab === 'scene') inspect();
    else {
      flight.stop();
      host.setLabRaceRenderParity(false);
      studioStage.setMode(mode);
    }
    sceneTab.syncFromCurrentScene();
    renderShell();
  };
  const session = new LabSession(host, studioStage, vehicleTab, sceneTab);
  let entry: LabSessionSnapshot | null = null;
  let driving: LabSessionSnapshot | null = null;

  // Undo / Redo snapshot history (capped at 15 states)
  const undoStack: LabSessionSnapshot[] = [];
  const redoStack: LabSessionSnapshot[] = [];
  const pushUndoSnapshot = (): void => {
    if (!isOpen || socketTab.busy) return;
    undoStack.push(session.capture());
    if (undoStack.length > 15) undoStack.shift();
    redoStack.length = 0;
    root.querySelector('#dlab-undo')?.removeAttribute('disabled');
    root.querySelector('#dlab-redo')?.setAttribute('disabled', '');
  };
  const performUndo = (): void => {
    if (!isOpen || undoStack.length === 0 || socketTab.busy) return;
    redoStack.push(session.capture());
    const prev = undoStack.pop()!;
    session.restore(prev);
    renderShell();
  };
  const performRedo = (): void => {
    if (!isOpen || redoStack.length === 0 || socketTab.busy) return;
    undoStack.push(session.capture());
    const next = redoStack.pop()!;
    session.restore(next);
    renderShell();
  };

  let isOpen = false;
  let isLiveDriving = false;
  let isZenMode = false;
  let sidebarCollapsed = false;
  let perfCardFolded = window.innerWidth <= 1120 || window.innerHeight <= 540;
  let activeTab: LabTabId = 'vehicle';
  let timeScale = 1.0;
  let singleStepPending = false;
  let lastTick = performance.now();
  let metricsAccum = 0;
  let framesCount = 0;
  const collapsedSections = new Map<string, boolean>();

  let metricsEl: HTMLElement | null = null;
  let bodyEl: HTMLElement | null = null;
  let carDockEl: HTMLElement | null = null;
  let perfBodyEl: HTMLElement | null = null;
  let perfTagEl: HTMLElement | null = null;

  const selectTab = (next: LabTabId): void => {
    if (activeTab === next) {
      if (next === 'scene') inspect();
      return;
    }
    if (activeTab === 'socket') socketTab.clearWireframe();
    if (activeTab === 'vfx-audio') vfxAudioTab.dispose();
    if (activeTab === 'scene') {
      flight.stop();
      host.setLabRaceRenderParity(false);
    }
    activeTab = next;
    if (next === 'scene') inspect();
  };

  // Capture the pre-edit scene, once per slider gesture (including typed and wheel edits).
  let editing: HTMLInputElement | null = null;
  root.addEventListener('input', e => {
    const el = e.target;
    if (!(el instanceof HTMLInputElement) || !['range', 'color'].includes(el.type)) return;
    if (el.id !== 'dlab-fov-slider' && activeTab !== 'vehicle' && activeTab !== 'scene') return;
    if (editing !== el) pushUndoSnapshot();
    editing = el;
  }, true);
  for (const event of ['change', 'pointercancel', 'focusout']) {
    root.addEventListener(event, () => { editing = null; }, true);
  }
  root.addEventListener('pointerdown', e => {
    if (e.target instanceof HTMLCanvasElement && e.target.classList.contains('dlab-track-map')) pushUndoSnapshot();
  }, true);
  root.addEventListener('click', e => {
    if (!(e.target instanceof Element) || !bodyEl?.contains(e.target)) return;
    if (e.target.closest('[data-audio-car]')) {
      pushUndoSnapshot();
      return;
    }
    if (activeTab !== 'vehicle' && activeTab !== 'scene') return;
    if (e.target.closest('button:not([data-save]), .dlab-car-card')) pushUndoSnapshot();
  }, true);

  const comparison = new ComparisonBar(
    host,
    session,
    studioStage,
    () => renderShell(),
    () => {
      socketTab.dispose();
      vfxAudioTab.dispose();
      const prevHotspots = hotspots.active;
      hotspots.setEnabled(false);
      const previous = timeScale;
      timeScale = 0;
      document.body.dataset.devlabTimescale = '0';
      return () => {
        timeScale = previous;
        document.body.dataset.devlabTimescale = String(previous);
        hotspots.setEnabled(prevHotspots);
      };
    }
  );

  const stopLiveTestDrive = (reopenLab: boolean): void => {
    if (!isLiveDriving) return;
    isLiveDriving = false;
    document.body.classList.remove('devlab-driving');
    practiceHud.hide();
    if (host.getState() !== 'MENU') {
      host.returnToShowcase();
    }
    if (reopenLab) {
      setOpen(true);
    } else if (entry) {
      session.restore(entry, true);
      vehicleTab.dispose();
      undoStack.length = redoStack.length = 0;
      entry = null;
    }
    driving = null;
  };

  const practiceHud = new LivePracticeHUD(host, () => stopLiveTestDrive(true));

  const startProvingGround = (multipliers = dynoTab.getMultipliers(), useArena = true, startT?: number,
                              trackIndex = host.getSelectedTrackIndex(), trial?: Build): void => {
    if (host.getState() !== 'MENU' || !isOpen || socketTab.busy) return;
    flight.stop();
    driving = session.capture();
    const loadout = structuredClone(trial?.visual ?? driving.pose.loadout);
    setOpen(false);
    if (trial && trial.carId!==driving.carId) host.selectCar(CAR_SPECS.findIndex(c=>c.id===trial.carId));
    isLiveDriving = true;
    document.body.classList.add('devlab-driving');
    if (useArena) {
      host.launchFreePractice({
        loadout,
        mech:trial?.mech,
        customTrack: PROVING_GROUND_TRACK,
        startT: startT ?? PROVING_GROUND_ZONES[0].t,
        multipliers,
      });
      practiceHud.show({
        freePractice: true,
        provingGround: true,
        label: i18n.isZh ? PROVING_GROUND_TRACK.nameZh : PROVING_GROUND_TRACK.name,
        multipliers, startT, loadout,
      });
    } else {
      const idx = trackIndex;
      const cfg = TRACK_CONFIGS[idx] ?? TRACK_CONFIGS[0];
      // Keep the inspected spline (including reverse routes) when dropping at a precise t.
      host.launchFreePractice({
        loadout,
        trackIndex: startT === undefined ? idx : undefined,
        startT: startT ?? 0.02,
        multipliers,
      });
      practiceHud.show({
        freePractice: true,
        provingGround: false,
        label: i18n.isZh ? cfg.nameZh : cfg.name,
        multipliers, startT, loadout,
      });
    }
  };

  const startLiveTestDrive = (multipliers: TuningMulState, label: string): void => {
    if (host.getState() !== 'MENU' || !isOpen || socketTab.busy) return;
    flight.stop();
    driving = session.capture();
    setOpen(false);
    isLiveDriving = true;
    document.body.classList.add('devlab-driving');
    const loadout = structuredClone(driving.pose.loadout);
    host.launchLiveTestDrive(multipliers, loadout);
    practiceHud.show({
      loadout,
      freePractice: false,
      provingGround: false,
      label,
      multipliers,
    });
  };

  const dynoTab = new PhysicsDynoTab(host, redraw, startLiveTestDrive, (multipliers, useArena) => {
    startProvingGround(multipliers, useArena);
  });

  const onHotspotSelect = (target: HotspotTarget): void => {
    if (sidebarCollapsed) {
      sidebarCollapsed = false;
      syncStageCenterOffset();
    }
    const id = target === 'wing' ? 'aero' : target;
    collapsedSections.set(`${target === 'exhaust' ? 'vfx-audio' : 'vehicle'}:${id}`, false);
    if (target === 'paint') {
      vehicleTab.focusSubTab('paint');
      selectTab('vehicle');
      host.cameraController.setMenuCameraPreset('front34');
    } else if (target === 'wing') {
      vehicleTab.focusSubTab('aero');
      selectTab('vehicle');
      host.cameraController.setMenuCameraPreset('rear34');
    } else if (target === 'wheels') {
      vehicleTab.focusSubTab('wheels');
      selectTab('vehicle');
      host.cameraController.setMenuCameraPreset('side');
    } else if (target === 'exhaust') {
      selectTab('vfx-audio');
      host.cameraController.setMenuCameraPreset('rear34');
      host.getPreview()?.triggerBackfire(0.3);
      host.audio.playOverrunPop();
    }
    renderShell();
    const section = bodyEl?.querySelector<HTMLElement>(`[data-section="${id}"]`);
    section?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    section?.animate([{ outline: '2px solid #22d3ee' }, { outline: '2px solid transparent' }], 1300);
  };

  const hotspots = new HotspotOverlay(host, onHotspotSelect);

  const buildCommands = (): PaletteCommand[] => {
    const cmds: PaletteCommand[] = [
      {
        id: 'mode-pg-arena',
        category: 'mode',
        icon: '🏁',
        title: lt('pgVenueArena'),
        subtitle: lt('pgFreeBadge'),
        keywords: 'proving ground arena free practice test track 试车场 练车场 自由',
        hotkey: 'G',
        run: () => startProvingGround(undefined, true),
      },
      {
        id: 'mode-pg-current',
        category: 'mode',
        icon: '🛣',
        title: lt('pgLaunchCurrentFree'),
        keywords: 'free drive current track solo 自由练车 当前赛道',
        run: () => startProvingGround(undefined, false),
      },
      ...PROVING_GROUND_ZONES.map((z) => ({
        id: `pg-zone-${z.id}`,
        category: 'mode' as const,
        icon: z.icon,
        title: `${lt('pgTitle')} · ${i18n.isZh ? z.nameZh : z.nameEn}`,
        subtitle: i18n.isZh ? z.descZh : z.descEn,
        keywords: `${z.id} ${z.nameZh} ${z.nameEn} proving ground zone 试车场 分区`,
        run: () => startProvingGround(undefined, true, z.t),
      })),
      ...CAR_SPECS.map((car, idx) => ({
        id: `car-${car.id}`,
        category: 'car' as const,
        icon: '🏎',
        title: car.name,
        subtitle: i18n.isZh ? car.archetypeZh : car.archetype,
        keywords: `${car.id} ${car.name} ${car.archetype} car 车辆 换车`,
        run: () => {
          pushUndoSnapshot();
          host.selectCar(idx);
          renderShell();
        },
      })),
      {
        id: 'cam-front34', category: 'cam', icon: '📷', title: lt('camFront'), keywords: 'camera front34 前视角', hotkey: '1',
        run: () => host.cameraController.setMenuCameraPreset('front34'),
      },
      {
        id: 'cam-rear34', category: 'cam', icon: '📷', title: lt('camRear'), keywords: 'camera rear wing 尾翼视角', hotkey: '2',
        run: () => host.cameraController.setMenuCameraPreset('rear34'),
      },
      {
        id: 'cam-side', category: 'cam', icon: '📷', title: lt('camSide'), keywords: 'camera side wheels 侧轮视角', hotkey: '3',
        run: () => host.cameraController.setMenuCameraPreset('side'),
      },
      {
        id: 'cam-low', category: 'cam', icon: '📷', title: lt('camLow'), keywords: 'camera low underglow 低趴视角', hotkey: '4',
        run: () => host.cameraController.setMenuCameraPreset('low'),
      },
      {
        id: 'cam-top', category: 'cam', icon: '📷', title: lt('camTop'), keywords: 'camera top 俯视视角', hotkey: '5',
        run: () => host.cameraController.setMenuCameraPreset('top'),
      },
      {
        id: 'cam-hood', category: 'cam', icon: '📷', title: lt('camHood'), keywords: 'camera hood nose 车头视角', hotkey: '6',
        run: () => host.cameraController.setMenuCameraPreset('hood'),
      },
      {
        id: 'bg-bay', category: 'cam', icon: '🔧', title: lt('stageBay'), keywords: 'backdrop bay garage tuning 工坊 车库',
        run: () => changeBackdrop('bay'),
      },
      {
        id: 'bg-track', category: 'cam', icon: '🌃', title: lt('stageTrack'), keywords: 'backdrop track 实景',
        run: () => changeBackdrop('track'),
      },
      {
        id: 'bg-dark', category: 'cam', icon: '🎬', title: lt('stageDark'), keywords: 'backdrop dark studio 暗棚',
        run: () => changeBackdrop('dark'),
      },
      {
        id: 'bg-light', category: 'cam', icon: '☀️', title: lt('stageLight'), keywords: 'backdrop light white studio 白棚',
        run: () => changeBackdrop('light'),
      },
      {
        id: 'act-zen', category: 'action', icon: '👁', title: lt('zenMode'), keywords: 'zen cinema hide ui 纯净模式 隐藏界面', hotkey: 'H',
        run: () => setZenMode(!isZenMode),
      },
      {
        id: 'act-hotspots', category: 'action', icon: '📍', title: lt('hotspots'), keywords: 'hotspots forzavista 3d 热点',
        run: () => { hotspots.setEnabled(!hotspots.active); renderShell(); },
      },
      {
        id: 'act-shot', category: 'action', icon: '📸', title: lt('topShot'), keywords: 'screenshot png export 截图',
        run: () => {
          const car = CAR_SPECS[host.getSelectedCarIndex()]?.id ?? 'car';
          studioStage.captureCleanSnapshot(`neon-apex-${car}-${Date.now()}.png`);
        },
      },
      {
        id: 'act-nobloom', category: 'action', icon: '📱', title: lt('topNoBloom'), keywords: 'nobloom mobile bloom 无辉光 移动端',
        run: () => { pushUndoSnapshot(); sceneTab.toggleNoBloomSim(); renderShell(); },
      },
      {
        id: 'act-lang', category: 'action', icon: '🌐', title: `${lt('topLang')} (ZH / EN)`, keywords: 'language chinese english 语言 英文 中文',
        run: () => i18n.toggleLang(),
      },
      ...TRACK_CONFIGS.map((tr, idx) => ({
        id: `track-free-${tr.id}`,
        category: 'track' as const,
        icon: '🌍',
        title: `${i18n.isZh ? tr.nameZh : tr.name}`,
        subtitle: lt('pgFreeBadge'),
        keywords: `${tr.id} ${tr.name} ${tr.nameZh} track 赛道 练车`,
        run: () => {
          startProvingGround(undefined, false, undefined, idx);
        },
      })),
    ];
    return cmds;
  };

  const palette = new CommandPalette(buildCommands);

  const setZenMode = (next: boolean): void => {
    isZenMode = next;
    root.classList.toggle('zen', next);
    zenChip.classList.toggle('hidden', !(isOpen && next));
    if (next) zenChip.textContent = `👁 ${lt('zenExitHint')}`;
    syncStageCenterOffset();
  };
  zenChip.addEventListener('click', () => setZenMode(false));

  const syncStageCenterOffset = (): void => {
    const cam = host.cameraController.camera;
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    if (isOpen && !isZenMode && !sidebarCollapsed && w > 760) {
      cam.setViewOffset(w, h, -(w <= 900 ? 300 : 356) / 2, h <= 540 ? 14 : 0, w, h);
    } else if (isOpen && !isZenMode && !sidebarCollapsed && w < 760 && h > w) {
      cam.setViewOffset(w, h, 0, h * 0.205, w, h);
    } else {
      cam.clearViewOffset();
    }
  };

  const syncDockButtons = (): void => {
    root.querySelector('#dlab-top-gizmo')?.classList.toggle('active', socketTab.gizmoEnabled);
    root.querySelector('#dlab-top-bbox')?.classList.toggle('active', socketTab.bboxEnabled);
  };

  const renderFab = (): void => {
    pill.innerHTML = `<span>${lt('fabLabel')}</span><span class="dlab-fab-badge">${lt('fabBadge')}</span>`;
  };

  const renderShell = (): void => {
    root.classList.toggle('inspecting', activeTab === 'scene');
    const autoSpin = host.cameraController.isMenuAutoRotate();
    const wheelSpin = vehicleTab.isWheelSpinning();
    const noBloom = sceneTab.isNoBloomSimActive();
    const bgMode = studioStage.getMode();
    const mem = host.readMemory();
    const calls = host.readCalls();
    const trisK = Math.round(host.readTriangles() / 1000);
    const curFov = Number(host.cameraController.camera.fov.toFixed(2));

    root.innerHTML = `
      <header class="dlab-topbar">
        <div class="dlab-top-left">
          <div class="dlab-brand">
            <span>🧪 ${lt('studioTitle')}</span>
            <span class="dlab-dev-pill">${lt('devOnlyPill')}</span>
          </div>
          <div class="dlab-mode-seg" role="group">
            <button id="dlab-mode-showroom" class="active" type="button">🏟 ${lt('modeShowroom')}</button>
            <button id="dlab-mode-pg" class="pg-cta" type="button">🏁 ${lt('modeProvingGround')}</button>
          </div>
        </div>

        <div class="dlab-top-center">
          <button id="dlab-cmd-open" class="dlab-cmd-trigger" type="button">
            <span>⌘ ${lt('cmdTrigger')}</span>
            <kbd class="dlab-kbd">Ctrl K</kbd>
          </button>
          <div id="dlab-metrics" class="dlab-metrics">
            <span>${lt('fps')} <b>—</b></span>
            <span>${lt('calls')} <b>${calls}</b></span>
            <span>△<b>${trisK}K</b></span>
            <span class="dlab-m-mem">${lt('geo')} <b>${mem.geometries}</b></span>
            <span class="dlab-m-mem">${lt('tex')} <b>${mem.textures}</b></span>
          </div>
        </div>

        <div class="dlab-top-right">
          <button id="dlab-undo" class="dlab-btn" title="${lt('undo')} (Ctrl+Z)" ${undoStack.length === 0 ? 'disabled' : ''} type="button">↶</button>
          <button id="dlab-redo" class="dlab-btn" title="${lt('redo')} (Ctrl+Y)" ${redoStack.length === 0 ? 'disabled' : ''} type="button">↷</button>
          <button id="dlab-zen-btn" class="dlab-btn" title="${lt('zenMode')} (H)" type="button">👁 ${lt('zenMode')}</button>
          <button id="dlab-top-shot" class="dlab-btn" type="button">${lt('topShot')}</button>
          <button id="dlab-keys-btn" class="dlab-btn" title="${lt('shortcutsTitle')} (?)" type="button">?</button>
          <button id="dlab-top-lang" class="dlab-btn" type="button">🌐 ${lt('topLang')}</button>
          <button id="dlab-top-close" class="dlab-btn danger" type="button">${lt('topClose')}</button>
        </div>
      </header>

      <div class="dlab-workspace">
        <aside class="dlab-sidebar ${sidebarCollapsed ? 'collapsed' : ''}">
          <div class="dlab-tabs" role="tablist">
            <button data-tab="vehicle" class="dlab-tab ${activeTab === 'vehicle' ? 'active' : ''}" type="button">${lt('tabVehicle')}</button>
            <button data-tab="dyno" class="dlab-tab ${activeTab === 'dyno' ? 'active' : ''}" type="button">${lt('tabDyno')}</button>
            <button data-tab="vfx-audio" class="dlab-tab ${activeTab === 'vfx-audio' ? 'active' : ''}" type="button">${lt('tabVfxAudio')}</button>
            <button data-tab="socket" class="dlab-tab ${activeTab === 'socket' ? 'active' : ''}" type="button">${lt('tabSocket')}</button>
            <button data-tab="scene" class="dlab-tab ${activeTab === 'scene' ? 'active' : ''}" type="button">${lt('tabScene')}</button>
          </div>
          <div id="dlab-econ-bar" style="display:flex;flex-wrap:wrap;align-items:center;gap:4px;padding:5px 8px;border-bottom:1px solid rgba(148,163,184,0.16);background:rgba(15,23,42,0.55);font-size:10.5px;">
            <span id="dlab-econ-bal" style="color:#fde68a;font-weight:800;margin-right:auto;">💰 ${formatCreditsCompact(currencyManager.getBalance(), i18n.isZh)}</span>
            <button id="dlab-econ-add100k" class="dlab-btn" type="button" style="padding:2px 6px;font-size:10px;">+10万</button>
            <button id="dlab-econ-add400k" class="dlab-btn" type="button" style="padding:2px 6px;font-size:10px;">+40万</button>
            <button id="dlab-econ-buyall" class="dlab-btn" type="button" style="padding:2px 6px;font-size:10px;">🔓 全车</button>
            <button id="dlab-econ-reset" class="dlab-btn danger" type="button" style="padding:2px 6px;font-size:10px;" title="清空本地存档并刷新，体验 8万 CR 全新商城">🔄 新手档</button>
          </div>
          <div id="dlab-body" class="dlab-body"></div>
        </aside>

        <button id="dlab-rail-toggle" class="dlab-rail-toggle ${sidebarCollapsed ? 'collapsed' : ''}" title="${sidebarCollapsed ? lt('expandRail') : lt('collapseRail')} ([ / ])" type="button">${sidebarCollapsed ? '▸' : '◂'}</button>

        <div class="dlab-stage">
          <div class="dlab-car-dock" id="dlab-car-dock">
            <div class="dlab-car-dock-inner" id="dlab-car-dock-inner"></div>
          </div>

          <section class="dlab-perf-card ${perfCardFolded ? 'folded' : ''}" id="dlab-perf-card" aria-label="${lt('perfCardTitle')}">
            <div class="dlab-perf-head">
              <span class="dlab-perf-title">📊 ${lt('perfCardTitle')}</span>
              <div style="display:inline-flex;align-items:center;gap:5px;">
                <span class="dlab-perf-tag" id="dlab-perf-tag">${lt('perfStockTag')}</span>
                <button id="dlab-perf-toggle" class="dlab-perf-toggle" type="button" title="${lt('perfCardTitle')}">${perfCardFolded ? '▸' : '▾'}</button>
              </div>
            </div>
            <div class="dlab-perf-body" id="dlab-perf-body"></div>
          </section>

          <div class="dlab-dock-wrap">
            <div class="dlab-stage-bar">
              <div class="dlab-pill-group" title="${lt('backdrop')}">
                <button data-bg="bay" class="dlab-btn ${bgMode === 'bay' ? 'active' : ''}" type="button">${lt('stageBay')}</button>
                <button data-bg="dark" class="dlab-btn ${bgMode === 'dark' ? 'active' : ''}" type="button">${lt('stageDark')}</button>
                <button data-bg="light" class="dlab-btn ${bgMode === 'light' ? 'active' : ''}" type="button">${lt('stageLight')}</button>
                <button data-bg="track" class="dlab-btn ${bgMode === 'track' ? 'active' : ''}" type="button">${lt('stageTrack')}</button>
              </div>
              <span class="dlab-dock-sep"></span>
              <button id="dlab-dock-hotspots" class="dlab-btn ${hotspots.active ? 'active' : ''}" type="button">📍 ${lt('hotspots')}</button>
              <button id="dlab-top-spin" class="dlab-btn ${autoSpin ? 'active' : ''}" type="button">${autoSpin ? lt('topSpinOn') : lt('topSpinOff')}</button>
              <button id="dlab-top-wheel-spin" class="dlab-btn ${wheelSpin ? 'active' : ''}" type="button">${wheelSpin ? lt('topWheelOn') : lt('topWheelOff')}</button>
              <button id="dlab-top-gizmo" class="dlab-btn ${socketTab.gizmoEnabled ? 'active' : ''}" type="button">${lt('topGizmoOn')}</button>
              <button id="dlab-top-bbox" class="dlab-btn ${socketTab.bboxEnabled ? 'active' : ''}" type="button">${lt('topBboxOn')}</button>
              <button id="dlab-top-nobloom" class="dlab-btn ${noBloom ? 'accent' : ''}" type="button">${lt('topNoBloom')}</button>
              <span class="dlab-dock-sep"></span>
              <div class="dlab-pill-group" title="${lt('timeScale')}">
                <button data-ts="0" class="dlab-btn ${timeScale === 0 ? 'active' : ''}" type="button">⏸</button>
                <button id="dlab-step-frame" class="dlab-btn" type="button">⏭</button>
                <button data-ts="0.25" class="dlab-btn ${timeScale === 0.25 ? 'active' : ''}" type="button">0.25×</button>
                <button data-ts="0.5" class="dlab-btn ${timeScale === 0.5 ? 'active' : ''}" type="button">0.5×</button>
                <button data-ts="1" class="dlab-btn ${timeScale === 1 ? 'active' : ''}" type="button">1×</button>
              </div>
            </div>

            <div class="dlab-stage-bar">
              <button data-cam="front34" class="dlab-btn" type="button">${lt('camFront')}</button>
              <button data-cam="rear34" class="dlab-btn" type="button">${lt('camRear')}</button>
              <button data-cam="side" class="dlab-btn" type="button">${lt('camSide')}</button>
              <button data-cam="low" class="dlab-btn" type="button">${lt('camLow')}</button>
              <button data-cam="top" class="dlab-btn" type="button">${lt('camTop')}</button>
              <button data-cam="hood" class="dlab-btn" type="button">${lt('camHood')}</button>
              <label class="dlab-fov-wrap">
                <span>${lt('lblFov')}</span>
                <input id="dlab-fov-slider" data-default="44" type="range" min="28" max="74" data-step="1" step="0.2" value="${curFov}" />
                <b id="dlab-fov-val">${curFov}°</b>
              </label>
            </div>
          </div>
        </div>
      </div>
    `;

    metricsEl = root.querySelector('#dlab-metrics');
    bodyEl = root.querySelector('#dlab-body');
    carDockEl = root.querySelector('#dlab-car-dock-inner');
    perfBodyEl = root.querySelector('#dlab-perf-body');
    perfTagEl = root.querySelector('#dlab-perf-tag');
    comparison.render(root.querySelector('.dlab-sidebar')!);

    root.querySelector('#dlab-perf-toggle')?.addEventListener('click', () => {
      perfCardFolded = !perfCardFolded;
      root.querySelector('#dlab-perf-card')?.classList.toggle('folded', perfCardFolded);
      const btn = root.querySelector('#dlab-perf-toggle');
      if (btn) btn.textContent = perfCardFolded ? '▸' : '▾';
    });

    const syncEconBal = () => {
      const el = root.querySelector('#dlab-econ-bal');
      if (el) el.textContent = `💰 ${formatCreditsCompact(currencyManager.getBalance(), i18n.isZh)}`;
      renderActiveTab();
    };
    root.querySelector('#dlab-econ-add100k')?.addEventListener('click', () => {
      currencyManager.grantCredits(100_000);
      syncEconBal();
    });
    root.querySelector('#dlab-econ-add400k')?.addEventListener('click', () => {
      currencyManager.grantCredits(400_000);
      syncEconBal();
    });
    root.querySelector('#dlab-econ-buyall')?.addEventListener('click', () => {
      if (!liveProfile) return;
      for (const carId of ALL_CAR_IDS) {
        if (liveProfile.isCarOwned(carId)) continue;
        while (currencyManager.getBalance() < 2_000_000) currencyManager.grantCredits(400_000);
        liveProfile.purchaseCar(carId);
      }
      syncEconBal();
    });
    root.querySelector('#dlab-econ-reset')?.addEventListener('click', () => {
      localStorage.clear();
      window.location.reload();
    });

    root.querySelector('#dlab-mode-pg')?.addEventListener('click', () => startProvingGround(undefined, true));
    root.querySelector('#dlab-cmd-open')?.addEventListener('click', () => palette.open());
    root.querySelector('#dlab-keys-btn')?.addEventListener('click', () => palette.toggleShortcuts());
    root.querySelector('#dlab-zen-btn')?.addEventListener('click', () => setZenMode(true));
    root.querySelector('#dlab-undo')?.addEventListener('click', () => performUndo());
    root.querySelector('#dlab-redo')?.addEventListener('click', () => performRedo());
    root.querySelector('#dlab-rail-toggle')?.addEventListener('click', () => {
      sidebarCollapsed = !sidebarCollapsed;
      syncStageCenterOffset();
      renderShell();
    });

    root.querySelector('#dlab-dock-hotspots')?.addEventListener('click', () => {
      hotspots.setEnabled(!hotspots.active);
      renderShell();
    });

    root.querySelectorAll<HTMLButtonElement>('[data-ts]').forEach((b) => {
      b.addEventListener('click', () => {
        timeScale = Number(b.dataset.ts ?? '1');
        document.body.dataset.devlabTimescale = String(timeScale);
        renderShell();
      });
    });
    root.querySelector('#dlab-step-frame')?.addEventListener('click', () => {
      timeScale = 0;
      document.body.dataset.devlabTimescale = '0';
      singleStepPending = true;
      renderShell();
    });

    root.querySelectorAll<HTMLButtonElement>('[data-bg]').forEach((b) => {
      b.addEventListener('click', () => {
        const next = b.dataset.bg as StudioBackdropMode;
        if (next) changeBackdrop(next);
      });
    });

    root.querySelector('#dlab-top-spin')?.addEventListener('click', () => {
      host.cameraController.setMenuAutoRotate(!host.cameraController.isMenuAutoRotate());
      renderShell();
    });
    root.querySelector('#dlab-top-wheel-spin')?.addEventListener('click', () => {
      vehicleTab.toggleWheelSpin();
      renderShell();
    });
    root.querySelector('#dlab-top-gizmo')?.addEventListener('click', () => {
      socketTab.toggleGizmos();
      renderShell();
    });
    root.querySelector('#dlab-top-bbox')?.addEventListener('click', () => {
      socketTab.toggleBbox();
      renderShell();
    });
    root.querySelector('#dlab-top-nobloom')?.addEventListener('click', () => {
      pushUndoSnapshot();
      sceneTab.toggleNoBloomSim();
      renderShell();
    });
    root.querySelector('#dlab-top-shot')?.addEventListener('click', () => {
      const prevH = hotspots.active;
      hotspots.setEnabled(false);
      const car = CAR_SPECS[host.getSelectedCarIndex()]?.id ?? 'car';
      studioStage.captureCleanSnapshot(`neon-apex-${car}-${Date.now()}.png`);
      hotspots.setEnabled(prevH);
    });
    root.querySelector('#dlab-top-lang')?.addEventListener('click', () => {
      i18n.toggleLang();
    });
    root.querySelector('#dlab-top-close')?.addEventListener('click', () => setOpen(false));

    root.querySelectorAll<HTMLButtonElement>('.dlab-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.tab as LabTabId;
        if (next && (next !== activeTab || next === 'scene')) {
          selectTab(next);
          renderShell();
        }
      });
    });

    root.querySelectorAll<HTMLButtonElement>('[data-cam]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const p = btn.dataset.cam as 'front34' | 'rear34' | 'side' | 'low' | 'top' | 'hood';
        if (p) {
          host.cameraController.setMenuCameraPreset(p);
          const spinBtn = root.querySelector('#dlab-top-spin');
          if (spinBtn) {
            spinBtn.classList.remove('active');
            spinBtn.textContent = lt('topSpinOff');
          }
        }
      });
    });

    const fovSlider = root.querySelector('#dlab-fov-slider') as HTMLInputElement | null;
    const fovVal = root.querySelector('#dlab-fov-val');
    fovSlider?.addEventListener('input', () => {
      const v = Number(fovSlider.value);
      if (fovVal) fovVal.textContent = `${v}°`;
      host.cameraController.studioFov = v;
      host.cameraController.camera.fov = v;
      host.cameraController.camera.updateProjectionMatrix();
    });

    renderActiveTab();
    enhancePrecisionSliders(root);
  };

  const syncStageHud = (): void => {
    if (activeTab === 'scene') return;
    const selIdx = host.getSelectedCarIndex();
    const spec = CAR_SPECS[selIdx] ?? CAR_SPECS[0];
    const draft = vehicleTab.getDraftLoadout();

    if (carDockEl) {
      carDockEl.innerHTML = '';
      const lbl = document.createElement('span');
      lbl.className = 'dlab-car-dock-label';
      lbl.textContent = `🏎 ${lt('carDockTitle')}`;
      carDockEl.appendChild(lbl);

      CAR_SPECS.forEach((c, idx) => {
        const card = createVehicleSelectorCard(
          c,
          'dlab-car-card dlab-dock-car' + (idx === selIdx ? ' active' : '')
        );
        card.dataset.carId = c.id;
        card.addEventListener('click', () => {
          if (idx === host.getSelectedCarIndex()) return;
          pushUndoSnapshot();
          vehicleTab.resetDraftForCarSwitch();
          host.selectCar(idx);
          renderShell();
        });
        carDockEl!.appendChild(card);
      });
    }

    if (perfBodyEl) {
      const baseEval = evaluateCarPerformance(spec, { spoiler: 'stock', bodyKit: 'stock' });
      const curEval = evaluateCarPerformance(spec, draft, vehicleTab.getDraftMech());
      const piDiff = Math.round((curEval.pi - baseEval.pi) * 10) / 10;
      const isModified =
        piDiff !== 0 ||
        draft.spoiler !== 'stock' ||
        draft.bodyKit !== 'stock' ||
        draft.rimStyle !== 'stock' ||
        draft.stance !== 'stock';

      if (perfTagEl) {
        perfTagEl.textContent = isModified ? lt('perfModTag') : lt('perfStockTag');
        perfTagEl.classList.toggle('modified', isModified);
      }

      const axes = [
        { key: 'speed', label: t('garageStatSpeed') },
        { key: 'accel', label: t('garageStatAccel') },
        { key: 'handling', label: t('garageStatHandling') },
        { key: 'drift', label: t('garageStatDrift') },
        { key: 'nitro', label: t('garageStatNitro') },
      ] as const;

      const rowsHtml = axes
        .map(({ key, label }) => {
          const baseVal = baseEval.ratings[key];
          const curVal = curEval.ratings[key];
          const diff = Math.round((curVal - baseVal) * 10) / 10;
          const minPct = Math.max(0, Math.min(100, Math.min(baseVal, curVal)));
          const gainPct = diff > 0 ? Math.max(0, Math.min(100 - minPct, curVal - baseVal)) : 0;
          const lossPct = diff < 0 ? Math.max(0, Math.min(100 - minPct, baseVal - curVal)) : 0;
          const diffText = diff === 0 ? '' : `${diff > 0 ? '+' : ''}${diff}`;
          return `
            <div class="dlab-perf-row" data-stat="${key}">
              <div class="dlab-perf-row-top">
                <span class="dlab-perf-row-lbl">${label}</span>
                <span class="dlab-perf-row-nums">
                  <b class="dlab-perf-row-val">${curVal}</b>
                  ${diffText ? `<small class="dlab-perf-row-delta ${diff < 0 ? 'neg' : ''}">${diffText}</small>` : ''}
                </span>
              </div>
              <div class="dlab-perf-bar">
                <div class="dlab-perf-bar-base" style="width:${minPct}%"></div>
                ${gainPct > 0 ? `<div class="dlab-perf-bar-gain" style="left:${minPct}%;width:${gainPct}%"></div>` : ''}
                ${lossPct > 0 ? `<div class="dlab-perf-bar-loss" style="left:${minPct}%;width:${lossPct}%"></div>` : ''}
              </div>
            </div>
          `;
        })
        .join('');

      const estSpeed = Math.round(curEval.effectiveSpec.maxSpeed * 3.6);
      const baseSpeed = Math.round(baseEval.effectiveSpec.maxSpeed * 3.6);
      const speedDelta = estSpeed - baseSpeed;
      const handlingGainPct = Math.round(
        ((curEval.effectiveSpec.handling / Math.max(0.01, baseEval.effectiveSpec.handling)) - 1) * 100
      );

      perfBodyEl.innerHTML = `
        <div class="dlab-perf-hero">
          <div class="dlab-perf-pi-wrap">
            <strong class="dlab-perf-rank" data-rank="${curEval.carClass}">${curEval.carClass}</strong>
            <b class="dlab-perf-pi-num">${curEval.pi}</b>
            <small class="dlab-perf-pi-delta ${piDiff < 0 ? 'neg' : ''}">${piDiff === 0 ? '' : (piDiff > 0 ? '+' : '') + piDiff}</small>
          </div>
          <div class="dlab-perf-car-meta">
            <span class="dlab-perf-car-name">${spec.name}</span>
            <span class="dlab-perf-speed">${estSpeed} ${t('garageSpeedUnit')}</span>
          </div>
        </div>
        <div class="dlab-perf-rows">${rowsHtml}</div>
        <div class="dlab-perf-foot">
          <div class="dlab-perf-kpi">
            <span>${lt('perfEstSpeed')}</span>
            <b>${estSpeed} km/h${speedDelta !== 0 ? ` (${speedDelta > 0 ? '+' : ''}${speedDelta})` : ''}</b>
          </div>
          <div class="dlab-perf-kpi">
            <span>${lt('perfDownforce')}</span>
            <b>${handlingGainPct >= 0 ? '+' : ''}${handlingGainPct}%</b>
          </div>
        </div>
      `;
    }
  };

  const renderActiveTab = (): void => {
    if (!bodyEl) return;
    if (activeTab === 'vehicle') vehicleTab.render(bodyEl);
    else if (activeTab === 'dyno') dynoTab.render(bodyEl);
    else if (activeTab === 'vfx-audio') vfxAudioTab.render(bodyEl);
    else if (activeTab === 'socket') socketTab.render(bodyEl);
    else sceneTab.render(bodyEl);

    const autoSpinBtn = root.querySelector('#dlab-top-spin');
    if (autoSpinBtn) {
      const spinning = host.cameraController.isMenuAutoRotate();
      autoSpinBtn.classList.toggle('active', spinning);
      autoSpinBtn.textContent = spinning ? lt('topSpinOn') : lt('topSpinOff');
    }
    const wheelBtn = root.querySelector('#dlab-top-wheel-spin');
    if (wheelBtn) {
      const ws = vehicleTab.isWheelSpinning();
      wheelBtn.classList.toggle('active', ws);
      wheelBtn.textContent = ws ? lt('topWheelOn') : lt('topWheelOff');
    }

    root.querySelector('#dlab-top-nobloom')?.classList.toggle('accent', sceneTab.isNoBloomSimActive());
    syncStageHud();

    // Upgrade inspector cards & sliders automatically after every tab render
    const defaultOpen = activeTab === 'vehicle' ? 4 : activeTab === 'dyno' || activeTab === 'scene' ? 3 : 2;
    enhanceCollapsibleSections(bodyEl, activeTab, collapsedSections, defaultOpen);
    enhancePrecisionSliders(bodyEl);
  };

  const loop = (rawDt: number, now: number): void => {
    const state = host.getState();
    if (pill.disabled !== (state !== 'MENU')) pill.disabled = state !== 'MENU';
    if (isLiveDriving) {
      if (state === 'MENU') stopLiveTestDrive(false);
      else if (state === 'RACING') practiceHud.tick(rawDt);
      return;
    }
    if (!isOpen || state !== 'MENU') return;
    metricsAccum += (now - lastTick) / 1000;
    lastTick = now;

    const simDt = singleStepPending ? 1 / 60 : rawDt * timeScale;
    if (singleStepPending) {
      singleStepPending = false;
      host.particles.update(simDt);
      host.setTime(host.getTime() + simDt);
    }

    if (!socketTab.busy) {
      if (activeTab === 'vfx-audio') vfxAudioTab.tick(simDt);
      vehicleTab.tick(simDt, vfxAudioTab.getForcedBoostIntensity());
    }
    // Camera presets and auto-rotate explicitly release studioLocked.
    if (flight.active && !host.cameraController.studioLocked) {
      flight.stop();
      redraw();
    }
    flight.tick(rawDt);
    socketTab.tick(rawDt);
    hotspots.tick(isOpen && !isZenMode && !palette.openState);

    framesCount += 1;
    if (metricsAccum >= 0.4 && metricsEl) {
      const fps = Math.round(framesCount / metricsAccum);
      const mem = host.readMemory();
      const calls = host.readCalls();
      const trisK = Math.round(host.readTriangles() / 1000);
      metricsEl.innerHTML = `<span>${lt('fps')} <b>${fps}</b></span><span>${lt('calls')} <b>${calls}</b></span><span>△<b>${trisK}K</b></span><span class="dlab-m-mem">${lt('geo')} <b>${mem.geometries}</b></span><span class="dlab-m-mem">${lt('tex')} <b>${mem.textures}</b></span>`;
      metricsAccum = 0;
      framesCount = 0;
    }
  };

  const setOpen = (open: boolean): void => {
    if (isOpen === open || (open && (host.getState() !== 'MENU' || isLiveDriving || !host.getPreview()))) return;
    if (open) {
      host.closeGarage();
      if (!entry) {
        sceneTab.defaults = sceneTab.captureDefaults();
        entry = session.capture();
      }
    }
    document.getElementById('menu-overlay')?.toggleAttribute('inert', open);
    isOpen = open;
    root.classList.toggle('hidden', !open);
    document.body.classList.toggle('devlab-open', open);

    if (open) {
      host.audio.unlock();
      isZenMode = false;
      root.classList.remove('zen');
      zenChip.classList.add('hidden');
      timeScale = 1.0;
      document.body.dataset.devlabTimescale = '1';
      host.cameraController.setGarageFocus(true);
      host.cameraController.setMenuAutoRotate(false);
      if (driving) session.restore(driving);
      else if (activeTab === 'scene') inspect();
      else studioStage.setMode('bay');
      syncStageCenterOffset();
      sceneTab.syncFromCurrentScene();
      renderShell();
      lastTick = performance.now();
      metricsAccum = 0;
      framesCount = 0;
    } else {
      palette.close();
      palette.closeShortcuts();
      hotspots.setEnabled(false);
      zenChip.classList.add('hidden');
      singleStepPending = false;
      delete document.body.dataset.devlabTimescale;
      vfxAudioTab.dispose();
      socketTab.dispose();
      flight.stop();
      host.setLabRaceRenderParity(false);
      host.restoreShowcaseDistance();
      studioStage.dispose();
      sceneTab.dispose();
      if (driving) {
        host.restoreGraphics();
        host.cameraController.camera.clearViewOffset();
        host.cameraController.studioFov = undefined;
        host.cameraController.studioLocked = false;
      } else if (entry) {
        session.restore(entry, true);
        entry = null;
        undoStack.length = 0;
        redoStack.length = 0;
      }
      vehicleTab.dispose();
    }
  };

  host.onFrame(loop);
  pill.disabled = host.getState() !== 'MENU';
  pill.addEventListener('click', () => setOpen(true));
  renderFab();

  const onLabResize = (): void => {
    if (isOpen) syncStageCenterOffset();
  };
  window.addEventListener('resize', onLabResize);

  const unsubLang = i18n.subscribe(() => {
    renderFab();
    hotspots.refreshLabels();
    if (isOpen) {
      if (isZenMode) zenChip.textContent = `👁 ${lt('zenExitHint')}`;
      renderShell();
    }
    if (isLiveDriving) practiceHud.refreshLanguage();
  });

  const onKeyDown = (e: KeyboardEvent): void => {
    if (document.querySelector('dialog.share-panel[open]')) return;
    const typing = e.target instanceof HTMLTextAreaElement ||
      (e.target instanceof HTMLInputElement && e.target.type !== 'range' && e.target.type !== 'color');
    if (e.code.startsWith('Arrow')) {
      if (palette.openState || typing) return;
      if (isOpen && e.target instanceof HTMLInputElement) e.stopPropagation();
      return;
    }

    if (isLiveDriving && !typing && practiceHud.freePractice) {
      if (e.code === 'Tab') {
        e.preventDefault();
        e.stopPropagation();
        practiceHud.toggleDrawer();
        return;
      }
      if (e.code === 'KeyR' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        e.stopPropagation();
        practiceHud.resetCurrentZone();
        return;
      }
      if (e.code === 'F9') {
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) stopLiveTestDrive(true);
        return;
      }
      if ((e.code === 'BracketLeft' || e.code === 'BracketRight') && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        e.stopPropagation();
        practiceHud.nudge((e.code === 'BracketLeft' ? -1 : 1) * (e.shiftKey ? 0.01 : 0.05));
        return;
      }
      const digit = /^Digit([1-5])$/.exec(e.code);
      if (digit && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        e.stopPropagation();
        practiceHud.teleportZoneByIndex(Number(digit[1]) - 1);
        return;
      }
      return;
    }

    if (e.code === 'F9') {
      e.preventDefault();
      if (!e.repeat && host.getState() === 'MENU' && !isLiveDriving) setOpen(!isOpen);
      return;
    }

    if (!isOpen) return;

    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyK') {
      e.preventDefault();
      e.stopPropagation();
      palette.toggle();
      return;
    }

    if (palette.openState) {
      if (e.code === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        palette.close();
        palette.closeShortcuts();
      }
      return;
    }

    if (typing) return;
    if (e.code === 'F8') {
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) toggleFlight();
      return;
    }

    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ' && !e.shiftKey) {
      e.preventDefault();
      performUndo();
    } else if ((e.ctrlKey || e.metaKey) && (e.code === 'KeyY' || (e.code === 'KeyZ' && e.shiftKey))) {
      e.preventDefault();
      performRedo();
    } else if (e.code === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (isZenMode) setZenMode(false);
      else setOpen(false);
    } else if (e.code === 'KeyH') {
      e.preventDefault();
      setZenMode(!isZenMode);
    } else if (e.code === 'KeyG' && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      startProvingGround(undefined, true);
    } else if (e.code === 'BracketLeft' || e.code === 'BracketRight') {
      e.preventDefault();
      sidebarCollapsed = !sidebarCollapsed;
      syncStageCenterOffset();
      renderShell();
    } else if (e.key === '?') {
      e.preventDefault();
      palette.toggleShortcuts();
    } else if (e.code === 'Space') {
      e.preventDefault();
      e.stopPropagation();
      timeScale = timeScale === 0 ? 1.0 : 0;
      document.body.dataset.devlabTimescale = String(timeScale);
      renderShell();
    } else if (/^Digit[1-6]$/.test(e.code) && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const presets: ('front34' | 'rear34' | 'side' | 'low' | 'top' | 'hood')[] = [
        'front34', 'rear34', 'side', 'low', 'top', 'hood',
      ];
      const idx = Number(e.code.slice(5)) - 1;
      if (presets[idx]) {
        e.preventDefault();
        host.cameraController.setMenuCameraPreset(presets[idx]);
      }
    }
  };
  window.addEventListener('keydown', onKeyDown, true);

  const cleanup = (): void => {
    host.onFrame();
    stopLiveTestDrive(false);
    setOpen(false);
    palette.dispose();
    hotspots.dispose();
    practiceHud.dispose();
    unsubLang();
    window.removeEventListener('resize', onLabResize);
    window.removeEventListener('keydown', onKeyDown, true);
    overlayObserver.disconnect();
    pill.remove();
    root.remove();
    zenChip.remove();
    styleEl?.remove();
    activeCleanup = null;
  };
  activeCleanup = cleanup;

  if (import.meta.hot) {
    import.meta.hot.dispose(cleanup);
  }
  return cleanup;
}
