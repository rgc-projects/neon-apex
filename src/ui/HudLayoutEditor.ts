import { i18n, t } from '../i18n/i18n';
import { settingsManager, SteerMode } from '../settings/SettingsManager';
import {
  cloneLayoutConfig,
  cloneLayoutProfile,
  ComputedControlRect,
  decodeHudLayoutShareCode,
  detectControlOverlaps,
  encodeHudLayoutShareCode,
  escapeHtml,
  getPresetLayout,
  getVisibleControlIds,
  HUD_CONTROL_IDS,
  HUD_MAX_HIT_PAD,
  HUD_MAX_OPACITY,
  HUD_MAX_SCALE,
  HUD_MAX_STEER_GAP,
  HUD_MIN_HIT_PAD,
  HUD_MIN_OPACITY,
  HUD_MIN_SCALE,
  HUD_MIN_STEER_GAP,
  HUD_SAFE_EDGE_MARGIN,
  HudControlId,
  HudCustomSlotId,
  HudLayoutConfig,
  HudLayoutId,
  HudLayoutPresetId,
  HudLayoutProfile,
  isCustomSlotId,
  mirrorLayoutProfile,
  normalizePlacement,
  placementToRect,
  readViewportMetrics,
  rectToPlacement,
  resolveActiveHudLayout,
  sanitizeSlotName,
} from '../settings/TouchHudLayout';
import './components/hudLayoutEditor.css';

export interface HudLayoutEditorCallbacks {
  onTestDrive: (draft: HudLayoutProfile, steerMode: SteerMode, autoThrottle: boolean) => void;
  onNotify?: (msg: string) => void;
  onAnyInteract?: () => void;
  onSaved?: (config: HudLayoutConfig) => void;
  onClose?: () => void;
}

const MAX_HISTORY = 30;
const GRID_SNAP_PX = 8;
const ALIGN_SNAP_PX = 6;

export class HudLayoutEditor {
  private readonly root: HTMLDivElement;
  private readonly gridEl: HTMLDivElement;
  private readonly safeFrameEl: HTMLDivElement;
  private readonly guideXEl: HTMLDivElement;
  private readonly guideYEl: HTMLDivElement;
  private readonly topbarEl: HTMLDivElement;
  private readonly canvasEl: HTMLDivElement;
  private readonly inspectorEl: HTMLDivElement;
  private readonly sharePopEl: HTMLDivElement;

  private openState = false;
  private snapGrid = true;
  private topbarCollapsed = false;

  private draftConfig: HudLayoutConfig;
  private draftProfile: HudLayoutProfile;
  private selectedControl: HudControlId | null = 'drift';
  private previewSteerMode: SteerMode = 'buttons';
  private previewAutoThrottle = true;

  private undoStack: HudLayoutProfile[] = [];
  private redoStack: HudLayoutProfile[] = [];

  private dragState: {
    cid: HudControlId;
    pointerId: number;
    startX: number;
    startY: number;
    origLeft: number;
    origTop: number;
    moved: boolean;
    beforeDrag: HudLayoutProfile;
  } | null = null;

  private readonly onResize = () => {
    if (this.openState) this.renderCanvas();
  };

  private readonly onKeyDown = (e: KeyboardEvent) => {
    if (!this.openState) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      if (!this.sharePopEl.classList.contains('hidden')) {
        this.sharePopEl.classList.add('hidden');
      } else {
        this.close();
      }
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) this.redo();
      else this.undo();
    }
  };

  constructor(private readonly callbacks: HudLayoutEditorCallbacks) {
    this.draftConfig = cloneLayoutConfig(settingsManager.settings.controls.hudLayout);
    this.draftProfile = resolveActiveHudLayout(this.draftConfig);

    this.root = document.createElement('div');
    this.root.id = 'hud-layout-editor';
    this.root.className = 'hud-editor-root hidden';

    this.gridEl = document.createElement('div');
    this.gridEl.className = 'hud-editor-grid';

    this.safeFrameEl = document.createElement('div');
    this.safeFrameEl.className = 'hud-editor-safe-frame';

    this.guideXEl = document.createElement('div');
    this.guideXEl.className = 'hud-editor-guide-x';

    this.guideYEl = document.createElement('div');
    this.guideYEl.className = 'hud-editor-guide-y';

    this.canvasEl = document.createElement('div');
    this.canvasEl.className = 'hud-editor-canvas';
    this.canvasEl.addEventListener('pointerdown', (e) => {
      if (e.target === this.canvasEl) {
        this.selectedControl = null;
        this.renderCanvas();
        this.renderInspector();
      }
    });

    this.topbarEl = document.createElement('div');
    this.topbarEl.className = 'hud-editor-topbar';

    this.inspectorEl = document.createElement('div');
    this.inspectorEl.className = 'hud-editor-inspector hidden';

    this.sharePopEl = document.createElement('div');
    this.sharePopEl.className = 'hud-ed-share-pop hidden';

    this.root.append(
      this.gridEl,
      this.safeFrameEl,
      this.guideXEl,
      this.guideYEl,
      this.canvasEl,
      this.topbarEl,
      this.inspectorEl,
      this.sharePopEl
    );

    (document.getElementById('app') ?? document.body).append(this.root);

    window.addEventListener('resize', this.onResize);
    window.addEventListener('orientationchange', this.onResize);
    window.addEventListener('keydown', this.onKeyDown);
    i18n.subscribe(() => {
      if (this.openState) this.renderAll();
    });
  }

  public isOpen(): boolean {
    return this.openState;
  }

  public open(initialSlot?: HudLayoutId): void {
    this.callbacks.onAnyInteract?.();
    const ctrl = settingsManager.settings.controls;
    this.draftConfig = cloneLayoutConfig(ctrl.hudLayout);
    if (initialSlot) {
      this.draftConfig.activeId = initialSlot;
    }
    this.draftProfile = resolveActiveHudLayout(this.draftConfig);
    this.previewSteerMode = ctrl.steerMode;
    this.previewAutoThrottle = ctrl.autoThrottle;
    this.undoStack = [];
    this.redoStack = [];
    this.topbarCollapsed = false;
    this.selectedControl = this.previewSteerMode === 'buttons' ? 'steerButtons' : 'drift';
    this.sharePopEl.classList.add('hidden');
    this.openState = true;
    this.root.classList.remove('hidden');
    this.renderAll();
  }

  public resumeFromPreview(): void {
    this.openState = true;
    this.root.classList.remove('hidden');
    this.renderAll();
  }

  public suspendForPreview(): void {
    this.openState = false;
    this.root.classList.add('hidden');
  }

  public close(): void {
    this.openState = false;
    this.dragState = null;
    this.hideGuides();
    this.sharePopEl.classList.add('hidden');
    this.root.classList.add('hidden');
    this.callbacks.onClose?.();
  }

  public saveCurrentDraft(): void {
    const activeId = this.draftConfig.activeId;
    if (isCustomSlotId(activeId)) {
      this.draftConfig.customSlots[activeId] = cloneLayoutProfile({
        ...this.draftProfile,
        id: activeId,
        updatedAtMs: Date.now(),
      });
    }
    settingsManager.updateControls({ hudLayout: this.draftConfig });
    this.callbacks.onSaved?.(cloneLayoutConfig(this.draftConfig));
    this.callbacks.onNotify?.(t('hudEdSaved'));
    this.close();
  }

  private ensureEditableSlot(): HudCustomSlotId {
    if (isCustomSlotId(this.draftConfig.activeId)) {
      return this.draftConfig.activeId;
    }
    // Pick an empty custom slot first so editing a preset never silently clobbers custom_1 when custom_2 is free
    const target: HudCustomSlotId = !this.draftConfig.customSlots.custom_1
      ? 'custom_1'
      : !this.draftConfig.customSlots.custom_2
        ? 'custom_2'
        : 'custom_1';
    const existingName = this.draftConfig.customSlots[target]?.name;
    this.draftConfig.activeId = target;
    this.draftProfile = cloneLayoutProfile({
      ...this.draftProfile,
      id: target,
      name: existingName || (target === 'custom_1' ? t('hudLayoutCustom1') : t('hudLayoutCustom2')),
      updatedAtMs: Date.now(),
    });
    this.draftConfig.customSlots[target] = cloneLayoutProfile(this.draftProfile);
    return target;
  }

  private pushUndo(snapshot: HudLayoutProfile): void {
    this.undoStack.push(cloneLayoutProfile(snapshot));
    if (this.undoStack.length > MAX_HISTORY) this.undoStack.shift();
    this.redoStack = [];
  }

  private commitDraftChange(before?: HudLayoutProfile): void {
    if (before) this.pushUndo(before);
    const slotId = this.ensureEditableSlot();
    this.draftProfile.updatedAtMs = Date.now();
    this.draftConfig.customSlots[slotId] = cloneLayoutProfile(this.draftProfile);
  }

  private undo(): void {
    const prev = this.undoStack.pop();
    if (!prev) return;
    this.redoStack.push(cloneLayoutProfile(this.draftProfile));
    this.draftProfile = prev;
    if (isCustomSlotId(this.draftConfig.activeId)) {
      this.draftConfig.customSlots[this.draftConfig.activeId] = cloneLayoutProfile(prev);
    }
    this.renderAll();
  }

  private redo(): void {
    const next = this.redoStack.pop();
    if (!next) return;
    this.undoStack.push(cloneLayoutProfile(this.draftProfile));
    this.draftProfile = next;
    if (isCustomSlotId(this.draftConfig.activeId)) {
      this.draftConfig.customSlots[this.draftConfig.activeId] = cloneLayoutProfile(next);
    }
    this.renderAll();
  }

  private selectSlot(id: HudLayoutId): void {
    this.callbacks.onAnyInteract?.();
    this.draftConfig.activeId = id;
    if (isCustomSlotId(id) && !this.draftConfig.customSlots[id]) {
      const seed = getPresetLayout('classic');
      this.draftConfig.customSlots[id] = {
        ...seed,
        id,
        name: id === 'custom_1' ? t('hudLayoutCustom1') : t('hudLayoutCustom2'),
        updatedAtMs: Date.now(),
      };
    }
    this.draftProfile = resolveActiveHudLayout(this.draftConfig);
    this.undoStack = [];
    this.redoStack = [];
    this.renderAll();
  }

  private resetCurrentSlot(): void {
    const before = cloneLayoutProfile(this.draftProfile);
    const presetBase: HudLayoutPresetId = isCustomSlotId(this.draftConfig.activeId)
      ? 'classic'
      : this.draftConfig.activeId;
    const fresh = getPresetLayout(presetBase);
    if (isCustomSlotId(this.draftConfig.activeId)) {
      this.draftProfile = {
        ...fresh,
        id: this.draftConfig.activeId,
        name: this.draftProfile.name,
        updatedAtMs: Date.now(),
      };
      this.commitDraftChange(before);
    } else {
      this.draftProfile = fresh;
    }
    this.renderAll();
  }

  private controlLabel(id: HudControlId): string {
    switch (id) {
      case 'joystick': return t('hudEdCtlJoystick');
      case 'steerButtons': return t('hudEdCtlSteer');
      case 'drift': return t('hudEdCtlDrift');
      case 'nitro': return t('hudEdCtlNitro');
      case 'brake': return t('hudEdCtlBrake');
      case 'gas': return t('hudEdCtlGas');
      case 'topTools': return t('hudEdCtlTopTools');
    }
  }

  private slotLabel(id: HudLayoutId): string {
    if (id === 'classic') return t('hudLayoutClassic');
    if (id === 'manual_pro') return t('hudLayoutManualPro');
    if (id === 'claw_4f') return t('hudLayoutClaw4f');
    const custom = this.draftConfig.customSlots[id];
    return custom?.name || (id === 'custom_1' ? t('hudLayoutCustom1') : t('hudLayoutCustom2'));
  }

  private readEditorViewport() {
    return readViewportMetrics(settingsManager.settings.controls.edgeInsetPx ?? 0);
  }

  private computeVisibleRects(): {
    rects: ComputedControlRect[];
    overlaps: Set<HudControlId>;
    vp: ReturnType<typeof readViewportMetrics>;
  } {
    const vp = this.readEditorViewport();
    const globalScale = settingsManager.settings.controls.buttonScale;
    const visibleIds = getVisibleControlIds(this.previewSteerMode, this.previewAutoThrottle);
    const rects = visibleIds.map((cid) =>
      placementToRect(cid, this.draftProfile.controls[cid], vp, globalScale)
    );
    const conflicts = detectControlOverlaps(rects);
    const overlaps = new Set<HudControlId>();
    for (const [a, b] of conflicts) {
      overlaps.add(a);
      overlaps.add(b);
    }
    return { rects, overlaps, vp };
  }

  private hideGuides(): void {
    this.guideXEl.style.display = 'none';
    this.guideYEl.style.display = 'none';
  }

  private renderAll(): void {
    this.gridEl.classList.toggle('grid-off', !this.snapGrid);
    this.renderCanvas();
    this.renderTopbar();
    this.renderInspector();
  }

  private renderTopbar(): void {
    const { overlaps } = this.computeVisibleRects();
    const activeId = this.draftConfig.activeId;
    this.topbarEl.classList.toggle('collapsed', this.topbarCollapsed);

    const slotButtons: HudLayoutId[] = ['classic', 'manual_pro', 'claw_4f', 'custom_1', 'custom_2'];
    this.topbarEl.innerHTML = `
      <div class="hud-ed-row">
        <div class="hud-ed-title-wrap">
          <span class="hud-ed-title">${t('hudEdTitle')}</span>
          <span class="hud-ed-overlap-pill ${overlaps.size ? '' : 'hidden'}">${t('hudEdOverlapWarn')}</span>
        </div>
        <div class="hud-ed-pill-group">
          <button type="button" class="hud-ed-btn" id="hud-ed-collapse">${this.topbarCollapsed ? '▼' : '▲'}</button>
          <button type="button" class="hud-ed-btn accent" id="hud-ed-test">${t('hudEdTestDrive')}</button>
          <button type="button" class="hud-ed-btn" id="hud-ed-cancel">${t('hudEdCancel')}</button>
          <button type="button" class="hud-ed-btn primary" id="hud-ed-save">${t('hudEdSave')}</button>
        </div>
      </div>
      <div class="hud-ed-row hud-ed-row-slots">
        <div class="hud-ed-pill-group">
          ${slotButtons
            .map(
              (id) =>
                `<button type="button" class="hud-ed-btn ${activeId === id ? 'active' : ''}" data-slot="${id}">${escapeHtml(this.slotLabel(id))}</button>`
            )
            .join('')}
        </div>
        <div class="hud-ed-pill-group">
          <button type="button" class="hud-ed-btn ${this.previewSteerMode === 'joystick' ? 'active' : ''}" data-psteer="joystick">${t('steerJoystick')}</button>
          <button type="button" class="hud-ed-btn ${this.previewSteerMode === 'buttons' ? 'active' : ''}" data-psteer="buttons">${t('steerButtons')}</button>
          <button type="button" class="hud-ed-btn ${this.previewSteerMode === 'tilt' ? 'active' : ''}" data-psteer="tilt">${t('steerTilt')}</button>
          <button type="button" class="hud-ed-btn ${!this.previewAutoThrottle ? 'active' : ''}" id="hud-ed-toggle-gas">${this.previewAutoThrottle ? t('hudAutoGas') : t('hudManualGas')}</button>
        </div>
      </div>
      <div class="hud-ed-row hud-ed-row-actions">
        <span style="font-size:10.5px;color:#94a3b8;">${t('hudEdHint')}</span>
        <div class="hud-ed-pill-group">
          <button type="button" class="hud-ed-btn ${this.snapGrid ? 'active' : ''}" id="hud-ed-grid">${t('hudEdGrid')}</button>
          <button type="button" class="hud-ed-btn" id="hud-ed-mirror">⇄ ${t('hudEdMirror')}</button>
          <button type="button" class="hud-ed-btn" id="hud-ed-undo" ${this.undoStack.length ? '' : 'disabled'}>↶ ${t('hudEdUndo')}</button>
          <button type="button" class="hud-ed-btn" id="hud-ed-redo" ${this.redoStack.length ? '' : 'disabled'}>↷ ${t('hudEdRedo')}</button>
          <button type="button" class="hud-ed-btn" id="hud-ed-share">🔗 ${t('hudEdShare')}</button>
          <button type="button" class="hud-ed-btn danger" id="hud-ed-reset">${t('hudEdResetPreset')}</button>
        </div>
      </div>
    `;

    this.topbarEl.querySelector('#hud-ed-collapse')?.addEventListener('click', () => {
      this.topbarCollapsed = !this.topbarCollapsed;
      this.renderTopbar();
    });
    this.topbarEl.querySelector('#hud-ed-cancel')?.addEventListener('click', () => this.close());
    this.topbarEl.querySelector('#hud-ed-save')?.addEventListener('click', () => this.saveCurrentDraft());
    this.topbarEl.querySelector('#hud-ed-test')?.addEventListener('click', () => {
      this.callbacks.onAnyInteract?.();
      this.callbacks.onTestDrive(
        cloneLayoutProfile(this.draftProfile),
        this.previewSteerMode,
        this.previewAutoThrottle
      );
    });
    this.topbarEl.querySelector('#hud-ed-grid')?.addEventListener('click', () => {
      this.snapGrid = !this.snapGrid;
      this.gridEl.classList.toggle('grid-off', !this.snapGrid);
      this.renderTopbar();
    });
    this.topbarEl.querySelector('#hud-ed-mirror')?.addEventListener('click', () => {
      this.callbacks.onAnyInteract?.();
      const before = cloneLayoutProfile(this.draftProfile);
      this.draftProfile = mirrorLayoutProfile(this.draftProfile);
      this.commitDraftChange(before);
      this.callbacks.onNotify?.(t('hudEdMirrored'));
      this.renderAll();
    });
    this.topbarEl.querySelector('#hud-ed-undo')?.addEventListener('click', () => this.undo());
    this.topbarEl.querySelector('#hud-ed-redo')?.addEventListener('click', () => this.redo());
    this.topbarEl.querySelector('#hud-ed-reset')?.addEventListener('click', () => this.resetCurrentSlot());
    this.topbarEl.querySelector('#hud-ed-share')?.addEventListener('click', () => this.openSharePopover());
    this.topbarEl.querySelector('#hud-ed-toggle-gas')?.addEventListener('click', () => {
      this.previewAutoThrottle = !this.previewAutoThrottle;
      if (this.previewAutoThrottle && this.selectedControl === 'gas') {
        this.selectedControl = 'drift';
      }
      this.renderAll();
    });

    this.topbarEl.querySelectorAll<HTMLButtonElement>('[data-slot]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.slot as HudLayoutId;
        if (id) this.selectSlot(id);
      });
    });
    this.topbarEl.querySelectorAll<HTMLButtonElement>('[data-psteer]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.psteer as SteerMode;
        if (!mode) return;
        this.previewSteerMode = mode;
        if (mode === 'buttons' && this.selectedControl === 'joystick') this.selectedControl = 'steerButtons';
        if (mode !== 'buttons' && this.selectedControl === 'steerButtons') this.selectedControl = 'joystick';
        this.renderAll();
      });
    });
  }

  private renderCanvas(): void {
    const { rects, overlaps, vp } = this.computeVisibleRects();

    // Update safe-area visual boundary frame
    this.safeFrameEl.style.left = `${vp.safeLeft + HUD_SAFE_EDGE_MARGIN}px`;
    this.safeFrameEl.style.top = `${vp.safeTop + HUD_SAFE_EDGE_MARGIN}px`;
    this.safeFrameEl.style.width = `${Math.max(40, vp.width - vp.safeLeft - vp.safeRight - HUD_SAFE_EDGE_MARGIN * 2)}px`;
    this.safeFrameEl.style.height = `${Math.max(40, vp.height - vp.safeTop - vp.safeBottom - HUD_SAFE_EDGE_MARGIN * 2)}px`;

    this.canvasEl.replaceChildren();

    // Non-interactive HUD telemetry safe-zone ghost guides (Minimap & Speedometer) so users avoid overlapping info panels
    const compact = vp.height <= 540;
    const ghosts: { label: string; left: number; top: number; w: number; h: number }[] = [
      { label: 'MINIMAP', left: Math.max(12, vp.safeLeft), top: compact ? 54 : 68, w: compact ? 104 : 148, h: compact ? 92 : 124 },
      { label: 'SPEED / NITRO', left: vp.width - Math.max(12, vp.safeRight) - (compact ? 124 : 180), top: compact ? 48 : 64, w: compact ? 124 : 180, h: compact ? 114 : 156 },
    ];
    for (const g of ghosts) {
      const el = document.createElement('div');
      el.className = 'hud-ed-ghost';
      el.style.left = `${Math.round(g.left)}px`;
      el.style.top = `${Math.round(g.top)}px`;
      el.style.width = `${g.w}px`;
      el.style.height = `${g.h}px`;
      el.textContent = g.label;
      this.canvasEl.append(el);
    }

    for (const r of rects) {
      const node = document.createElement('div');
      node.className = 'hud-ed-node';
      node.dataset.cid = r.id;
      if (this.selectedControl === r.id) node.classList.add('selected');
      if (overlaps.has(r.id)) node.classList.add('overlap');

      node.style.left = `${r.left}px`;
      node.style.top = `${r.top}px`;
      node.style.width = `${r.width}px`;
      node.style.height = `${r.height}px`;
      node.style.opacity = r.placement.opacity.toFixed(2);

      // Hit-pad translucent halo preview
      const halo = document.createElement('div');
      halo.className = 'hud-ed-halo';
      const pad = r.placement.hitPad;
      halo.style.inset = `${-pad}px`;
      node.append(halo);

      if (r.id === 'steerButtons') {
        node.style.gap = `${Math.round((r.placement.gapPx ?? 14) * r.placement.scale)}px`;
        const leftHalf = document.createElement('div');
        leftHalf.className = 'hud-ed-steer-half';
        leftHalf.innerHTML = `<span>◀</span><span class="hud-ed-node-sub">${t('touchLeftLabel')}</span>`;
        const rightHalf = document.createElement('div');
        rightHalf.className = 'hud-ed-steer-half';
        rightHalf.innerHTML = `<span>▶</span><span class="hud-ed-node-sub">${t('touchRightLabel')}</span>`;
        node.append(leftHalf, rightHalf);
      } else if (r.id === 'joystick') {
        const sub = this.previewSteerMode === 'tilt' ? t('touchTiltDrift') : t('steerJoystick');
        node.innerHTML += `<span class="hud-ed-node-main">◀ ◎ ▶</span><span class="hud-ed-node-sub">${sub}</span>`;
      } else if (r.id === 'drift') {
        node.innerHTML += `<span class="hud-ed-node-main">${t('touchDriftMain')}</span><span class="hud-ed-node-sub">${t('touchDriftSub')}</span>`;
      } else if (r.id === 'nitro') {
        node.innerHTML += `<span class="hud-ed-node-main">${t('touchNitroMain')}</span><span class="hud-ed-node-sub">NITRO</span>`;
      } else if (r.id === 'brake') {
        node.innerHTML += `<span class="hud-ed-node-main">${t('touchBrakeMain')}</span><span class="hud-ed-node-sub">${t('touchBrakeSub')}</span>`;
      } else if (r.id === 'gas') {
        node.innerHTML += `<span class="hud-ed-node-main">${t('touchGasMain')}</span><span class="hud-ed-node-sub">${t('touchGasSub')}</span>`;
      } else if (r.id === 'topTools') {
        node.innerHTML += `<span class="hud-ed-node-sub">↺ 视角 🔊 ❚❚</span>`;
      }

      this.bindNodeDrag(node, r.id);
      this.canvasEl.append(node);
    }
  }

  private bindNodeDrag(node: HTMLElement, cid: HudControlId): void {
    node.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.callbacks.onAnyInteract?.();
      this.selectedControl = cid;

      const vp = this.readEditorViewport();
      const globalScale = settingsManager.settings.controls.buttonScale;
      const curRect = placementToRect(cid, this.draftProfile.controls[cid], vp, globalScale);
      this.dragState = {
        cid,
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        origLeft: curRect.left,
        origTop: curRect.top,
        moved: false,
        beforeDrag: cloneLayoutProfile(this.draftProfile),
      };
      try {
        node.setPointerCapture(e.pointerId);
      } catch {
        // Ignore synthetic pointer events
      }
      this.renderCanvas();
      this.renderInspector();
    });

    node.addEventListener('pointermove', (e) => {
      if (!this.dragState || this.dragState.pointerId !== e.pointerId || this.dragState.cid !== cid) return;
      e.preventDefault();
      const dx = e.clientX - this.dragState.startX;
      const dy = e.clientY - this.dragState.startY;
      if (!this.dragState.moved && Math.hypot(dx, dy) < 3) return;
      this.dragState.moved = true;

      const vp = this.readEditorViewport();
      const globalScale = settingsManager.settings.controls.buttonScale;
      const prev = this.draftProfile.controls[cid];
      let nextLeft = this.dragState.origLeft + dx;
      let nextTop = this.dragState.origTop + dy;

      if (this.snapGrid) {
        nextLeft = Math.round(nextLeft / GRID_SNAP_PX) * GRID_SNAP_PX;
        nextTop = Math.round(nextTop / GRID_SNAP_PX) * GRID_SNAP_PX;
      }

      // Smart center alignment snapping against visible sibling controls & viewport center
      const probeRect = placementToRect(cid, prev, vp, globalScale);
      const myCx = nextLeft + probeRect.width * 0.5;
      const myCy = nextTop + probeRect.height * 0.5;
      const visibleIds = getVisibleControlIds(this.previewSteerMode, this.previewAutoThrottle).filter((id) => id !== cid);
      let snappedX: number | null = null;
      let snappedY: number | null = null;

      if (Math.abs(myCx - vp.width * 0.5) <= ALIGN_SNAP_PX) {
        nextLeft = vp.width * 0.5 - probeRect.width * 0.5;
        snappedX = vp.width * 0.5;
      }
      if (Math.abs(myCy - vp.height * 0.5) <= ALIGN_SNAP_PX) {
        nextTop = vp.height * 0.5 - probeRect.height * 0.5;
        snappedY = vp.height * 0.5;
      }

      for (const otherId of visibleIds) {
        const oRect = placementToRect(otherId, this.draftProfile.controls[otherId], vp, globalScale);
        if (snappedX === null && Math.abs(myCx - oRect.cx) <= ALIGN_SNAP_PX) {
          nextLeft = oRect.cx - probeRect.width * 0.5;
          snappedX = oRect.cx;
        }
        if (snappedY === null && Math.abs(myCy - oRect.cy) <= ALIGN_SNAP_PX) {
          nextTop = oRect.cy - probeRect.height * 0.5;
          snappedY = oRect.cy;
        }
      }

      this.guideYEl.style.display = snappedX !== null ? 'block' : 'none';
      if (snappedX !== null) this.guideYEl.style.left = `${Math.round(snappedX)}px`;
      this.guideXEl.style.display = snappedY !== null ? 'block' : 'none';
      if (snappedY !== null) this.guideXEl.style.top = `${Math.round(snappedY)}px`;

      this.draftProfile.controls[cid] = rectToPlacement(cid, nextLeft, nextTop, prev, vp, globalScale);
      this.renderCanvas();
    });

    const endDrag = (e: PointerEvent) => {
      if (!this.dragState || this.dragState.pointerId !== e.pointerId || this.dragState.cid !== cid) return;
      const { moved, beforeDrag } = this.dragState;
      this.dragState = null;
      this.hideGuides();
      if (moved) {
        this.commitDraftChange(beforeDrag);
        this.renderTopbar();
        this.renderInspector();
      }
    };
    node.addEventListener('pointerup', endDrag);
    node.addEventListener('pointercancel', endDrag);
    node.addEventListener('lostpointercapture', endDrag);
  }

  private nudgeSelected(dx: number, dy: number): void {
    const cid = this.selectedControl;
    if (!cid) return;
    const before = cloneLayoutProfile(this.draftProfile);
    const vp = this.readEditorViewport();
    const globalScale = settingsManager.settings.controls.buttonScale;
    const prev = this.draftProfile.controls[cid];
    const rect = placementToRect(cid, prev, vp, globalScale);
    this.draftProfile.controls[cid] = rectToPlacement(cid, rect.left + dx, rect.top + dy, prev, vp, globalScale);
    this.commitDraftChange(before);
    this.renderAll();
  }

  private renderInspector(): void {
    const cid = this.selectedControl;
    if (!cid) {
      this.inspectorEl.classList.add('hidden');
      return;
    }
    this.inspectorEl.classList.remove('hidden');

    const vp = this.readEditorViewport();
    const globalScale = settingsManager.settings.controls.buttonScale;
    const p = this.draftProfile.controls[cid];
    const rect = placementToRect(cid, p, vp, globalScale);

    // Dock inspector away from the selected control AND dynamically below topbar so it never overlaps!
    const dockTop = rect.cy >= vp.height * 0.5;
    this.inspectorEl.classList.toggle('dock-top', dockTop);
    if (dockTop) {
      const topbarBottom = Math.round(this.topbarEl.getBoundingClientRect().bottom);
      this.inspectorEl.style.top = `${Math.max(76, topbarBottom + 10)}px`;
    } else {
      this.inspectorEl.style.top = '';
    }

    const isSteer = cid === 'steerButtons';
    this.inspectorEl.innerHTML = `
      <div class="hud-ed-insp-head">
        <div>
          <span class="hud-ed-insp-name">${this.controlLabel(cid)}</span>
          <span class="hud-ed-insp-meta">${p.anchor} · (${rect.left}, ${rect.top}) · ${rect.width}×${rect.height}px</span>
        </div>
        <button type="button" class="hud-ed-btn" id="hud-ed-reset-key">${t('hudEdResetKey')}</button>
      </div>
      <div class="hud-ed-insp-body">
        <div class="hud-ed-nudge-pad" aria-label="Precision Nudge">
          <span></span>
          <button type="button" class="hud-ed-nudge-btn" data-nudge="0,-2">▲</button>
          <span></span>
          <button type="button" class="hud-ed-nudge-btn" data-nudge="-2,0">◀</button>
          <span style="font-size:9px;color:#64748b;">2px</span>
          <button type="button" class="hud-ed-nudge-btn" data-nudge="2,0">▶</button>
          <span></span>
          <button type="button" class="hud-ed-nudge-btn" data-nudge="0,2">▼</button>
          <span></span>
        </div>
        <div class="hud-ed-sliders">
          <div class="hud-ed-slider-item">
            <div class="hud-ed-slider-head"><span>${t('hudEdScale')}</span><span id="hud-ed-val-scale">${Math.round(p.scale * 100)}%</span></div>
            <input id="hud-ed-sl-scale" type="range" min="${Math.round(HUD_MIN_SCALE * 100)}" max="${Math.round(HUD_MAX_SCALE * 100)}" step="5" value="${Math.round(p.scale * 100)}" />
          </div>
          <div class="hud-ed-slider-item">
            <div class="hud-ed-slider-head"><span>${t('hudEdOpacity')}</span><span id="hud-ed-val-opacity">${Math.round(p.opacity * 100)}%</span></div>
            <input id="hud-ed-sl-opacity" type="range" min="${Math.round(HUD_MIN_OPACITY * 100)}" max="${Math.round(HUD_MAX_OPACITY * 100)}" step="5" value="${Math.round(p.opacity * 100)}" />
          </div>
          <div class="hud-ed-slider-item">
            <div class="hud-ed-slider-head"><span>${t('hudEdHitPad')}</span><span id="hud-ed-val-pad">+${p.hitPad}px</span></div>
            <input id="hud-ed-sl-pad" type="range" min="${HUD_MIN_HIT_PAD}" max="${HUD_MAX_HIT_PAD}" step="2" value="${p.hitPad}" />
          </div>
          <div class="hud-ed-slider-item ${isSteer ? '' : 'hidden'}">
            <div class="hud-ed-slider-head"><span>${t('hudEdGap')}</span><span id="hud-ed-val-gap">${p.gapPx ?? 14}px</span></div>
            <input id="hud-ed-sl-gap" type="range" min="${HUD_MIN_STEER_GAP}" max="${HUD_MAX_STEER_GAP}" step="2" value="${p.gapPx ?? 14}" />
          </div>
        </div>
      </div>
    `;

    this.inspectorEl.querySelectorAll<HTMLButtonElement>('[data-nudge]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [dx, dy] = (btn.dataset.nudge ?? '0,0').split(',').map(Number);
        this.nudgeSelected(dx, dy);
      });
    });

    this.inspectorEl.querySelector('#hud-ed-reset-key')?.addEventListener('click', () => {
      const before = cloneLayoutProfile(this.draftProfile);
      const base = getPresetLayout('classic').controls[cid];
      this.draftProfile.controls[cid] = { ...base };
      this.commitDraftChange(before);
      this.renderAll();
    });

    const bindRange = (
      selector: string,
      labelSelector: string,
      fmt: (v: number) => string,
      apply: (v: number) => void
    ) => {
      const el = this.inspectorEl.querySelector<HTMLInputElement>(selector);
      if (!el) return;
      let beforeSlide: HudLayoutProfile | null = null;
      el.addEventListener('pointerdown', () => {
        beforeSlide = cloneLayoutProfile(this.draftProfile);
      });
      el.addEventListener('input', () => {
        const val = Number(el.value);
        const lbl = this.inspectorEl.querySelector(labelSelector);
        if (lbl) lbl.textContent = fmt(val);
        apply(val);
        this.renderCanvas();
      });
      el.addEventListener('change', () => {
        this.commitDraftChange(beforeSlide ?? undefined);
        beforeSlide = null;
        this.renderTopbar();
      });
    };

    bindRange('#hud-ed-sl-scale', '#hud-ed-val-scale', (v) => `${v}%`, (v) => {
      this.draftProfile.controls[cid] = normalizePlacement(
        cid,
        { ...this.draftProfile.controls[cid], scale: v / 100 },
        this.draftProfile.controls[cid]
      );
    });
    bindRange('#hud-ed-sl-opacity', '#hud-ed-val-opacity', (v) => `${v}%`, (v) => {
      this.draftProfile.controls[cid] = normalizePlacement(
        cid,
        { ...this.draftProfile.controls[cid], opacity: v / 100 },
        this.draftProfile.controls[cid]
      );
    });
    bindRange('#hud-ed-sl-pad', '#hud-ed-val-pad', (v) => `+${v}px`, (v) => {
      this.draftProfile.controls[cid] = normalizePlacement(
        cid,
        { ...this.draftProfile.controls[cid], hitPad: v },
        this.draftProfile.controls[cid]
      );
    });
    if (isSteer) {
      bindRange('#hud-ed-sl-gap', '#hud-ed-val-gap', (v) => `${v}px`, (v) => {
        this.draftProfile.controls[cid] = normalizePlacement(
          cid,
          { ...this.draftProfile.controls[cid], gapPx: v },
          this.draftProfile.controls[cid]
        );
      });
    }
  }

  private openSharePopover(): void {
    const code = encodeHudLayoutShareCode(this.draftProfile);
    const isCustom = isCustomSlotId(this.draftConfig.activeId);
    this.sharePopEl.classList.remove('hidden');
    this.sharePopEl.innerHTML = `
      <div class="hud-ed-insp-head">
        <span class="hud-ed-title">🔗 ${t('hudEdShare')}</span>
        <button type="button" class="hud-ed-btn" id="hud-ed-share-close">✕</button>
      </div>
      ${
        isCustom
          ? `<div style="display:flex;align-items:center;gap:6px;">
               <span style="font-size:11px;color:#94a3b8;white-space:nowrap;">${t('hudEdSlotName')}</span>
               <input id="hud-ed-slot-name" class="hud-ed-share-box" maxlength="20" value="${escapeHtml(this.draftProfile.name)}" />
             </div>`
          : ''
      }
      <textarea id="hud-ed-code-out" class="hud-ed-share-box" rows="2" readonly>${code}</textarea>
      <div class="hud-ed-pill-group">
        <button type="button" class="hud-ed-btn primary" id="hud-ed-copy-code">${t('hudEdShareCopy')}</button>
      </div>
      <textarea id="hud-ed-code-in" class="hud-ed-share-box" rows="2" placeholder="${t('hudEdSharePlaceholder')}"></textarea>
      <div class="hud-ed-pill-group" style="justify-content:flex-end;">
        <button type="button" class="hud-ed-btn accent" id="hud-ed-import-code">${t('hudEdShareImport')}</button>
      </div>
    `;

    this.sharePopEl.querySelector('#hud-ed-share-close')?.addEventListener('click', () => {
      this.sharePopEl.classList.add('hidden');
    });

    const nameInput = this.sharePopEl.querySelector<HTMLInputElement>('#hud-ed-slot-name');
    nameInput?.addEventListener('change', () => {
      const before = cloneLayoutProfile(this.draftProfile);
      this.draftProfile.name = sanitizeSlotName(nameInput.value, this.draftProfile.name);
      this.commitDraftChange(before);
      const out = this.sharePopEl.querySelector<HTMLTextAreaElement>('#hud-ed-code-out');
      if (out) out.value = encodeHudLayoutShareCode(this.draftProfile);
      this.renderTopbar();
    });

    this.sharePopEl.querySelector('#hud-ed-copy-code')?.addEventListener('click', async () => {
      const out = this.sharePopEl.querySelector<HTMLTextAreaElement>('#hud-ed-code-out');
      const text = out?.value ?? code;
      try {
        await navigator.clipboard.writeText(text);
        this.callbacks.onNotify?.(t('hudEdShareCopied'));
      } catch {
        out?.focus();
        out?.select();
        this.callbacks.onNotify?.(t('saveSelect'));
      }
    });

    this.sharePopEl.querySelector('#hud-ed-import-code')?.addEventListener('click', () => {
      const input = this.sharePopEl.querySelector<HTMLTextAreaElement>('#hud-ed-code-in');
      const targetSlot: HudCustomSlotId = isCustomSlotId(this.draftConfig.activeId)
        ? this.draftConfig.activeId
        : 'custom_1';
      const decoded = decodeHudLayoutShareCode(input?.value ?? '', targetSlot);
      if (!decoded.ok) {
        this.callbacks.onNotify?.(t('hudEdShareInvalid'));
        return;
      }
      const before = cloneLayoutProfile(this.draftProfile);
      this.draftConfig.activeId = targetSlot;
      this.draftProfile = decoded.profile;
      this.commitDraftChange(before);
      this.sharePopEl.classList.add('hidden');
      this.callbacks.onNotify?.(t('hudEdShareImported'));
      this.renderAll();
    });
  }

  public dispose(): void {
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('orientationchange', this.onResize);
    window.removeEventListener('keydown', this.onKeyDown);
    this.root.remove();
  }
}

export { HUD_CONTROL_IDS };
