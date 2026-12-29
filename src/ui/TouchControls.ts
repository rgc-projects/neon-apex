import { i18n, t } from '../i18n/i18n';
import { nativeBridge } from '../platform/NativeBridge';
import { ControlSettings, settingsManager, SteerMode } from '../settings/SettingsManager';
import {
  createDefaultHudLayoutConfig,
  getVisibleControlIds,
  HudLayoutConfig,
  HudLayoutProfile,
  placementToRect,
  readViewportMetrics,
  resolveActiveHudLayout,
  resolveJoystickZone,
  resolveLayoutRects,
} from '../settings/TouchHudLayout';
import { InputState, RacerHUDTelemetry } from '../types';
import { clamp } from '../utils/math';

interface DeviceOrientationEventIOS extends DeviceOrientationEvent {
  requestPermission?: () => Promise<'granted' | 'denied'>;
}

type RightActionKey = 'drift' | 'nitro' | 'brake' | 'gas';
type SteerButtonKey = 'steerLeft' | 'steerRight';
// Keep raw touch IDs on the hot path; mouse/pen pointer IDs have their own namespace.
type PressId = number | `p:${number}`;

// A single move can report fingers from several pads. Bind by original target,
// not current coordinates, so players can still slide within each pad.
function startedIn(touch: Touch, zone: HTMLElement): boolean {
  return touch.target instanceof Node && zone.contains(touch.target);
}

function findTouch(touches: TouchList, id: number): Touch | undefined {
  for (let i = 0; i < touches.length; i++) {
    if (touches[i].identifier === id) return touches[i];
  }
}

// A WebView can reuse an ID after losing the previous end event. Only retire a
// reused ID on its own start target, not on a simultaneous start on another pad.
function stillHeld(e: TouchEvent, id: PressId): boolean {
  if (typeof id !== 'number') return true;
  if (!findTouch(e.touches, id)) return false;
  return e.type !== 'touchstart' || findTouch(e.changedTouches, id)?.target !== e.target;
}

interface RightPointerState {
  key: RightActionKey;
  downTime: number;
  slid: boolean;
  consumedLatchCancel: boolean;
}

/**
 * Mobile-First Multi-Touch Arcade Controller:
 * - Left-Hand 3 Steering Modes:
 *   1. Dynamic Floating Virtual Analog Joystick (zero-bias touchdown origin + anti-slip follow)
 *   2. Classic Left / Right Steering Buttons with Thumb Slide-Across Switching + Zero-Crossing Counter-Steer Snap
 *   3. DeviceOrientation Gyroscope Tilt Steering (left pad transforms into an Asphalt-style Left-Thumb Drift zone!)
 * - Right-Hand Ergonomic Thumb-Arc Pad:
 *   - Countdown Rev merged directly onto NITRO in Auto-Gas mode (zero thumb travel from Perfect Start into Launch Boost)
 *   - NITRO automatically engages full throttle in Manual Gas mode (never cuts gas when switching thumb)
 *   - Dual-mode NITRO: Quick Tap (<240ms) latches continuous boost (Tap/Brake/Drift cancels) + Long Hold releases cleanly
 *   - Thumb Slide-to-Engage across Drift / Nitro / Brake / Gas without lifting finger
 */
export class TouchControls {
  private readonly container = document.getElementById('touch-controls')!;
  private readonly joystickZone = document.getElementById('touch-joystick-zone')!;
  private readonly joystickBase = document.getElementById('touch-joystick-base')!;
  private readonly joystickStick = document.getElementById('joystick-stick')!;
  private readonly steerLeftVis = document.getElementById('steer-left-vis')!;
  private readonly steerRightVis = document.getElementById('steer-right-vis')!;
  private readonly tiltDriftHint = document.getElementById('touch-tilt-drift-hint')!;
  private readonly steerButtonsWrap = document.getElementById('touch-steer-buttons')!;
  private readonly steerLeftBtn = document.getElementById('touch-steer-left')!;
  private readonly steerRightBtn = document.getElementById('touch-steer-right')!;
  private readonly actionArc = document.getElementById('touch-action-arc')!;
  private readonly driftBtn = document.getElementById('touch-drift')!;
  private readonly nitroBtn = document.getElementById('touch-nitro')!;
  private readonly brakeBtn = document.getElementById('touch-brake')!;
  private readonly gasBtn = document.getElementById('touch-gas')!;
  private readonly autoGasBtn = document.getElementById('btn-hud-autogas')!;
  private readonly tiltBtn = document.getElementById('btn-hud-tilt')!;
  private readonly fullscreenBtn = document.getElementById('btn-hud-fullscreen')!;
  private readonly hudRightTools = document.querySelector<HTMLElement>('.hud-right-tools');
  private readonly gasMainEl = this.gasBtn?.querySelector<HTMLElement>('.tbtn-main') ?? null;
  private readonly nitroMainEl = this.nitroBtn?.querySelector<HTMLElement>('.tbtn-main') ?? null;
  private readonly nitroSubEl = this.nitroBtn?.querySelector<HTMLElement>('.tbtn-sub') ?? null;

  public enabled = false;
  public steerMode: SteerMode = 'joystick';
  public autoThrottle = true;
  public tiltEnabled = false;
  public steerSensitivity = 1.0;
  public hapticsEnabled = true;

  private activeLayoutConfig: HudLayoutConfig = createDefaultHudLayoutConfig();
  private customLayoutOverride: HudLayoutProfile | null = null;
  private activeGlobalScale = 1.0;
  private activeGlobalOpacity = 0.92;
  private activeEdgeInsetPx = 0;
  private readonly activeHitPads: Record<RightActionKey, number> = {
    drift: 34,
    nitro: 34,
    brake: 34,
    gas: 34,
  };

  // Dynamic floating analog joystick state
  private steerTouchId: number | null = null;
  private steerPointerId: number | null = null;
  private joyHomeX = 0;
  private joyHomeY = 0;
  private joyOriginX = 0;
  private joyOriginY = 0;
  private joyMaxRadius = 48;
  private cachedZoneRect: DOMRect | null = null;
  private cachedSteerSplitX: number | null = null;
  private cachedActionRects: Record<RightActionKey, { cx: number; cy: number; radius: number } | null> = {
    drift: null,
    nitro: null,
    brake: null,
    gas: null,
  };
  private rectCacheDirty = true;
  private touchSteerAxis = 0;
  private tiltSteerAxis = 0;
  private buttonSteerAxis = 0;

  // Smart right-hand Nitro tap-to-boost latch & state tracking
  private nitroTapLatched = false;
  private lastIsCountdown = false;
  private lastNitroLocked = false;
  private lastShowGas: boolean | null = null;
  private lastGasLabel = '';
  private lastGasRevPulse = false;
  private lastNitroMainLabel = '';
  private lastNitroSubLabel = '';
  private lastNitroVisualKey = '';
  private lastDriftBtnTier = 0;

  // Pointer slide maps for zero-lift thumb transitions (left steer pad & right action arc)
  private readonly steerPointerMap = new Map<PressId, SteerButtonKey>();
  private readonly rightPointerMap = new Map<PressId, RightPointerState>();

  private readonly activeHold = {
    drift: new Set<PressId>(),
    tiltDrift: new Set<PressId>(),
    nitro: new Set<PressId>(),
    brake: new Set<PressId>(),
    gas: new Set<PressId>(),
    steerLeft: new Set<PressId>(),
    steerRight: new Set<PressId>(),
  };

  private readonly rightButtons: Record<RightActionKey, { el: HTMLElement; vibeMs: number }>;

  private onToggleChange?: (enabled: boolean) => void;
  private onFullscreenChange?: (isFullscreen: boolean) => void;
  private onAnyInteract?: () => void;
  private onStatusMessage?: (msg: string) => void;

  constructor(opts?: {
    onToggleChange?: (enabled: boolean) => void;
    onFullscreenChange?: (isFullscreen: boolean) => void;
    onAnyInteract?: () => void;
    onStatusMessage?: (msg: string) => void;
  }) {
    this.onToggleChange = opts?.onToggleChange;
    this.onFullscreenChange = opts?.onFullscreenChange;
    this.onAnyInteract = opts?.onAnyInteract;
    this.onStatusMessage = opts?.onStatusMessage;

    this.rightButtons = {
      drift: { el: this.driftBtn, vibeMs: 14 },
      nitro: { el: this.nitroBtn, vibeMs: 18 },
      brake: { el: this.brakeBtn, vibeMs: 10 },
      gas: { el: this.gasBtn, vibeMs: 10 },
    };

    const isTouchDevice =
      nativeBridge.isNative ||
      window.matchMedia?.('(pointer: coarse)').matches ||
      'ontouchstart' in window ||
      navigator.maxTouchPoints > 0;
    this.setEnabled(isTouchDevice);

    window.addEventListener(
      'touchstart',
      () => {
        this.onAnyInteract?.();
        if (!this.enabled) {
          this.setEnabled(true);
        }
      },
      { passive: true, once: true }
    );

    window.addEventListener(
      'touchend',
      () => {
        this.onAnyInteract?.();
      },
      { passive: true }
    );

    this.container.addEventListener(
      'gesturestart',
      (e) => e.preventDefault(),
      { passive: false }
    );

    // Block mobile browser / WebView long-press context menus & text-selection translation popups
    // everywhere outside text inputs (e.g. circuit catalog search bar)
    const isEditableTarget = (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable;
    };
    window.addEventListener(
      'contextmenu',
      (e) => {
        if (!isEditableTarget(e.target)) {
          e.preventDefault();
        }
      },
      { passive: false }
    );
    document.addEventListener(
      'selectstart',
      (e) => {
        if (!isEditableTarget(e.target)) {
          e.preventDefault();
        }
      },
      { passive: false }
    );

    // A lift may be dispatched to a different pad, or to an overlay after a pause.
    window.addEventListener('touchstart', this.reconcileTouches, { capture: true, passive: true });
    window.addEventListener('touchend', this.reconcileTouches, { capture: true, passive: true });
    window.addEventListener('touchcancel', this.reconcileTouches, { capture: true, passive: true });
    this.bindVirtualJoystick();
    this.bindSlideSteerButtons();
    this.bindSlideRightActionArc();

    this.autoGasBtn.addEventListener('click', () => {
      this.onAnyInteract?.();
      this.vibrate(10);
      const next = !this.autoThrottle;
      settingsManager.updateControls({ autoThrottle: next });
      this.onStatusMessage?.(next ? t('msgAutoGasOn') : t('msgAutoGasOff'));
    });

    this.tiltBtn.addEventListener('click', () => {
      this.onAnyInteract?.();
      void this.toggleTiltQuickButton();
    });

    this.fullscreenBtn.addEventListener('click', () => {
      this.onAnyInteract?.();
      void this.toggleFullscreen();
    });

    const syncFs = () => this.syncFullscreenUI();
    document.addEventListener('fullscreenchange', syncFs);
    document.addEventListener('webkitfullscreenchange', syncFs);

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.resetAllInputs();
    });
    window.addEventListener('blur', () => this.resetAllInputs());
    window.addEventListener('resize', () => this.applyHudLayout());
    window.addEventListener('orientationchange', () => this.applyHudLayout());

    // Apply initial saved control settings
    this.applySettings(settingsManager.settings.controls, true);
    this.syncFullscreenUI();

    i18n.subscribe(() => {
      this.syncAutoGasUI();
      this.syncTiltUI();
      this.lastGasLabel = '';
      this.lastNitroMainLabel = '';
      this.lastNitroSubLabel = '';
    });
  }

  public applySettings(ctrl: ControlSettings, silent = false): void {
    if (ctrl.steerMode !== this.steerMode || ctrl.autoThrottle !== this.autoThrottle) this.resetAllInputs();
    this.autoThrottle = ctrl.autoThrottle;
    this.steerSensitivity = clamp(ctrl.steerSensitivity, 0.7, 1.4);
    this.hapticsEnabled = ctrl.haptics;
    this.activeGlobalScale = ctrl.buttonScale;
    this.activeGlobalOpacity = ctrl.buttonOpacity;
    this.activeEdgeInsetPx = ctrl.edgeInsetPx ?? 0;
    this.activeLayoutConfig = ctrl.hudLayout;

    // Visual scale & opacity applied smoothly via CSS custom properties
    this.container.style.setProperty('--touch-scale', ctrl.buttonScale.toFixed(2));
    this.container.style.setProperty('--touch-opacity', ctrl.buttonOpacity.toFixed(2));

    if (ctrl.steerMode !== this.steerMode) {
      this.steerMode = ctrl.steerMode;
      if (ctrl.steerMode === 'tilt') {
        void this.enableTiltMode(silent);
      } else {
        this.disableTiltListener();
        if (!silent) {
          this.onStatusMessage?.(
            ctrl.steerMode === 'buttons' ? t('msgSteerButtons') : t('msgSteerJoystick')
          );
        }
      }
    } else if (ctrl.steerMode === 'tilt' && !this.tiltEnabled) {
      void this.enableTiltMode(silent);
    }

    this.syncSteerModeUI();
    this.syncAutoGasUI();
    this.syncTiltUI();
    this.applyHudLayout();
  }

  public setLayoutPreviewOverride(
    profile: HudLayoutProfile | null,
    overrideModes?: { steerMode: SteerMode; autoThrottle: boolean }
  ): void {
    this.resetAllInputs();
    this.customLayoutOverride = profile;
    if (overrideModes) {
      this.autoThrottle = overrideModes.autoThrottle;
      this.steerMode = overrideModes.steerMode;
      if (overrideModes.steerMode === 'tilt') {
        void this.enableTiltMode(true);
      } else {
        this.disableTiltListener();
      }
      this.syncSteerModeUI();
      this.syncAutoGasUI();
      this.syncTiltUI();
    } else if (!profile) {
      this.applySettings(settingsManager.settings.controls, true);
      return;
    }
    this.applyHudLayout();
  }

  private clearCustomInlineStyles(): void {
    this.container.classList.remove('custom-layout');
    document.body.classList.remove('hud-custom-layout');
    this.activeHitPads.drift = 34;
    this.activeHitPads.nitro = 34;
    this.activeHitPads.brake = 34;
    this.activeHitPads.gas = 34;

    const resetEls: HTMLElement[] = [
      this.joystickZone,
      this.joystickBase,
      this.steerButtonsWrap,
      this.steerLeftBtn,
      this.steerRightBtn,
      this.driftBtn,
      this.nitroBtn,
      this.brakeBtn,
      this.gasBtn,
    ];
    for (const el of resetEls) {
      el.style.left = '';
      el.style.top = '';
      el.style.width = '';
      el.style.height = '';
      el.style.opacity = '';
      el.style.gap = '';
      el.style.removeProperty('--hit-pad');
    }
    if (this.hudRightTools) {
      this.hudRightTools.classList.remove('custom-placed');
      this.hudRightTools.style.left = '';
      this.hudRightTools.style.right = '';
      this.hudRightTools.style.top = '';
      this.hudRightTools.style.opacity = '';
      this.hudRightTools.style.transform = '';
    }
  }

  public applyHudLayout(): void {
    this.invalidateRectCache();
    const profile = this.customLayoutOverride ?? resolveActiveHudLayout(this.activeLayoutConfig);
    if (!this.enabled) {
      this.clearCustomInlineStyles();
      return;
    }

    this.container.classList.add('custom-layout');
    document.body.classList.add('hud-custom-layout');

    const vp = readViewportMetrics(this.activeEdgeInsetPx);
    const opacityRatio = clamp(this.activeGlobalOpacity / 0.92, 0.5, 1.15);
    const measuredTopTools = this.hudRightTools
      ? { width: this.hudRightTools.offsetWidth || 136, height: this.hudRightTools.offsetHeight || 32 }
      : undefined;
    const visibleIds = getVisibleControlIds(this.steerMode, this.autoThrottle);
    const resolvedMap = new Map(
      resolveLayoutRects(profile, visibleIds, vp, this.activeGlobalScale, measuredTopTools).map((r) => [r.id, r])
    );

    const applyActionBtn = (key: RightActionKey, el: HTMLElement) => {
      const p = profile.controls[key];
      const rect = resolvedMap.get(key) ?? placementToRect(key, p, vp, this.activeGlobalScale);
      el.style.left = `${rect.left}px`;
      el.style.top = `${rect.top}px`;
      el.style.width = `${rect.width}px`;
      el.style.height = `${rect.height}px`;
      el.style.opacity = clamp(p.opacity * opacityRatio, 0.3, 1).toFixed(2);
      el.style.setProperty('--hit-pad', `${p.hitPad}px`);
      this.activeHitPads[key] = p.hitPad;
    };

    applyActionBtn('drift', this.driftBtn);
    applyActionBtn('nitro', this.nitroBtn);
    applyActionBtn('brake', this.brakeBtn);
    applyActionBtn('gas', this.gasBtn);

    // Left steering buttons (with user-tuned gap)
    const steerP = profile.controls.steerButtons;
    const steerRect = resolvedMap.get('steerButtons') ?? placementToRect('steerButtons', steerP, vp, this.activeGlobalScale);
    const scaledGap = Math.max(4, Math.round((steerP.gapPx ?? 14) * steerP.scale * this.activeGlobalScale));
    const singleW = Math.max(48, Math.floor((steerRect.width - scaledGap) / 2));
    this.steerButtonsWrap.style.left = `${steerRect.left}px`;
    this.steerButtonsWrap.style.top = `${steerRect.top}px`;
    this.steerButtonsWrap.style.width = `${singleW * 2 + scaledGap}px`;
    this.steerButtonsWrap.style.height = `${steerRect.height}px`;
    this.steerButtonsWrap.style.gap = `${scaledGap}px`;
    this.steerButtonsWrap.style.opacity = clamp(steerP.opacity * opacityRatio, 0.3, 1).toFixed(2);
    this.steerButtonsWrap.style.setProperty('--hit-pad', `${steerP.hitPad}px`);
    this.steerLeftBtn.style.width = `${singleW}px`;
    this.steerLeftBtn.style.height = `${steerRect.height}px`;
    this.steerRightBtn.style.width = `${singleW}px`;
    this.steerRightBtn.style.height = `${steerRect.height}px`;

    // The idle circle remains at its saved position inside the larger floating start area.
    const joyP = profile.controls.joystick;
    const joyRect = resolvedMap.get('joystick') ?? placementToRect('joystick', joyP, vp, this.activeGlobalScale);
    const { left: zoneLeft, top: zoneTop, width: zoneW, height: zoneH } = resolveJoystickZone(joyRect, vp, this.steerMode);
    this.joystickZone.style.left = `${zoneLeft}px`;
    this.joystickZone.style.top = `${zoneTop}px`;
    this.joystickZone.style.width = `${zoneW}px`;
    this.joystickZone.style.height = `${zoneH}px`;
    this.joystickZone.style.opacity = clamp(joyP.opacity * opacityRatio, 0.3, 1).toFixed(2);
    this.joystickBase.style.left = `${joyRect.left - zoneLeft}px`;
    this.joystickBase.style.top = `${joyRect.top - zoneTop}px`;
    this.joystickBase.style.width = `${joyRect.width}px`;
    this.joystickBase.style.height = `${joyRect.height}px`;

    // Top quick tools bar (pause is always kept accessible and right-anchored to prevent clipping)
    if (this.hudRightTools) {
      const topP = profile.controls.topTools;
      const topRect = resolvedMap.get('topTools') ?? placementToRect('topTools', topP, vp, 1, measuredTopTools);
      this.hudRightTools.classList.add('custom-placed');
      if (topP.anchor === 'TR' || topP.anchor === 'BR') {
        this.hudRightTools.style.left = 'auto';
        this.hudRightTools.style.right = `${Math.max(vp.safeRight + 8, vp.width - (topRect.left + topRect.width))}px`;
      } else {
        this.hudRightTools.style.right = 'auto';
        this.hudRightTools.style.left = `${topRect.left}px`;
      }
      this.hudRightTools.style.top = `${topRect.top}px`;
      this.hudRightTools.style.opacity = clamp(topP.opacity, 0.45, 1).toFixed(2);
      this.hudRightTools.style.transform = topP.scale === 1 ? '' : `scale(${topP.scale.toFixed(2)})`;
    }
  }

  private syncSteerModeUI(): void {
    const showButtons = this.steerMode === 'buttons';
    this.joystickZone.classList.toggle('hidden', showButtons);
    this.steerButtonsWrap.classList.toggle('hidden', !showButtons);
    this.joystickBase.classList.toggle('tilt-active', this.tiltEnabled);
    this.tiltDriftHint.classList.toggle('hidden', !this.tiltEnabled);
  }

  public vibrate(pattern: number | number[]): void {
    if (!this.enabled || !this.hapticsEnabled) return;
    nativeBridge.haptic(pattern);
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    document.body.classList.toggle('touch-mode', enabled);
    this.container.classList.toggle('hidden', !enabled);
    if (!enabled) {
      this.resetAllInputs();
    }
    this.syncSteerModeUI();
    this.syncAutoGasUI();
    this.syncTiltUI();
    this.applyHudLayout();
    this.onToggleChange?.(enabled);
  }

  public toggle(): boolean {
    this.setEnabled(!this.enabled);
    return this.enabled;
  }

  public isFullscreen(): boolean {
    if (nativeBridge.isNative) return true;
    const doc = document as Document & {
      webkitFullscreenElement?: Element;
      mozFullScreenElement?: Element;
      msExitFullscreen?: () => Promise<void>;
      msFullscreenElement?: Element;
    };
    const standalone =
      window.matchMedia?.('(display-mode: fullscreen)').matches ||
      window.matchMedia?.('(display-mode: standalone)').matches ||
      Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
    return Boolean(
      doc.fullscreenElement ||
        doc.webkitFullscreenElement ||
        doc.mozFullScreenElement ||
        doc.msFullscreenElement ||
        standalone
    );
  }

  private syncFullscreenUI(): void {
    const fs = this.isFullscreen();
    this.fullscreenBtn.classList.toggle('active-pill', fs);
    this.fullscreenBtn.innerHTML = fs
      ? '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3v3a2 2 0 0 1-2 2H3m18 0h-3a2 2 0 0 1-2-2V3m0 18v-3a2 2 0 0 1 2-2h3M3 16h3a2 2 0 0 1 2 2v3"/></svg>'
      : '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/></svg>';
    this.onFullscreenChange?.(fs);
  }

  public async toggleFullscreen(): Promise<void> {
    if (nativeBridge.isNative) return;
    const doc = document as Document & {
      webkitFullscreenElement?: Element;
      webkitExitFullscreen?: () => Promise<void>;
      mozCancelFullScreen?: () => Promise<void>;
      msExitFullscreen?: () => Promise<void>;
    };
    const root = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void>;
      mozRequestFullScreen?: () => Promise<void>;
      msRequestFullscreen?: () => Promise<void>;
    };

    const isNativeFs = Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);

    try {
      if (!isNativeFs) {
        if (root.requestFullscreen) {
          await root.requestFullscreen({ navigationUI: 'hide' }).catch(() => root.requestFullscreen());
        } else if (root.webkitRequestFullscreen) {
          await root.webkitRequestFullscreen();
        } else if (root.mozRequestFullScreen) {
          await root.mozRequestFullScreen();
        } else if (root.msRequestFullscreen) {
          await root.msRequestFullscreen();
        } else {
          window.scrollTo(0, 1);
          this.onStatusMessage?.(t('msgIosFsTip'));
          return;
        }
        this.vibrate(14);
        const orient = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
        if (this.enabled && typeof orient?.lock === 'function') {
          orient.lock('landscape').catch(() => {});
        }
      } else {
        if (doc.exitFullscreen) {
          await doc.exitFullscreen();
        } else if (doc.webkitExitFullscreen) {
          await doc.webkitExitFullscreen();
        } else if (doc.mozCancelFullScreen) {
          await doc.mozCancelFullScreen();
        } else if (doc.msExitFullscreen) {
          await doc.msExitFullscreen();
        }
      }
    } catch {
      window.scrollTo(0, 1);
      this.onStatusMessage?.(t('msgBrowserFsTip'));
    } finally {
      this.syncFullscreenUI();
    }
  }

  public resetAllInputs(): void {
    this.steerTouchId = null;
    this.steerPointerId = null;
    this.touchSteerAxis = 0;
    this.tiltSteerAxis = 0;
    this.buttonSteerAxis = 0;
    this.nitroTapLatched = false;
    this.steerPointerMap.clear();
    this.rightPointerMap.clear();

    this.joystickBase.classList.remove('dragging', 'tilt-drifting');
    this.joystickBase.style.transform = 'translate3d(0px, 0px, 0px)';
    this.updateJoystickStickVisual(0, 0, 0);

    this.activeHold.drift.clear();
    this.activeHold.tiltDrift.clear();
    this.activeHold.nitro.clear();
    this.activeHold.brake.clear();
    this.activeHold.gas.clear();
    this.activeHold.steerLeft.clear();
    this.activeHold.steerRight.clear();

    this.driftBtn.classList.remove('pressed');
    this.nitroBtn.classList.remove('pressed', 'latched', 'rev-pulse');
    this.lastNitroVisualKey = '';
    this.brakeBtn.classList.remove('pressed');
    this.gasBtn.classList.remove('pressed');
    this.steerLeftBtn.classList.remove('pressed');
    this.steerRightBtn.classList.remove('pressed');
  }

  private syncAutoGasUI(): void {
    this.autoGasBtn.textContent = this.autoThrottle ? t('hudAutoGas') : t('hudManualGas');
    this.autoGasBtn.classList.toggle('active-pill', this.autoThrottle);
    this.gasBtn.classList.toggle('manual-gas', !this.autoThrottle);
  }

  private syncTiltUI(): void {
    const labelKey =
      this.steerMode === 'buttons'
        ? 'hudSteerButtons'
        : this.steerMode === 'tilt' && this.tiltEnabled
          ? 'hudTiltOn'
          : 'hudSteerJoystick';
    this.tiltBtn.textContent = t(labelKey);
    this.tiltBtn.classList.toggle('active-pill', this.steerMode === 'buttons' || (this.steerMode === 'tilt' && this.tiltEnabled));
    this.joystickBase.classList.toggle('tilt-active', this.tiltEnabled);
    this.tiltDriftHint.classList.toggle('hidden', !this.tiltEnabled);
  }

  private disableTiltListener(): void {
    this.tiltEnabled = false;
    this.tiltSteerAxis = 0;
    this.activeHold.tiltDrift.clear();
    this.joystickBase.classList.remove('tilt-drifting');
    window.removeEventListener('deviceorientation', this.onDeviceOrientation, true);
    this.updateJoystickStickVisual(0, 0, 0);
  }

  private async toggleTiltQuickButton(): Promise<void> {
    if (this.steerMode === 'joystick') {
      settingsManager.updateControls({ steerMode: 'buttons' });
      return;
    }
    if (this.steerMode === 'buttons') {
      const ok = await this.enableTiltMode(false);
      if (ok) {
        this.resetAllInputs();
        this.steerMode = 'tilt';
        settingsManager.updateControls({ steerMode: 'tilt' });
      } else {
        settingsManager.updateControls({ steerMode: 'joystick' });
      }
      return;
    }
    settingsManager.updateControls({ steerMode: 'joystick' });
  }

  private async enableTiltMode(silent: boolean): Promise<boolean> {
    if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) {
      if (!silent) this.onStatusMessage?.(t('msgTiltUnsupported'));
      return false;
    }

    const DOE = window.DeviceOrientationEvent as unknown as DeviceOrientationEventIOS;
    if (typeof DOE.requestPermission === 'function') {
      try {
        const res = await DOE.requestPermission();
        if (res !== 'granted') {
          if (!silent) this.onStatusMessage?.(t('msgTiltDenied'));
          return false;
        }
      } catch {
        if (!silent) this.onStatusMessage?.(t('msgTiltUnavailable'));
        return false;
      }
    }

    this.tiltEnabled = true;
    window.addEventListener('deviceorientation', this.onDeviceOrientation, true);
    if (!silent) {
      this.vibrate(16);
      this.onStatusMessage?.(t('msgTiltOn'));
    }
    this.syncTiltUI();
    return true;
  }

  private onDeviceOrientation = (e: DeviceOrientationEvent): void => {
    if (!this.tiltEnabled) return;
    const rawAngle =
      screen.orientation?.angle ?? (window as unknown as { orientation?: number }).orientation ?? 0;
    const angle = Number.isFinite(rawAngle) ? rawAngle % 360 : 0;

    let tiltDeg = 0;
    if (angle === 90) {
      tiltDeg = Number.isFinite(e.beta) ? (e.beta as number) : 0;
    } else if (angle === 270 || angle === -90) {
      tiltDeg = Number.isFinite(e.beta) ? -(e.beta as number) : 0;
    } else {
      tiltDeg = Number.isFinite(e.gamma) ? (e.gamma as number) : 0;
    }
    if (!Number.isFinite(tiltDeg)) {
      this.tiltSteerAxis = 0;
      return;
    }

    const deadzone = 3.5;
    if (Math.abs(tiltDeg) < deadzone) {
      this.tiltSteerAxis = 0;
    } else {
      const sign = Math.sign(tiltDeg);
      const norm = clamp(((Math.abs(tiltDeg) - deadzone) / 22.5) * this.steerSensitivity, 0, 1);
      const next = sign * Math.pow(norm, 1.15);
      this.tiltSteerAxis = Number.isFinite(next) ? next : 0;
    }

    if (this.steerTouchId === null && this.steerPointerId === null) {
      const r = Math.max(this.joystickBase.offsetWidth * 0.36, 40);
      this.updateJoystickStickVisual(this.tiltSteerAxis * r, 0, this.tiltSteerAxis);
    }
  };

  private invalidateRectCache(): void {
    this.rectCacheDirty = true;
    this.cachedZoneRect = null;
    this.cachedSteerSplitX = null;
    this.cachedActionRects.drift = null;
    this.cachedActionRects.nitro = null;
    this.cachedActionRects.brake = null;
    this.cachedActionRects.gas = null;
  }

  private ensureActionRectCache(): void {
    if (!this.rectCacheDirty) return;
    this.rectCacheDirty = false;
    const keys: RightActionKey[] = ['drift', 'nitro', 'brake', 'gas'];
    for (const key of keys) {
      const el = this.rightButtons[key].el;
      if (el.classList.contains('hidden')) {
        this.cachedActionRects[key] = null;
        continue;
      }
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) {
        this.cachedActionRects[key] = null;
        continue;
      }
      this.cachedActionRects[key] = {
        cx: rect.left + rect.width * 0.5,
        cy: rect.top + rect.height * 0.5,
        radius: Math.max(rect.width, rect.height) * 0.5,
      };
    }
  }

  private beginJoystickAt(clientX: number, clientY: number): void {
    // Stop any return animation before measuring home on a rapid re-touch.
    this.joystickBase.classList.add('dragging');
    this.joystickBase.style.transform = 'translate3d(0px, 0px, 0px)';
    const baseRect = this.joystickBase.getBoundingClientRect();
    this.cachedZoneRect = this.joystickZone.getBoundingClientRect();

    this.joyHomeX = baseRect.left + baseRect.width * 0.5;
    this.joyHomeY = baseRect.top + baseRect.height * 0.5;
    this.joyMaxRadius = Math.max(baseRect.width * 0.38, 44);

    this.joyOriginX = clientX;
    this.joyOriginY = clientY;
    this.touchSteerAxis = 0;

    const shiftX = this.joyOriginX - this.joyHomeX;
    const shiftY = this.joyOriginY - this.joyHomeY;
    this.joystickBase.style.transform = `translate3d(${shiftX.toFixed(1)}px, ${shiftY.toFixed(1)}px, 0px)`;
    this.updateJoystickStickVisual(0, 0, 0);
  }

  private updateJoystickMove(clientX: number, clientY: number): void {
    let dx = clientX - this.joyOriginX;
    let dy = clientY - this.joyOriginY;
    let dist = Math.hypot(dx, dy);
    const maxR = this.joyMaxRadius;

    const followLimit = maxR * 1.35;
    if (dist > followLimit && dist > 0.001) {
      const pull = dist - followLimit;
      const ux = dx / dist;
      const uy = dy / dist;
      const zoneRect = this.cachedZoneRect ?? (this.cachedZoneRect = this.joystickZone.getBoundingClientRect());
      const pad = 26;
      this.joyOriginX = clamp(this.joyOriginX + ux * pull, zoneRect.left + pad, zoneRect.right - pad);
      this.joyOriginY = clamp(this.joyOriginY + uy * pull, zoneRect.top + pad, zoneRect.bottom - pad);

      const shiftX = this.joyOriginX - this.joyHomeX;
      const shiftY = this.joyOriginY - this.joyHomeY;
      this.joystickBase.style.transform = `translate3d(${shiftX.toFixed(1)}px, ${shiftY.toFixed(1)}px, 0px)`;

      dx = clientX - this.joyOriginX;
      dy = clientY - this.joyOriginY;
      dist = Math.hypot(dx, dy);
    }

    let visX = dx;
    let visY = dy;
    if (dist > maxR && dist > 0.001) {
      const scale = maxR / dist;
      visX = dx * scale;
      visY = dy * scale;
    }

    const normX = clamp((dx / maxR) * this.steerSensitivity, -1, 1);
    const absX = Math.abs(normX);
    const deadzone = 0.07;

    if (absX <= deadzone) {
      this.touchSteerAxis = 0;
    } else {
      const sign = Math.sign(normX);
      const tNorm = clamp((absX - deadzone) / (0.9 - deadzone), 0, 1);
      this.touchSteerAxis = sign * Math.pow(tNorm, 1.18);
    }

    this.updateJoystickStickVisual(visX, visY, this.touchSteerAxis);
  }

  private endJoystick(): void {
    this.touchSteerAxis = 0;
    this.joystickBase.classList.remove('dragging');
    this.joystickBase.style.transform = 'translate3d(0px, 0px, 0px)';

    if (this.tiltEnabled) {
      const r = Math.max(this.joystickBase.offsetWidth * 0.36, 40);
      this.updateJoystickStickVisual(this.tiltSteerAxis * r, 0, this.tiltSteerAxis);
    } else {
      this.updateJoystickStickVisual(0, 0, 0);
    }
  }

  private updateJoystickStickVisual(visX: number, visY: number, axis: number): void {
    this.joystickStick.style.transform = `translate3d(${visX.toFixed(1)}px, ${visY.toFixed(1)}px, 0px)`;
    this.joystickStick.classList.toggle('engaged', Math.abs(axis) > 0.07 || Math.hypot(visX, visY) > 6);
    this.steerLeftVis.classList.toggle('active', axis < -0.1);
    this.steerRightVis.classList.toggle('active', axis > 0.1);
  }

  // Only touchstart assigns a pad. The live list is authoritative even if a WebView
  // omits a changed touch; a recovered release or system cancel is never a nitro tap.
  private reconcileTouches = (e: TouchEvent): void => {
    if (this.steerTouchId !== null && !stillHeld(e, this.steerTouchId)) {
      this.steerTouchId = null;
      this.endJoystick();
    }
    for (const id of this.activeHold.tiltDrift) {
      if (!stillHeld(e, id)) this.releaseTiltDrift(id);
    }
    for (const id of this.steerPointerMap.keys()) {
      if (!stillHeld(e, id)) this.releaseSteerKey(id);
    }
    for (const id of this.rightPointerMap.keys()) {
      if (typeof id === 'number' && !stillHeld(e, id)) {
        this.releaseActionKey(id, e.type === 'touchend' && !!findTouch(e.changedTouches, id));
      }
    }
  };

  private releaseTiltDrift(id: PressId): void {
    this.activeHold.tiltDrift.delete(id);
    if (this.activeHold.tiltDrift.size === 0) {
      this.joystickBase.classList.remove('tilt-drifting');
    }
  }

  private releaseSteerKey(id: PressId): void {
    const prev = this.steerPointerMap.get(id);
    if (!prev) return;
    this.steerPointerMap.delete(id);
    this.activeHold[prev].delete(id);
    const prevEl = prev === 'steerLeft' ? this.steerLeftBtn : this.steerRightBtn;
    if (this.activeHold[prev].size === 0) prevEl.classList.remove('pressed');
  }

  private releaseActionKey(id: PressId, allowTap: boolean): void {
    const st = this.rightPointerMap.get(id);
    if (!st) return;
    this.rightPointerMap.delete(id);

    const { key, downTime, slid, consumedLatchCancel } = st;
    this.activeHold[key].delete(id);
    if (this.activeHold[key].size === 0) {
      this.rightButtons[key].el.classList.remove('pressed');
    }

    // Quick Tap (<240ms) on NITRO during active racing latches continuous boost (Asphalt / QQ Speed style!)
    if (
      key === 'nitro' &&
      allowTap &&
      !slid &&
      !consumedLatchCancel &&
      !this.lastIsCountdown &&
      !this.lastNitroLocked
    ) {
      const holdMs = performance.now() - downTime;
      if (holdMs < 240) {
        this.nitroTapLatched = true;
      }
    }
  }

  private bindVirtualJoystick(): void {
    const pressTiltDrift = (id: PressId) => {
      const wasEmpty = this.activeHold.tiltDrift.size === 0;
      this.activeHold.tiltDrift.add(id);
      this.joystickBase.classList.add('tilt-drifting');
      if (wasEmpty) this.vibrate(14);
      if (this.lastNitroLocked) this.nitroTapLatched = false;
    };

    this.joystickZone.addEventListener(
      'touchstart',
      (e) => {
        e.preventDefault();
        this.onAnyInteract?.();
        for (let i = 0; i < e.changedTouches.length; i++) {
          const touch = e.changedTouches[i];
          if (!startedIn(touch, this.joystickZone)) continue;
          if (this.tiltEnabled) {
            pressTiltDrift(touch.identifier);
          } else if (this.steerTouchId === null && this.steerPointerId === null) {
            this.steerTouchId = touch.identifier;
            this.vibrate(8);
            this.beginJoystickAt(touch.clientX, touch.clientY);
          }
        }
      },
      { passive: false }
    );

    this.joystickZone.addEventListener(
      'touchmove',
      (e) => {
        e.preventDefault();
        if (this.steerTouchId === null) return;
        for (let i = 0; i < e.changedTouches.length; i++) {
          const touch = e.changedTouches[i];
          if (touch.identifier === this.steerTouchId) {
            this.updateJoystickMove(touch.clientX, touch.clientY);
            break;
          }
        }
      },
      { passive: false }
    );

    this.joystickZone.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') return;
      e.preventDefault();
      this.onAnyInteract?.();
      try {
        this.joystickZone.setPointerCapture(e.pointerId);
      } catch {
        // Ignore synthetic events
      }
      if (this.tiltEnabled) {
        pressTiltDrift(`p:${e.pointerId}`);
        return;
      }
      if (this.steerTouchId !== null || this.steerPointerId !== null) return;
      this.steerPointerId = e.pointerId;
      this.beginJoystickAt(e.clientX, e.clientY);
    });

    this.joystickZone.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch' || e.pointerId !== this.steerPointerId) return;
      e.preventDefault();
      this.updateJoystickMove(e.clientX, e.clientY);
    });

    const endMouseSteer = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      this.releaseTiltDrift(`p:${e.pointerId}`);
      if (e.pointerId !== this.steerPointerId) return;
      this.steerPointerId = null;
      this.endJoystick();
    };
    this.joystickZone.addEventListener('pointerup', endMouseSteer);
    this.joystickZone.addEventListener('pointercancel', endMouseSteer);
    this.joystickZone.addEventListener('lostpointercapture', endMouseSteer);
  }

  /**
   * Classic Left/Right Steering Buttons with ZERO-LIFT Thumb Slide-Across Switching:
   * Players can smoothly slide their left thumb horizontally from ◀ to ▶ (or ▶ to ◀)
   * across S-curves and drift counter-steers without lifting their finger.
   */
  private bindSlideSteerButtons(): void {
    const setSteerKey = (id: PressId, key: SteerButtonKey) => {
      const prev = this.steerPointerMap.get(id);
      if (prev === key) return;
      if (prev) this.releaseSteerKey(id);
      this.steerPointerMap.set(id, key);
      const wasEmpty = this.activeHold[key].size === 0;
      this.activeHold[key].add(id);
      const nextEl = key === 'steerLeft' ? this.steerLeftBtn : this.steerRightBtn;
      nextEl.classList.add('pressed');
      if (wasEmpty) this.vibrate(8);
    };

    const resolveSteerKeyAtX = (clientX: number): SteerButtonKey => {
      if (this.cachedSteerSplitX === null) {
        const lRect = this.steerLeftBtn.getBoundingClientRect();
        const rRect = this.steerRightBtn.getBoundingClientRect();
        if (lRect.width > 0 && rRect.width > 0) {
          this.cachedSteerSplitX = (lRect.right + rRect.left) * 0.5;
        } else {
          return clientX < (lRect.right + rRect.left) * 0.5 ? 'steerLeft' : 'steerRight';
        }
      }
      return clientX < this.cachedSteerSplitX ? 'steerLeft' : 'steerRight';
    };

    // Bind directly to the entire steering pad wrapper (eliminates dead gap between ◀ and ▶ + outer edge!)
    this.steerButtonsWrap.addEventListener(
      'touchstart',
      (e) => {
        e.preventDefault();
        this.onAnyInteract?.();
        for (let i = 0; i < e.changedTouches.length; i++) {
          const touch = e.changedTouches[i];
          if (!startedIn(touch, this.steerButtonsWrap)) continue;
          setSteerKey(touch.identifier, resolveSteerKeyAtX(touch.clientX));
        }
      },
      { passive: false }
    );

    this.steerButtonsWrap.addEventListener(
      'touchmove',
      (e) => {
        e.preventDefault();
        for (let i = 0; i < e.changedTouches.length; i++) {
          const touch = e.changedTouches[i];
          const id = touch.identifier;
          // Only a steering touchstart may acquire a button; a move can switch sides.
          if (this.steerPointerMap.has(id)) setSteerKey(id, resolveSteerKeyAtX(touch.clientX));
        }
      },
      { passive: false }
    );

    // Mouse / stylus fallback for desktop testing
    this.steerButtonsWrap.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') return;
      e.preventDefault();
      this.onAnyInteract?.();
      setSteerKey(`p:${e.pointerId}`, resolveSteerKeyAtX(e.clientX));
      try {
        this.steerButtonsWrap.setPointerCapture(e.pointerId);
      } catch {
        // Ignore synthetic events
      }
    });

    this.steerButtonsWrap.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch') return;
      const id: PressId = `p:${e.pointerId}`;
      if (this.steerPointerMap.has(id)) {
        setSteerKey(id, resolveSteerKeyAtX(e.clientX));
      }
    });

    const onPtrUp = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      this.releaseSteerKey(`p:${e.pointerId}`);
    };
    this.steerButtonsWrap.addEventListener('pointerup', onPtrUp);
    this.steerButtonsWrap.addEventListener('pointercancel', onPtrUp);
    this.steerButtonsWrap.addEventListener('lostpointercapture', onPtrUp);
  }

  /**
   * Right-Hand Full-Area Ergonomic Thumb-Arc Action Pad with:
   * - Generous nearest-button proximity snapping (+34px forgiveness halo -> ZERO missed edge taps!)
   * - Zero-lift Thumb Slide-to-Engage across DRIFT / NITRO / BRAKE / GAS
   * - Slide only within an active press; reset or cancelled fingers must lift and press again
   * - Dual-mode NITRO: Quick Tap (<240ms) latches continuous boost; Long Hold releases cleanly
   */
  private bindSlideRightActionArc(): void {
    const actionKeys: RightActionKey[] = ['drift', 'nitro', 'brake', 'gas'];

    const resolveActionAt = (clientX: number, clientY: number, slopOverride?: number): RightActionKey | null => {
      this.ensureActionRectCache();
      let bestKey: RightActionKey | null = null;
      let bestDist = Infinity;

      for (const key of actionKeys) {
        const cached = this.cachedActionRects[key];
        if (!cached) continue;
        const dist = Math.hypot(clientX - cached.cx, clientY - cached.cy);
        const slopPx = slopOverride !== undefined ? Math.min(slopOverride, this.activeHitPads[key]) : this.activeHitPads[key];
        if (dist <= cached.radius + slopPx && dist - cached.radius < bestDist) {
          bestDist = dist - cached.radius;
          bestKey = key;
        }
      }
      return bestKey;
    };

    const activateKey = (id: PressId, key: RightActionKey, isSlide: boolean) => {
      const btn = this.rightButtons[key];
      const wasEmpty = this.activeHold[key].size === 0;
      let consumedLatchCancel = false;

      if (key === 'brake') {
        this.nitroTapLatched = false;
      } else if (key === 'drift' && this.lastNitroLocked) {
        this.nitroTapLatched = false;
      } else if (key === 'nitro' && !isSlide && !this.lastIsCountdown && this.nitroTapLatched) {
        // Second tap on Nitro cancels latched continuous boost cleanly
        this.nitroTapLatched = false;
        consumedLatchCancel = true;
      }

      this.activeHold[key].add(id);
      btn.el.classList.add('pressed');
      if (wasEmpty) this.vibrate(btn.vibeMs);

      this.rightPointerMap.set(id, {
        key,
        downTime: performance.now(),
        slid: isSlide,
        consumedLatchCancel,
      });
    };

    const handleSlideMove = (id: PressId, clientX: number, clientY: number) => {
      const st = this.rightPointerMap.get(id);
      if (!st) return;
      // Tighten slide transition threshold so thumb doesn't accidentally misfire adjacent buttons
      const hitKey = resolveActionAt(clientX, clientY, 10);
      if (hitKey && hitKey !== st.key) {
        this.releaseActionKey(id, false);
        activateKey(id, hitKey, true);
      }
    };

    // Single full-area container handler eliminates dead gaps & missed button-rim taps!
    this.actionArc.addEventListener(
      'touchstart',
      (e) => {
        e.preventDefault();
        this.onAnyInteract?.();
        for (let i = 0; i < e.changedTouches.length; i++) {
          const touch = e.changedTouches[i];
          if (!startedIn(touch, this.actionArc)) continue;
          const hit = resolveActionAt(touch.clientX, touch.clientY);
          if (hit) {
            activateKey(touch.identifier, hit, false);
          }
        }
      },
      { passive: false }
    );

    this.actionArc.addEventListener(
      'touchmove',
      (e) => {
        e.preventDefault();
        for (let i = 0; i < e.changedTouches.length; i++) {
          const touch = e.changedTouches[i];
          handleSlideMove(touch.identifier, touch.clientX, touch.clientY);
        }
      },
      { passive: false }
    );

    // Mouse / stylus fallback for desktop testing
    this.actionArc.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') return;
      e.preventDefault();
      this.onAnyInteract?.();
      const hit = resolveActionAt(e.clientX, e.clientY, 24);
      if (!hit) return;
      activateKey(`p:${e.pointerId}`, hit, false);
      try {
        this.actionArc.setPointerCapture(e.pointerId);
      } catch {
        // Ignore synthetic events
      }
    });

    this.actionArc.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch') return;
      handleSlideMove(`p:${e.pointerId}`, e.clientX, e.clientY);
    });

    const onPtrUp = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      this.releaseActionKey(`p:${e.pointerId}`, e.type === 'pointerup');
    };
    this.actionArc.addEventListener('pointerup', onPtrUp);
    this.actionArc.addEventListener('pointercancel', onPtrUp);
    this.actionArc.addEventListener('lostpointercapture', onPtrUp);
  }

  public getInput(isCountdown: boolean): InputState {
    this.lastIsCountdown = isCountdown;
    if (isCountdown) {
      this.nitroTapLatched = false;
    }

    if (!this.enabled) {
      return {
        throttle: false,
        brake: false,
        left: false,
        right: false,
        drift: false,
        nitro: false,
        steerAxis: 0,
      };
    }

    const brake = this.activeHold.brake.size > 0;
    const manualGas = this.activeHold.gas.size > 0;
    const nitroHeld = this.activeHold.nitro.size > 0;
    const drift = this.activeHold.drift.size > 0 || this.activeHold.tiltDrift.size > 0;

    if (brake || (drift && this.lastNitroLocked)) {
      this.nitroTapLatched = false;
    }

    const nitroActive = isCountdown ? false : nitroHeld || this.nitroTapLatched;

    let steerAxis = 0;
    if (this.steerMode === 'buttons') {
      const leftPressed = this.activeHold.steerLeft.size > 0;
      const rightPressed = this.activeHold.steerRight.size > 0;
      const target = (rightPressed ? 1 : 0) - (leftPressed ? 1 : 0);
      const step = 0.26 * this.steerSensitivity;
      if (target === 0) {
        this.buttonSteerAxis *= 0.52;
        if (Math.abs(this.buttonSteerAxis) < 0.04) this.buttonSteerAxis = 0;
      } else {
        // Instant zero-crossing snap when counter-steering / switching direction across S-bends!
        if (this.buttonSteerAxis !== 0 && Math.sign(this.buttonSteerAxis) !== target) {
          this.buttonSteerAxis = target * Math.min(0.32, step);
        } else {
          this.buttonSteerAxis = clamp(this.buttonSteerAxis + target * step, -1, 1);
        }
      }
      steerAxis = this.buttonSteerAxis;
    } else if (this.tiltEnabled) {
      steerAxis = this.tiltSteerAxis;
    } else {
      const hasTouchSteer = this.steerTouchId !== null || this.steerPointerId !== null;
      steerAxis = hasTouchSteer ? this.touchSteerAxis : 0;
    }

    const safeSteerAxis = Number.isFinite(steerAxis) ? clamp(steerAxis, -1, 1) : 0;

    // Countdown: both GAS and NITRO rev engine (so holding NITRO flows straight into launch boost!)
    // Racing: Auto-Gas stays on unless braking; Manual Gas stays engaged whenever NITRO is firing!
    const throttle = isCountdown
      ? manualGas || nitroHeld
      : this.autoThrottle
        ? !brake
        : manualGas || nitroActive;

    return {
      throttle,
      brake,
      left: false,
      right: false,
      drift,
      nitro: nitroActive,
      steerAxis: safeSteerAxis,
    };
  }

  public updateVisuals(telemetry: RacerHUDTelemetry | null, isCountdown: boolean): void {
    if (!this.enabled) return;
    this.lastIsCountdown = isCountdown;

    // In Auto-Gas mode, countdown revving is merged directly onto the NITRO button (zero thumb travel on GO!).
    // Separate GAS pedal only appears when Manual Gas mode is active.
    const showGas = !this.autoThrottle;
    if (showGas !== this.lastShowGas) {
      this.lastShowGas = showGas;
      this.gasBtn.classList.toggle('hidden', !showGas);
    }
    if (this.gasMainEl) {
      const nextGasLabel = isCountdown ? t('touchRevMain') : t('touchGasMain');
      if (nextGasLabel !== this.lastGasLabel) {
        this.lastGasLabel = nextGasLabel;
        this.gasMainEl.textContent = nextGasLabel;
      }
    }
    const nextGasPulse = isCountdown && showGas;
    if (nextGasPulse !== this.lastGasRevPulse) {
      this.lastGasRevPulse = nextGasPulse;
      this.gasBtn.classList.toggle('rev-pulse', nextGasPulse);
    }

    if (isCountdown) {
      this.nitroTapLatched = false;
      if (this.lastNitroVisualKey !== 'countdown') {
        this.lastNitroVisualKey = 'countdown';
        this.nitroBtn.classList.remove('locked', 'ready', 'super', 'latched');
        this.nitroBtn.classList.add('rev-pulse');
      }
      if (this.nitroMainEl) {
        const revMain = t('touchRevMain');
        if (revMain !== this.lastNitroMainLabel) {
          this.lastNitroMainLabel = revMain;
          this.nitroMainEl.textContent = revMain;
        }
      }
      if (this.nitroSubEl) {
        const revSub = t('touchNitroRevSub');
        if (revSub !== this.lastNitroSubLabel) {
          this.lastNitroSubLabel = revSub;
          this.nitroSubEl.textContent = revSub;
        }
      }
      return;
    }

    if (this.nitroMainEl) {
      const nitroMain = t('touchNitroMain');
      if (nitroMain !== this.lastNitroMainLabel) {
        this.lastNitroMainLabel = nitroMain;
        this.nitroMainEl.textContent = nitroMain;
      }
    }

    if (!telemetry) {
      if (this.lastNitroVisualKey === 'countdown') {
        this.lastNitroVisualKey = '';
        this.nitroBtn.classList.remove('rev-pulse');
      }
      return;
    }

    const locked = telemetry.nitroLockedByDrift;
    this.lastNitroLocked = locked;
    if (locked || telemetry.nitro <= 1) {
      this.nitroTapLatched = false;
    }

    const isInfZone = !locked && telemetry.inHyperZone;
    const superReady = !locked && (isInfZone || telemetry.isSuperNitro || telemetry.nitro >= 82);
    const latched = this.nitroTapLatched && !locked;
    const ready = !locked && telemetry.nitro >= 14 && !superReady && !latched;
    const visualKey = `${locked ? 1 : 0}${latched ? 1 : 0}${ready ? 1 : 0}${superReady ? 1 : 0}`;
    if (visualKey !== this.lastNitroVisualKey) {
      this.lastNitroVisualKey = visualKey;
      this.nitroBtn.classList.remove('rev-pulse');
      this.nitroBtn.classList.toggle('locked', locked);
      this.nitroBtn.classList.toggle('latched', latched);
      this.nitroBtn.classList.toggle('ready', ready);
      this.nitroBtn.classList.toggle('super', superReady);
    }
    if (this.nitroSubEl) {
      const nextSub = locked
        ? t('touchNitroLocked')
        : this.nitroTapLatched
          ? t('touchNitroLatched')
          : isInfZone
            ? t('touchNitroInf')
            : superReady
              ? t('touchNitroSuper')
              : `${Math.round(telemetry.nitro)}%`;
      if (nextSub !== this.lastNitroSubLabel) {
        this.lastNitroSubLabel = nextSub;
        this.nitroSubEl.textContent = nextSub;
      }
    }

    const nextDriftTier = telemetry.isDrifting && telemetry.driftTier > 0 ? telemetry.driftTier : 0;
    if (nextDriftTier !== this.lastDriftBtnTier) {
      if (this.lastDriftBtnTier > 0) {
        this.driftBtn.classList.remove(`tier-${this.lastDriftBtnTier}`);
      }
      if (nextDriftTier > 0) {
        this.driftBtn.classList.add(`tier-${nextDriftTier}`);
      }
      this.lastDriftBtnTier = nextDriftTier;
    }
  }
}
