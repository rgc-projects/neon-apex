import * as THREE from 'three';
import { CAR_SPECS } from '../config/cars';
import { i18n } from '../i18n/i18n';
import { CarSpec } from '../types';
import { lt } from './LabI18n';
import { DevHostContext } from './LabTypes';
import { LabSession, LabSessionSnapshot } from './LabSession';
import { ComparisonBar } from './ComparisonBar';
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
body.devlab-open #menu-overlay,
body.devlab-open #garage-overlay {
  opacity: 0 !important;
  pointer-events: none !important;
}

#dev-apex-lab-pill {
  position: fixed;
  left: 42%;
  transform: translateX(-50%);
  top: calc(12px + env(safe-area-inset-top));
  z-index: 9400;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 7px 13px;
  border-radius: 999px;
  border: 1px solid rgba(56, 189, 248, 0.58);
  background: linear-gradient(135deg, rgba(11, 18, 36, 0.94), rgba(24, 35, 58, 0.94));
  color: #e0f2fe;
  font: 700 12px/1 system-ui, "PingFang SC", "Microsoft YaHei", sans-serif;
  cursor: pointer;
  box-shadow: 0 8px 22px rgba(2, 6, 23, 0.6), 0 0 14px rgba(56, 189, 248, 0.25);
  transition: transform 0.14s ease, border-color 0.14s ease;
}
#dev-apex-lab-pill:hover {
  transform: translate(-50%, -1px);
  border-color: #7dd3fc;
  color: #ffffff;
}
.dlab-fab-badge {
  padding: 2px 6px;
  border-radius: 4px;
  background: rgba(245, 158, 11, 0.24);
  color: #fde047;
  font: 800 10px/1 ui-monospace, Consolas, monospace;
}
body.in-race #dev-apex-lab-pill,
body.garage-open #dev-apex-lab-pill,
#dev-apex-lab-pill:disabled,
body.devlab-open #dev-apex-lab-pill,
body.devlab-driving #dev-apex-lab-pill {
  display: none;
}

#dev-apex-lab-panel {
  padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);
  position: fixed;
  inset: 0;
  z-index: 9500;
  display: flex;
  flex-direction: column;
  pointer-events: none;
  color: #e2e8f0;
  font-family: system-ui, "PingFang SC", "Microsoft YaHei", sans-serif;
  user-select: none;
}
#dev-apex-lab-panel.hidden {
  display: none;
}

/* 顶部引擎级主工具栏 */
.dlab-topbar {
  pointer-events: auto;
  min-height: 44px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px;
  padding: 5px 12px;
  background: rgba(9, 14, 28, 0.96);
  border-bottom: 1px solid rgba(56, 189, 248, 0.28);
  box-shadow: 0 4px 20px rgba(2, 6, 23, 0.58);
}
.dlab-brand {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 12.5px;
  font-weight: 800;
  color: #f8fafc;
  white-space: nowrap;
}
.dlab-dev-pill {
  padding: 2px 6px;
  border-radius: 999px;
  font: 700 9.5px/1.2 ui-monospace, Consolas, monospace;
  background: rgba(245, 158, 11, 0.16);
  color: #fde047;
  border: 1px solid rgba(250, 204, 21, 0.36);
}
.dlab-top-tools {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}
.dlab-pill-group {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border-radius: 7px;
  background: rgba(2, 6, 23, 0.78);
  border: 1px solid rgba(148, 163, 184, 0.2);
}
.dlab-pill-group .dlab-btn {
  padding: 4px 6px;
  border-radius: 5px;
  border-color: transparent;
  background: transparent;
  font-size: 10.5px;
}
.dlab-pill-group .dlab-btn.active {
  background: linear-gradient(135deg, #0284c7, #4f46e5);
  border-color: #38bdf8;
}
.dlab-metrics {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 4px 9px;
  border-radius: 7px;
  background: rgba(2, 6, 23, 0.86);
  border: 1px solid rgba(56, 189, 248, 0.28);
  font: 700 10px/1 ui-monospace, Consolas, monospace;
  color: #94a3b8;
}
.dlab-metrics b { color: #38bdf8; }

.dlab-compare { display:grid; grid-template-columns:repeat(5,minmax(0,1fr)) 91px; gap:3px; padding:6px; }
.dlab-compare .dlab-btn { padding:6px 1px; letter-spacing:0; }
.dlab-btn:disabled { opacity:.45; cursor:default; }
.dlab-workspace {
  flex: 1;
  min-height: 0;
  display: flex;
  pointer-events: none;
}

/* 左侧 Unity / Figma 风格 Inspector (386px) */
.dlab-sidebar {
  pointer-events: auto;
  width: 386px;
  max-width: 92vw;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  background: rgba(9, 14, 28, 0.94);
  border-right: 1px solid rgba(56, 189, 248, 0.24);
  box-shadow: 8px 0 28px rgba(2, 6, 23, 0.58);
  overflow: hidden;
}
.dlab-tabs {
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  flex-shrink: 0;
  background: #0d1424;
  border-bottom: 1px solid rgba(148, 163, 184, 0.16);
}
.dlab-tab {
  position: relative;
  padding: 9px 2px;
  border: none;
  background: transparent;
  color: #94a3b8;
  font: 700 11px/1 system-ui, "PingFang SC", sans-serif;
  cursor: pointer;
  white-space: nowrap;
  transition: color 0.12s ease;
}
.dlab-tab:hover { color: #f1f5f9; }
.dlab-tab.active { color: #38bdf8; }
.dlab-tab.active::after {
  content: '';
  position: absolute;
  left: 6px;
  right: 6px;
  bottom: 0;
  height: 2.5px;
  border-radius: 2px;
  background: #38bdf8;
}

.dlab-body {
  flex: 1;
  overflow-y: auto;
  padding: 10px 12px 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.dlab-body::-webkit-scrollbar { width: 5px; }
.dlab-body::-webkit-scrollbar-thumb { background: rgba(148, 163, 184, 0.28); border-radius: 999px; }

.dlab-sec {
  background: rgba(17, 25, 44, 0.88);
  border: 1px solid rgba(148, 163, 184, 0.16);
  border-radius: 10px;
  padding: 9px 10px;
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.dlab-sec-title {
  font-size: 11px;
  font-weight: 800;
  color: #93c5fd;
  letter-spacing: 0.02em;
}

.dlab-grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
.dlab-grid-3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 5px; }
.dlab-grid-4 { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 5px; }

.dlab-btn {
  padding: 5.5px 7px;
  border-radius: 7px;
  border: 1px solid rgba(148, 163, 184, 0.24);
  background: rgba(30, 41, 59, 0.8);
  color: #cbd5e1;
  font: 600 10.8px/1.2 system-ui, "PingFang SC", sans-serif;
  cursor: pointer;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  transition: all 0.12s ease;
}
.dlab-btn:hover { border-color: rgba(125, 211, 252, 0.65); background: rgba(51, 65, 85, 0.92); color: #ffffff; }
.dlab-btn.active { background: linear-gradient(135deg, #0284c7, #4f46e5); border-color: #38bdf8; color: #ffffff; }
.dlab-btn.accent { background: linear-gradient(135deg, #d97706, #ea580c); border-color: #fbbf24; color: #ffffff; }
.dlab-btn.danger { border-color: rgba(244, 63, 94, 0.48); background: rgba(159, 18, 57, 0.3); color: #fecdd3; }
.dlab-btn.danger:hover { background: rgba(225, 29, 72, 0.48); color: #ffffff; }

.dlab-car-card {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border-radius: 8px;
  border: 1px solid rgba(148, 163, 184, 0.2);
  background: rgba(24, 34, 56, 0.65);
  color: #e2e8f0;
  cursor: pointer;
  text-align: left;
}
.dlab-car-card:hover { border-color: rgba(56, 189, 248, 0.55); }
.dlab-car-card.active {
  border-color: #38bdf8;
  background: rgba(14, 165, 233, 0.22);
  box-shadow: inset 2px 0 0 #38bdf8;
}
.dlab-dot { width: 12px; height: 12px; border-radius: 50%; flex-shrink: 0; border: 1px solid rgba(255,255,255,0.4); }
.dlab-dot-sm { width: 10px; height: 10px; border-radius: 50%; flex-shrink: 0; border: 1px solid rgba(255,255,255,0.35); }
.dlab-car-meta { display: flex; flex-direction: column; min-width: 0; }
.dlab-car-meta b { font-size: 11px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dlab-car-meta small { font-size: 9.5px; color: #94a3b8; }

.dlab-swatch-btn {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 5px 6px;
  border-radius: 7px;
  border: 1px solid rgba(148, 163, 184, 0.22);
  background: rgba(15, 23, 42, 0.78);
  color: #cbd5e1;
  font-size: 10.5px;
  font-weight: 600;
  cursor: pointer;
  min-width: 0;
}
.dlab-swatch-btn span:last-child { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dlab-swatch-btn.active { border-color: #38bdf8; background: rgba(14, 165, 233, 0.24); color: #ffffff; }

.dlab-swatch-strip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.dlab-strip-lbl { font-size: 10.5px; color: #94a3b8; font-weight: 700; white-space: nowrap; }
.dlab-strip-dots { display: flex; flex-wrap: wrap; gap: 4.5px; justify-content: flex-end; align-items: center; }
.dlab-color-chip {
  width: 19px;
  height: 19px;
  border-radius: 50%;
  border: 1.5px solid rgba(255, 255, 255, 0.3);
  cursor: pointer;
  transition: transform 0.1s ease;
}
.dlab-color-chip:hover { transform: scale(1.14); }
.dlab-color-chip.active { border-color: #ffffff; box-shadow: 0 0 0 2px #38bdf8; transform: scale(1.12); }
.dlab-color-picker {
  width: 22px;
  height: 22px;
  padding: 0;
  border: 1px solid rgba(56, 189, 248, 0.6);
  border-radius: 6px;
  background: transparent;
  cursor: pointer;
}

.dlab-slider {
  display: grid;
  grid-template-columns: 72px 1fr 68px;
  align-items: center;
  gap: 6px;
  font-size: 10.8px;
  color: #cbd5e1;
}
.dlab-slider input[type="range"] { width: 100%; accent-color: #38bdf8; cursor: pointer; }
.dlab-slider b {
  text-align: right;
  font: 700 10.5px/1 ui-monospace, Consolas, monospace;
  color: #7dd3fc;
}

.dlab-chart-canvas {
  width: 100%;
  height: auto;
  display: block;
  border-radius: 8px;
  border: 1px solid rgba(56, 189, 248, 0.25);
  background: #050914;
}

.dlab-info {
  padding: 6px 8px;
  border-radius: 7px;
  background: rgba(6, 10, 22, 0.72);
  border: 1px solid rgba(148, 163, 184, 0.16);
  color: #94a3b8;
  font-size: 10.5px;
  line-height: 1.4;
}
.dlab-info.mono { font-family: ui-monospace, Consolas, monospace; color: #bae6fd; }

.dlab-table { display: flex; flex-direction: column; gap: 3.5px; font: 600 10.5px/1.2 ui-monospace, Consolas, monospace; }
.dlab-trow {
  display: flex;
  justify-content: space-between;
  gap: 6px;
  padding: 4px 7px;
  border-radius: 6px;
  background: rgba(6, 10, 22, 0.72);
  color: #cbd5e1;
}
.dlab-trow b { color: #38bdf8; }

/* 右侧透明 3D 实机舞台与底部浮条 */
.dlab-stage {
  flex: 1;
  position: relative;
  min-width: 0;
  pointer-events: none;
}
.dlab-stage-bar {
  pointer-events: auto;
  position: absolute;
  left: 14px;
  bottom: 14px;
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
  padding: 6px 9px;
  border-radius: 10px;
  background: rgba(8, 13, 28, 0.9);
  border: 1px solid rgba(56, 189, 248, 0.34);
  box-shadow: 0 10px 26px rgba(2, 6, 23, 0.62);
}
.dlab-fov-wrap {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  margin-left: 4px;
  padding-left: 8px;
  border-left: 1px solid rgba(148, 163, 184, 0.24);
  font-size: 10.5px;
  color: #94a3b8;
}
.dlab-fov-wrap input[type="range"] { width: 76px; accent-color: #38bdf8; cursor: pointer; }
.dlab-fov-wrap b { font: 700 10.5px/1 ui-monospace, monospace; color: #7dd3fc; min-width: 26px; }
.dlab-stage-hint {
  position: absolute;
  right: 14px;
  bottom: 14px;
  padding: 6px 11px;
  border-radius: 8px;
  background: rgba(8, 13, 28, 0.84);
  border: 1px solid rgba(148, 163, 184, 0.22);
  color: #cbd5e1;
  font-size: 10.8px;
  pointer-events: none;
}

/* 实车试驾 GG 摩擦圆实时遥测浮窗 */
#dev-apex-live-hud {
  position: fixed;
  top: 64px;
  right: 14px;
  z-index: 9550;
  width: 214px;
  padding: 10px;
  border-radius: 11px;
  background: rgba(6, 10, 22, 0.9);
  border: 1px solid rgba(56, 189, 248, 0.48);
  box-shadow: 0 12px 30px rgba(0, 0, 0, 0.65);
  color: #e2e8f0;
  font-family: system-ui, "PingFang SC", sans-serif;
  display: flex;
  flex-direction: column;
  gap: 7px;
}
#dev-apex-live-hud.hidden { display: none; }
.dlab-live-head { font-size: 10.5px; font-weight: 800; color: #38bdf8; letter-spacing: 0.03em; }
.dlab-live-sub { font-size: 10px; color: #fbbf24; font-family: ui-monospace, monospace; }
.dlab-live-gg { width: 100%; height: auto; border-radius: 8px; background: #040710; border: 1px solid rgba(148,163,184,0.2); }
.dlab-live-nums { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; font: 700 10.5px/1.2 ui-monospace, monospace; color: #cbd5e1; }
.dlab-live-nums b { color: #34d399; }
@media (max-width: 1320px) {
  .dlab-stage-hint { display:none; }
}
@media (max-width: 759px) and (orientation: portrait) {
  #dev-apex-lab-pill { left: 50%; top: calc(58px + env(safe-area-inset-top)); }
  .dlab-workspace { flex-direction:column-reverse; }
  .dlab-sidebar { height:47vh; max-width:none; width:100%; }
  .dlab-topbar { padding:4px 6px; }
  .dlab-brand { display:none; }
  .dlab-top-tools { gap:3px; }
  .dlab-stage-bar { left:5px; right:5px; bottom:4px; padding:4px; gap:3px; justify-content:center; }
  .dlab-stage-bar .dlab-btn { padding:5px; }
  .dlab-compare .dlab-btn { font-size:10px; }
}
@media (max-height: 540px) {
  #dev-apex-lab-pill { left:38%; top:calc(6px + env(safe-area-inset-top)); padding:6px 8px; }
  .dlab-stage-bar { left:6px; bottom:5px; }
  .dlab-topbar { padding:4px 8px; }
  .dlab-brand { display:none; }
  .dlab-top-tools { gap:4px; }
  #dev-apex-live-hud { width:165px; top:48px; }
}
`;

let activeCleanup: (() => void) | null = null;

/**
 * Mounts the full-screen DEV-only F9 NEON APEX Studio Lab 2.0.
 * Strict zero-byte production guarantee: dynamically imported ONLY inside `if (import.meta.env.DEV)`.
 */
export function mountDevApexLab(host: DevHostContext): () => void {
  activeCleanup?.();

  let styleEl = document.getElementById(LAB_STYLE_ID) as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = LAB_STYLE_ID;
    styleEl.textContent = LAB_CSS;
    document.head.appendChild(styleEl);
  }

  const pill = document.createElement('button');
  pill.id = 'dev-apex-lab-pill';
  pill.type = 'button';
  pill.dataset.sentinel = DEV_APEX_LAB_SENTINEL;
  document.body.appendChild(pill);

  const root = document.createElement('div');
  root.id = 'dev-apex-lab-panel';
  root.className = 'hidden';
  document.body.appendChild(root);

  // Live Test-Drive GG Friction Circle Overlay
  const liveHud = document.createElement('div');
  liveHud.id = 'dev-apex-live-hud';
  liveHud.className = 'hidden';
  document.body.appendChild(liveHud);

  const studioStage = new StudioStage(host);
  const vehicleTab = new VehicleLabTab(host);
  const socketTab = new SocketMemoryTab(host, () => vehicleTab.applyDraftToCar(), () => syncTopBarButtons());
  const vfxAudioTab = new VfxAudioStudioTab(host, (pose) => {
    vehicleTab.applyExternalPose(pose);
  });
  const sceneTab = new SceneLightTab(host, idx => {
    const mode = studioStage.getMode();
    studioStage.setMode('track');
    host.selectTrack(idx);
    studioStage.setMode(mode);
  });
  const session = new LabSession(host, studioStage, vehicleTab, sceneTab);
  let entry: LabSessionSnapshot | null = null;
  let driving: LabSessionSnapshot | null = null;
  const comparison = new ComparisonBar(host, session, studioStage, () => renderShell(), () => {
    socketTab.dispose();
    vfxAudioTab.dispose();
    const previous = timeScale;
    timeScale = 0;
    document.body.dataset.devlabTimescale = '0';
    return () => {
      timeScale = previous;
      document.body.dataset.devlabTimescale = String(previous);
    };
  });

  let isOpen = false;
  let isLiveDriving = false;
  let liveDriveLabel = '';
  let activeTab: LabTabId = 'vehicle';
  let timeScale = 1.0;
  let singleStepPending = false;
  let lastTick = performance.now();
  let metricsAccum = 0;
  let framesCount = 0;

  let metricsEl: HTMLElement | null = null;
  let bodyEl: HTMLElement | null = null;

  // Live GG telemetry velocity tracking
  const prevVel = new THREE.Vector3();
  const curVel = new THREE.Vector3();
  const accelVec = new THREE.Vector3();
  let prevLivePosValid = false;
  let prevDt = 0;
  let previousRacer: ReturnType<DevHostContext['getPlayerRacer']> = null;
  let poseRevision: number | undefined;
  const prevLivePos = new THREE.Vector3();
  let liveGgCanvas: HTMLCanvasElement | null = null;
  let liveNumsEl: HTMLElement | null = null;

  const startLiveTestDrive = (patch: Partial<CarSpec>, label: string): void => {
    if (host.getState() !== 'MENU' || !isOpen || socketTab.busy) return;
    driving = session.capture();
    setOpen(false);
    isLiveDriving = true;
    liveDriveLabel = label;
    document.body.classList.add('devlab-driving');
    prevLivePosValid = false;
    host.launchLiveTestDrive(patch);
    renderLiveHud();
    liveHud.classList.remove('hidden');
  };

  const stopLiveTestDrive = (reopenLab: boolean): void => {
    if (!isLiveDriving) return;
    isLiveDriving = false;
    document.body.classList.remove('devlab-driving');
    liveHud.classList.add('hidden');
    if (host.getState() !== 'MENU') {
      host.returnToShowcase();
    }
    if (reopenLab) {
      setOpen(true);
    } else if (entry) {
      session.restore(entry, true);
      vehicleTab.dispose();
      entry = null;
    }
    driving = null;
  };

  const renderLiveHud = (): void => {
    liveHud.innerHTML = `
      <div class="dlab-live-head">⚡ ${lt('liveHudTitle')}</div>
      <div class="dlab-live-sub">${liveDriveLabel}</div>
      <canvas id="dlab-live-gg" class="dlab-live-gg" width="200" height="164"></canvas>
      <div id="dlab-live-nums" class="dlab-live-nums"></div>
      <button id="dlab-live-back" class="dlab-btn accent" type="button">${lt('liveHudBack')}</button>
    `;
    liveGgCanvas = liveHud.querySelector('#dlab-live-gg');
    liveNumsEl = liveHud.querySelector('#dlab-live-nums');
    liveHud.querySelector('#dlab-live-back')?.addEventListener('click', () => stopLiveTestDrive(true));
  };

  const updateLiveGgHud = (dt: number): void => {
    const r = host.getPlayerRacer();
    if (!r || !liveGgCanvas || !liveNumsEl) return;

    if (!prevLivePosValid || previousRacer !== r || poseRevision !== r.poseRevision || dt <= 0 ||
        r.worldPos.distanceToSquared(prevLivePos) > Math.pow(3 + 190 * dt, 2)) {
      poseRevision = r.poseRevision;
      previousRacer = r;
      prevDt = 0;
      prevLivePos.copy(r.worldPos);
      prevVel.set(0, 0, 0);
      prevLivePosValid = true;
      return;
    }

    curVel.copy(r.worldPos).sub(prevLivePos).divideScalar(dt);
    prevLivePos.copy(r.worldPos);
    accelVec.copy(curVel).sub(prevVel).divideScalar((dt + prevDt) / 2);
    prevVel.copy(curVel);
    const ready = prevDt > 0;
    prevDt = dt;
    if (!ready) return;

    // Project kinematic acceleration onto car local Right (Lat G) & Forward (Lon G)
    const latG = THREE.MathUtils.clamp(accelVec.dot(r.worldRight) / 9.81, -3.5, 3.5);
    const lonG = THREE.MathUtils.clamp(accelVec.dot(r.worldForward) / 9.81, -3.5, 3.5);

    const ctx = liveGgCanvas.getContext('2d');
    if (ctx) {
      const W = liveGgCanvas.width;
      const H = liveGgCanvas.height;
      const cx = W * 0.5;
      const cy = H * 0.5;
      const rad = 64;
      ctx.fillStyle = '#040710';
      ctx.fillRect(0, 0, W, H);

      // Rings for 1G, 2G, 3G
      ctx.strokeStyle = 'rgba(56,189,248,0.22)';
      ctx.lineWidth = 1;
      for (const ring of [0.33, 0.66, 1.0]) {
        ctx.beginPath();
        ctx.arc(cx, cy, rad * ring, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(cx - rad, cy);
      ctx.lineTo(cx + rad, cy);
      ctx.moveTo(cx, cy - rad);
      ctx.lineTo(cx, cy + rad);
      ctx.stroke();

      const dx = (latG / 3.0) * rad;
      const dy = -(lonG / 3.0) * rad;
      ctx.strokeStyle = 'rgba(0,242,255,0.6)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + dx, cy + dy);
      ctx.stroke();

      ctx.fillStyle = r.isDrifting ? '#facc15' : '#00f2ff';
      ctx.beginPath();
      ctx.arc(cx + dx, cy + dy, 5.5, 0, Math.PI * 2);
      ctx.fill();
    }

    const slipDeg = Math.round(Math.abs((r.visualSlipAngle * 180) / Math.PI));
    liveNumsEl.innerHTML = `
      <span>${lt('speed')} <b>${Math.round(r.speed * 3.6)}</b></span>
      <span>${lt('slip')} <b>${slipDeg}°</b></span>
      <span>${lt('lat')} <b>${latG.toFixed(2)}G</b></span>
      <span>${lt('lon')} <b>${lonG.toFixed(2)}G</b></span>
    `;
  };

  const dynoTab = new PhysicsDynoTab(host, startLiveTestDrive);

  const syncStageCenterOffset = (): void => {
    const cam = host.cameraController.camera;
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    if (isOpen && w >= 900) {
      cam.setViewOffset(w, h, -386 * 0.5, 0, w, h);
    } else if (isOpen && w < 760 && h > w) {
      cam.setViewOffset(w, h, 0, h * 0.13, w, h);
    } else {
      cam.clearViewOffset();
    }
  };

  const syncTopBarButtons = (): void => {
    const gz = root.querySelector('#dlab-top-gizmo');
    if (gz) gz.classList.toggle('active', socketTab.gizmoEnabled);
    const bb = root.querySelector('#dlab-top-bbox');
    if (bb) bb.classList.toggle('active', socketTab.bboxEnabled);
  };

  const renderFab = (): void => {
    pill.innerHTML = `<span>${lt('fabLabel')}</span><span class="dlab-fab-badge">${lt('fabBadge')}</span>`;
  };

  const renderShell = (): void => {
    const autoSpin = host.cameraController.isMenuAutoRotate();
    const noBloom = sceneTab.isNoBloomSimActive();
    const bgMode = studioStage.getMode();
    const mem = host.readMemory();
    const calls = host.readCalls();
    const trisK = Math.round(host.readTriangles() / 1000);
    const curFov = Math.round(host.cameraController.camera.fov);

    root.innerHTML = `
      <header class="dlab-topbar">
        <div class="dlab-brand">
          <span>🧪 ${lt('studioTitle')}</span>
          <span class="dlab-dev-pill">${lt('devOnlyPill')}</span>
        </div>
        <div class="dlab-top-tools">
          <div id="dlab-metrics" class="dlab-metrics">
            <span>${lt('fps')} <b>—</b></span>
            <span>${lt('calls')} <b>${calls}</b></span>
            <span>△<b>${trisK}K</b></span>
            <span>${lt('geo')} <b>${mem.geometries}</b></span>
            <span>${lt('tex')} <b>${mem.textures}</b></span>
          </div>

          <div class="dlab-pill-group" title="${lt('timeScale')}">
            <button data-ts="0" class="dlab-btn ${timeScale === 0 ? 'active' : ''}" type="button">⏸</button>
            <button id="dlab-step-frame" class="dlab-btn" type="button">⏭</button>
            <button data-ts="0.1" class="dlab-btn ${timeScale === 0.1 ? 'active' : ''}" type="button">0.1×</button>
            <button data-ts="0.25" class="dlab-btn ${timeScale === 0.25 ? 'active' : ''}" type="button">0.25×</button>
            <button data-ts="0.5" class="dlab-btn ${timeScale === 0.5 ? 'active' : ''}" type="button">0.5×</button>
            <button data-ts="1" class="dlab-btn ${timeScale === 1 ? 'active' : ''}" type="button">1×</button>
          </div>

          <div class="dlab-pill-group" title="${lt('backdrop')}">
            <button data-bg="track" class="dlab-btn ${bgMode === 'track' ? 'active' : ''}" type="button">${lt('stageTrack')}</button>
            <button data-bg="dark" class="dlab-btn ${bgMode === 'dark' ? 'active' : ''}" type="button">${lt('stageDark')}</button>
            <button data-bg="light" class="dlab-btn ${bgMode === 'light' ? 'active' : ''}" type="button">${lt('stageLight')}</button>
          </div>

          <button id="dlab-top-spin" class="dlab-btn ${autoSpin ? 'active' : ''}" type="button">${autoSpin ? lt('topSpinOn') : lt('topSpinOff')}</button>
          <button id="dlab-top-gizmo" class="dlab-btn ${socketTab.gizmoEnabled ? 'active' : ''}" type="button">${lt('topGizmoOn')}</button>
          <button id="dlab-top-bbox" class="dlab-btn ${socketTab.bboxEnabled ? 'active' : ''}" type="button">${lt('topBboxOn')}</button>
          <button id="dlab-top-nobloom" class="dlab-btn ${noBloom ? 'accent' : ''}" type="button">${lt('topNoBloom')}</button>
          <button id="dlab-top-shot" class="dlab-btn" type="button">${lt('topShot')}</button>
          <button id="dlab-top-lang" class="dlab-btn" type="button">🌐 ${lt('topLang')}</button>
          <button id="dlab-top-close" class="dlab-btn danger" type="button">${lt('topClose')}</button>
        </div>
      </header>
      <div class="dlab-workspace">
        <aside class="dlab-sidebar">
          <div class="dlab-tabs" role="tablist">
            <button data-tab="vehicle" class="dlab-tab ${activeTab === 'vehicle' ? 'active' : ''}" type="button">${lt('tabVehicle')}</button>
            <button data-tab="dyno" class="dlab-tab ${activeTab === 'dyno' ? 'active' : ''}" type="button">${lt('tabDyno')}</button>
            <button data-tab="vfx-audio" class="dlab-tab ${activeTab === 'vfx-audio' ? 'active' : ''}" type="button">${lt('tabVfxAudio')}</button>
            <button data-tab="socket" class="dlab-tab ${activeTab === 'socket' ? 'active' : ''}" type="button">${lt('tabSocket')}</button>
            <button data-tab="scene" class="dlab-tab ${activeTab === 'scene' ? 'active' : ''}" type="button">${lt('tabScene')}</button>
          </div>
          <div id="dlab-body" class="dlab-body"></div>
        </aside>
        <div class="dlab-stage">
          <div class="dlab-stage-bar">
            <button data-cam="front34" class="dlab-btn" type="button">${lt('camFront')}</button>
            <button data-cam="rear34" class="dlab-btn" type="button">${lt('camRear')}</button>
            <button data-cam="side" class="dlab-btn" type="button">${lt('camSide')}</button>
            <button data-cam="low" class="dlab-btn" type="button">${lt('camLow')}</button>
            <button data-cam="top" class="dlab-btn" type="button">${lt('camTop')}</button>
            <button data-cam="hood" class="dlab-btn" type="button">${lt('camHood')}</button>
            <label class="dlab-fov-wrap">
              <span>${lt('lblFov')}</span>
              <input id="dlab-fov-slider" type="range" min="28" max="74" step="1" value="${curFov}" />
              <b id="dlab-fov-val">${curFov}°</b>
            </label>
          </div>
          <div class="dlab-stage-hint">${lt('stageHint')}</div>
        </div>
      </div>
    `;

    metricsEl = root.querySelector('#dlab-metrics');
    bodyEl = root.querySelector('#dlab-body');
    comparison.render(root.querySelector('.dlab-sidebar')!);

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
        if (next) {
          studioStage.setMode(next);
          sceneTab.syncFromCurrentScene();
          renderShell();
        }
      });
    });

    root.querySelector('#dlab-top-spin')?.addEventListener('click', () => {
      host.cameraController.setMenuAutoRotate(!host.cameraController.isMenuAutoRotate());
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
      sceneTab.toggleNoBloomSim();
      renderShell();
    });
    root.querySelector('#dlab-top-shot')?.addEventListener('click', () => {
      const car = CAR_SPECS[host.getSelectedCarIndex()]?.id ?? 'car';
      studioStage.captureCleanSnapshot(`neon-apex-${car}-${Date.now()}.png`);
    });
    root.querySelector('#dlab-top-lang')?.addEventListener('click', () => {
      i18n.toggleLang();
    });
    root.querySelector('#dlab-top-close')?.addEventListener('click', () => setOpen(false));

    root.querySelectorAll<HTMLButtonElement>('.dlab-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.tab as LabTabId;
        if (next && next !== activeTab) {
          if (activeTab === 'socket') socketTab.clearWireframe();
          activeTab = next;
          renderShell();
        }
      });
    });

    root.querySelectorAll<HTMLButtonElement>('[data-cam]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const p = btn.dataset.cam as 'front34' | 'rear34' | 'side' | 'low' | 'top' | 'hood';
        if (p) host.cameraController.setMenuCameraPreset(p);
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
  };

  const renderActiveTab = (): void => {
    if (!bodyEl) return;
    if (activeTab === 'vehicle') vehicleTab.render(bodyEl);
    else if (activeTab === 'dyno') dynoTab.render(bodyEl);
    else if (activeTab === 'vfx-audio') vfxAudioTab.render(bodyEl);
    else if (activeTab === 'socket') socketTab.render(bodyEl);
    else sceneTab.render(bodyEl);
  };

  const loop = (rawDt: number, now: number): void => {
    const state = host.getState();
    if (pill.disabled !== (state !== 'MENU')) pill.disabled = state !== 'MENU';
    if (isLiveDriving) {
      if (state === 'MENU') stopLiveTestDrive(false);
      else if (state === 'RACING') updateLiveGgHud(rawDt);
      else prevLivePosValid = false;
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
      vfxAudioTab.tick(simDt);
      vehicleTab.tick(simDt, vfxAudioTab.getForcedBoostIntensity());
    }
    socketTab.tick(rawDt);

    framesCount += 1;
    if (metricsAccum >= 0.4 && metricsEl) {
      const fps = Math.round(framesCount / metricsAccum);
      const mem = host.readMemory();
      const calls = host.readCalls();
      const trisK = Math.round(host.readTriangles() / 1000);
      metricsEl.innerHTML = `<span>${lt('fps')} <b>${fps}</b></span><span>${lt('calls')} <b>${calls}</b></span><span>△<b>${trisK}K</b></span><span>${lt('geo')} <b>${mem.geometries}</b></span><span>${lt('tex')} <b>${mem.textures}</b></span>`;
      metricsAccum = 0;
      framesCount = 0;
    }

  };

  const setOpen = (open: boolean): void => {
    if (isOpen === open || (open && (host.getState() !== 'MENU' || isLiveDriving || !host.getPreview()))) return;
    if (open) {
      host.closeGarage();
      entry ??= session.capture();
    }
    document.getElementById('menu-overlay')?.toggleAttribute('inert', open);
    isOpen = open;
    root.classList.toggle('hidden', !open);
    document.body.classList.toggle('devlab-open', open);

    if (open) {
      host.audio.unlock();
      timeScale = 1.0;
      document.body.dataset.devlabTimescale = '1';
      host.cameraController.setGarageFocus(true);
      host.cameraController.setMenuAutoRotate(false);
      if (driving) session.restore(driving);
      syncStageCenterOffset();
      sceneTab.syncFromCurrentScene();
      renderShell();
      lastTick = performance.now();
      metricsAccum = 0;
      framesCount = 0;
    } else {
      singleStepPending = false;
      delete document.body.dataset.devlabTimescale;
      vfxAudioTab.dispose();
      socketTab.dispose();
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
    if (isOpen) renderShell();
    if (isLiveDriving) renderLiveHud();
  });

  const onKeyDown = (e: KeyboardEvent): void => {
    if (isOpen && e.target instanceof HTMLInputElement && e.code.startsWith('Arrow')) {
      e.stopPropagation();
      return;
    }
    if (e.code === 'F9') {
      e.preventDefault();
      if (!e.repeat && host.getState() === 'MENU' && !isLiveDriving) setOpen(!isOpen);
    } else if (e.code === 'Escape' && isOpen) {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    } else if (e.code === 'Space' && isOpen) {
      // Quick Spacebar freeze-frame toggle while inspecting flames/sparks!
      e.preventDefault();
      e.stopPropagation();
      timeScale = timeScale === 0 ? 1.0 : 0;
      document.body.dataset.devlabTimescale = String(timeScale);
      renderShell();
    }
  };
  window.addEventListener('keydown', onKeyDown, true);

  const cleanup = (): void => {
    host.onFrame();
    stopLiveTestDrive(false);
    setOpen(false);
    unsubLang();
    window.removeEventListener('resize', onLabResize);
    window.removeEventListener('keydown', onKeyDown, true);
    pill.remove();
    root.remove();
    liveHud.remove();
    styleEl?.remove();
    activeCleanup = null;
  };
  activeCleanup = cleanup;

  if (import.meta.hot) {
    import.meta.hot.dispose(cleanup);
  }
  return cleanup;
}
