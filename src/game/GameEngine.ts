import { StudioThumbnailRenderer } from '../vfx/StudioThumbnailRenderer';
import { resolveEffectiveAudioProfile } from '../audio/AudioModStack';
import { performanceManager } from '../progression/PerformanceManager';
import { liveProfile } from '../progression/ProfileRepository';
import type { VehicleMechanicalLoadout } from '../progression/VehicleMechanicalLoadout';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { MipmapBloomPass } from '../render/post/MipmapBloomPass';
import { LookDevOutputPass } from '../render/post/LookDevOutputPass';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';

import { BenchmarkUI } from '../ui/BenchmarkUI';
import { BenchmarkRun, benchmarkFromUrl, nextFrame, type BenchmarkOptions } from '../runtime/BenchmarkRun';
import { AI_PROFILES, CAR_SPECS } from '../config/cars';
import { getCarSignature } from '../config/carSignatures';
import { TRACK_CONFIGS } from '../config/tracks';
import { cosmeticManager } from '../progression/CosmeticManager';
import { calculateAssistBonus, currencyManager, formatCredits } from '../progression/CurrencyManager';
import { getCarShopEntry } from '../progression/CarShop';
import { evaluateCarPerformance } from '../progression/PerformanceCalculator';
import type { CarId, VehicleVisualLoadout } from '../progression/VehicleVisualLoadout';
import { masteryManager } from '../progression/MasteryManager';
import {
  GhostCarVisual,
  GhostPlayer,
  GhostRecorder,
  GhostRecordKey,
  loadGhostRecordingV2,
  saveGhostRecordingV2,
} from '../race/GhostSystem';
import {
  computeCheckpointTs,
  evaluateSectorMedal,
  RaceProgressTracker,
} from '../race/RaceProgress';
import { buildForwardCircuitRoute, getRouteById, getTrackConfigById } from '../race/RaceRoute';
import { GameState, InputState, RaceResults, RaceRouteDef, RacerStanding, RaceSessionPolicy, TrackConfig } from '../types';
import { TrackSpline } from '../track/TrackSpline';
import { createTrackVariant } from '../track/TrackVariant';
import { finishBuild } from '../track/BuildSteps';
import { TriplanarTerrainMaterial } from '../render/terrain/TriplanarTerrainMaterial';
import { buildTrackMeshSteps, TrackBuildResult } from '../track/TrackBuilder';
import { buildScenerySteps, SceneryBuildResult } from '../track/SceneryBuilder';
import { DestructibleProps } from '../vfx/DestructibleProps';
import { ParticleSystem } from '../vfx/ParticleSystem';
import { SkidMarkSystem } from '../vfx/SkidMarkSystem';
import { SpeedLinesOverlay } from '../vfx/SpeedLinesOverlay';
import { ShowroomBackdropMode, ShowroomStage } from '../vfx/ShowroomStage';
import { CarModel } from '../vehicle/CarModel';
import { supercarAssets } from '../vehicle/SupercarLoader';
import { PhysicsEvents, RacerPhysics, resolveMultiCarInteractions } from '../vehicle/CarPhysics';
import { AIDriver } from '../ai/AIDriver';
import { buildMatchedAIGrid } from '../ai/AILoadoutMatcher';
import { CameraController } from '../camera/CameraController';
import { AudioEngine } from '../audio/AudioEngine';
import { getBgmTrackMeta, resolveRaceBgmTrack } from '../audio/BgmPlayer';
import { HUD } from '../ui/HUD';
import { AppShellNav, type ShellPage } from '../ui/AppShellNav';
import { DealershipUI } from '../ui/DealershipUI';
import { GarageUI } from '../ui/GarageUI';
import { MenuUI } from '../ui/MenuUI';
import { ResultsUI } from '../ui/ResultsUI';
import { SettingsUI } from '../ui/SettingsUI';
import { HudLayoutEditor } from '../ui/HudLayoutEditor';
import { TouchControls } from '../ui/TouchControls';
import { i18n, t } from '../i18n/i18n';
import { nativeBridge } from '../platform/NativeBridge';
import { computeAssistMask, CURRENT_RULESET, recordsManager } from '../records/RecordsManager';
import {
  AIDifficulty,
  buildPresetGraphics,
  drawDistanceToFar,
  getHardwareCapabilities,
  GraphicsSettings,
  isEntryCompatibilityActive,
  isMobileDevice,
  settingsManager,
  SteeringAssistMode,
  SteerMode,
} from '../settings/SettingsManager';
import type { HudLayoutProfile } from '../settings/TouchHudLayout';
import { clamp, damp, formatTime } from '../utils/math';
import { disposeRoadTextures, releaseRoadTextureBuffers } from '../render/road/RoadSurfaceMaterial';
import { disposeCityAtlases, releaseCityAtlasBuffers } from '../render/city/InteriorAtlas';
import { getTrackLighting, isDaytimeTrack, WorldLighting } from '../render/lighting/WorldLighting';
import {
  computeUserExposure,
  resolveBloomSettings,
  resolveLightingRegime,
  resolveLookProfile,
  resolveShowroomBloomSettings,
} from '../render/lighting/PhotometryResolver';
import {
  getTrackTrafficSide,
  resetHeadlightSmoothing,
  resetSharedHeadlightUniforms,
  updateSharedHeadlightUniforms,
} from '../render/lighting/HeadlightProjection';
import { VehicleLightingController } from '../render/lighting/VehicleLighting';
import { SunShadowController } from '../render/lighting/SunShadowController';
import { FramePacer } from '../runtime/FramePacer';
import { RaceFeedbackBus } from '../runtime/RaceFeedbackBus';
import { RuntimeRecovery, type OptionalSubsystem } from '../runtime/RuntimeRecovery';
import { frameDiagnostics } from '../runtime/FrameDiagnostics';

const OFFICIAL: Readonly<RaceSessionPolicy> = Object.freeze({
  mode: 'official', recordEligible: true, progressionEligible: true, ghostWriteEligible: true,
});

interface RouteWorld {
  spline: TrackSpline;
  track: TrackBuildResult;
  scenery: SceneryBuildResult;
  props: DestructibleProps;
}

interface LobbyBuild {
  route: RaceRouteDef;
  frame: number;
  spline?: TrackSpline;
  steps?: Generator<void, RouteWorld>;
  world?: RouteWorld;
}

function disposeWorld(world: RouteWorld): void {
  world.track.dispose();
  world.scenery.dispose();
  world.props.dispose();
}

export class GameEngine {
  private session: Readonly<RaceSessionPolicy> = OFFICIAL;
  private settlementId = '';
  private unsubscribeProfile?: () => void;
  private raceIsStock = true;
  declare private drivePreview?: { route: RaceRouteDef; mech: VehicleMechanicalLoadout; restore?: () => void };
  declare private trialSetup?: VehicleMechanicalLoadout;
  declare private labShowcaseS?: number;
  declare private labFrame?: (dt: number, now: number) => void;
  declare private previewGraphics?: GraphicsSettings;
  declare private testSpec?: (typeof CAR_SPECS)[number];
  declare private practiceDraft?: VehicleVisualLoadout;
  declare private freePracticeActive?: boolean;
  declare private customPracticeCfg?: TrackConfig;
  declare private practiceStartT?: number;
  declare private practiceTimeScale?: number;
  declare private practiceLastInput?: InputState;
  private readonly renderer: THREE.WebGLRenderer;
  private composer: EffectComposer | null = null;
  private renderTarget: THREE.WebGLRenderTarget | null = null;
  private bloomPass: MipmapBloomPass | null = null;
  private outputPass: LookDevOutputPass | null = null;
  private smaaPass: SMAAPass | null = null;
  private useDirectRender = false;
  private lastBloomShowroom = false;
  private lastPipelineKey = '';
  private lastViewportW = 0;
  private lastViewportH = 0;
  private lastViewportDpr = 0;
  private lastDrawDistance: GraphicsSettings['drawDistance'] | null = null;
  private lastParticles: GraphicsSettings['particles'] | null = null;
  private lastLowPreset: boolean | null = null;
  private resizeRafId = 0;
  private pauseRenderDirty = true;

  private readonly scene = new THREE.Scene();
  private readonly cameraController: CameraController;

  private readonly audio = new AudioEngine();
  private readonly speedLines: SpeedLinesOverlay;
  private readonly hud = new HUD();
  private readonly appShell: AppShellNav;
  private readonly menuUI: MenuUI;
  private readonly dealershipUI?: DealershipUI;
  private readonly garageUI?: GarageUI;
  private readonly settingsUI: SettingsUI;
  private readonly hudLayoutEditor: HudLayoutEditor;
  private readonly resultsUI: ResultsUI;
  private readonly touchControls: TouchControls;
  private hudPreviewState: {
    prevTouchEnabled: boolean;
    remainingSec: number;
    timerId: number;
    barEl: HTMLElement;
    timerLabelEl: HTMLElement;
  } | null = null;
  private readonly pauseOverlay = document.getElementById('pause-overlay')!;
  private readonly pauseSettingsBtn = document.getElementById('btn-pause-settings')!;
  private readonly pauseDriftNitroBtn = document.getElementById('btn-pause-drift-nitro')!;
  private readonly pauseOverdriveBtn = document.getElementById('btn-pause-overdrive')!;
  private readonly pauseHyperNitroBtn = document.getElementById('btn-pause-hyper-nitro')!;
  private readonly bootSplashEl = document.getElementById('boot-splash');
  private readonly bootBarFillEl = document.getElementById('boot-bar-fill');
  private readonly bootSubEl = document.getElementById('boot-sub');
  private readonly webglLostEl = document.getElementById('webgl-lost-overlay');
  private readonly webglReloadBtn = document.getElementById('btn-webgl-reload');

  private readonly recovery = new RuntimeRecovery();
  private readonly framePacer = new FramePacer(performance.now());
  private readonly feedbackBus = new RaceFeedbackBus();
  private gpPrevPause = false;
  private gpPrevCam = false;
  private gpNotified = false;
  private nitroTipShownInSession = false;
  private wallHitsThisRace = 0;

  // FPS telemetry monitor
  private fpsFrames = 0;
  private fpsAccumMs = 0;
  private fpsWindowStart = performance.now();

  private state: GameState = 'MENU';
  private benchmark?: BenchmarkRun;
  private benchmarkGraphics?: GraphicsSettings;
  private benchmarkBack?: () => void;
  private pausedFromState: 'RACING' | 'COUNTDOWN' = 'RACING';
  private shellNavigating = false;
  private selectedCarIndex = 0;
  private selectedTrackIndex = 0;
  private selectedRoute: RaceRouteDef = buildForwardCircuitRoute(TRACK_CONFIGS[0]);
  private selectedLaps = TRACK_CONFIGS[0].laps;
  private sectorProgress: RaceProgressTracker | null = null;
  private readonly ghostRecorder = new GhostRecorder();
  private ghostPlayer: GhostPlayer | null = null;
  private ghostVisual: GhostCarVisual | null = null;
  private ghostLoadToken = 0;
  private readonly _ghostPos = new THREE.Vector3();
  private readonly _ghostQuat = new THREE.Quaternion();
  private allowDriftNitro = false; // Default OFF: Nitro is disabled while actively drifting
  private enableStraightOverdrive = false; // Default OFF: opt-in straightaway 2-stage overdrive on mega islands
  private enableHyperNitro = false; // Default OFF: opt-in infinite nitro on mega island straightaways

  // Active Track World Objects
  private spline!: TrackSpline;
  private loadedRouteId = '';
  private pendingRoute?: LobbyBuild;
  private readonly recentWorlds = new Map<string, RouteWorld>();
  private trackBuild: TrackBuildResult | null = null;
  private sceneryBuild: SceneryBuildResult | null = null;
  private destructibles: DestructibleProps | null = null;
  private readonly particles = new ParticleSystem();
  private readonly skidMarks = new SkidMarkSystem();

  // Menu Showroom Objects
  private readonly showcaseGroup = new THREE.Group();
  private readonly studioLightsGroup = new THREE.Group();
  private readonly studioPointLights: THREE.PointLight[] = [];
  private sceneCompiled = false;
  private raceGridCompiled = false;
  private prewarmGeneration = 0;
  private readonly showroomStage: ShowroomStage;
  private garageBackdropPref: ShowroomBackdropMode = 'bay';
  private garageDriveDraft?: { route: RaceRouteDef; visual: VehicleVisualLoadout; mech: VehicleMechanicalLoadout; restore?: () => void };
  private readonly studio: StudioThumbnailRenderer;
  private readonly showcaseCars = new Map<string, CarModel>();
  private showcaseCar: CarModel | null = null;
  private showcaseOrigin = new THREE.Vector3();
  private showcaseRingMesh: THREE.Mesh | null = null;

  // Dynamic Realistic World Lighting
  private readonly worldLighting: WorldLighting;
  private readonly sunShadows: SunShadowController;
  private readonly vehicleLighting = new VehicleLightingController();
  private disposed = false;
  private baseExposure = 1.24;

  // Race Entities
  private racers: RacerPhysics[] = [];
  private aiDrivers: Map<string, AIDriver> = new Map();
  private playerRacer: RacerPhysics | null = null;

  // Timers & Countdown
  private countdownTimer = 0;
  private lastCountdownStage = -1;
  private startRevRpm = 0.18;
  private finishSlowMoTimer = 0;
  private showcaseRevTimer = 0;
  private garageWheelSpin = false;
  private assistTaintedDuringRun = false;
  private raceDifficultySnapshot: AIDifficulty | null = null;
  private raceSteeringAssistSnapshot: SteeringAssistMode | null = null;
  private raceAssistMask = 0;
  private raceArcadeModsEverActive = false;
  private raceSpeedAssistEverActive = false;
  private raceAutoThrottleEverActive = false;
  private overrunPopCooldown = 0;
  private elapsed = 0;
  private lastTime = performance.now();
  private animFrameId = 0;

  // Reusable scratch vectors (zero per-frame GC)
  private readonly _wheelL = new THREE.Vector3();
  private readonly _wheelR = new THREE.Vector3();
  private readonly _exL = new THREE.Vector3();
  private exhaustPreviewTimer = 0;
  private readonly _exR = new THREE.Vector3();
  private readonly _streakPos = new THREE.Vector3();
  private smokeWheelToggle = false;

  // Keyboard Input
  private readonly keys = new Set<string>();
  private readonly input: InputState = {
    throttle: false,
    brake: false,
    left: false,
    right: false,
    drift: false,
    nitro: false,
  };

  constructor() {
    nativeBridge.init();
    i18n.applyDomTranslations();

    const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
    const speedCanvas = document.getElementById('speedlines-canvas') as HTMLCanvasElement;

    const initW = Math.round(window.visualViewport?.width ?? window.innerWidth);
    const initH = Math.round(window.visualViewport?.height ?? window.innerHeight);

    const hwCaps = getHardwareCapabilities();
    const entryCompatAtBoot = isEntryCompatibilityActive(settingsManager.settings.graphics);
    document.body.classList.toggle('entry-mobile', hwCaps.entryMobile);

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: !entryCompatAtBoot,
      powerPreference: 'high-performance',
    });
    this.renderer.shadowMap.enabled = !entryCompatAtBoot;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.debug.checkShaderErrors = !import.meta.env.PROD;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = this.baseExposure;

    // Cache one-time hardware/WebView/MSAA telemetry for offline diagnostics (zero per-frame GL queries)
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
    const wvMatch = /Chrome\/(\d+)/i.exec(ua);
    let fbSamples = 0;
    try {
      const gl = this.renderer.getContext();
      if (gl && 'SAMPLES' in gl) {
        fbSamples = Number(gl.getParameter(gl.SAMPLES) || 0);
      }
    } catch {
      fbSamples = 0;
    }
    frameDiagnostics.setEnvironment({
      version: '2.5.8',
      userAgent: ua,
      renderer: hwCaps.renderer,
      webviewMajor: wvMatch ? wvMatch[1] : '',
      samples: fbSamples,
      preset: settingsManager.settings.graphics.qualityPreset,
      entryCompat: entryCompatAtBoot,
    });
    (window as Window & { __NEON_APEX_DIAG__?: () => string }).__NEON_APEX_DIAG__ = () =>
      frameDiagnostics.buildSummaryText();

    // Release the old context's disposal listeners before Three rebuilds its GL caches.
    let lostMode: ShowroomBackdropMode = 'track';
    let lostExposure = this.baseExposure;
    canvas.addEventListener(
      'webglcontextlost',
      (e) => {
        e.preventDefault();
        if (this.disposed) return;
        this.recovery.onWebGLContextLost();
        this.benchmark?.abort('WebGL context lost');
        frameDiagnostics.recordEvent('webgl_lost', `state=${this.state}`);
        // Reveal recovery UI first before optional cleanup so a disposal failure never hides it.
        this.webglLostEl?.classList.remove('hidden');
        this.pauseOverlay?.classList.add('hidden');
        try {
          this.studio?.setSuspended(true);
        } catch {
          // Ignore suspension errors during context loss
        }
        try {
          this.audio.suspend();
        } catch {
          // Ignore audio errors during context loss
        }
        this.resetDrivingInputs();
        if (this.state === 'RACING' || this.state === 'COUNTDOWN') {
          this.pausedFromState = this.state;
          this.state = 'PAUSED';
          this.pauseRenderDirty = true;
          try {
            this.audio.setEngineActive(false, false);
          } catch {
            // Ignore audio errors during context loss
          }
        }
        try {
          lostMode = this.showroomStage.getMode();
          lostExposure = this.renderer.toneMappingExposure;
        } catch {
          lostMode = 'track';
          lostExposure = this.baseExposure;
        }
        for (const step of [
          () => this.cancelLobbyBuild(),
          () => this.clearRecentWorlds(),
          () => this.clearShowcaseCache(true),
          () => this.studio?.releaseGpuResources(),
          () => this.showroomStage.invalidateEnvCache(),
          () => this.worldLighting.invalidate(),
          () => this.sunShadows.dispose(),
          () => this.disposePipeline(),
          () => releaseRoadTextureBuffers(),
          () => releaseCityAtlasBuffers(),
          () => this.releaseSceneBuffers(),
        ]) {
          try {
            step();
          } catch (cleanupErr) {
            console.warn('[NEON APEX] Context-loss cleanup step failed:', cleanupErr);
          }
        }
      },
      false
    );
    canvas.addEventListener(
      'webglcontextrestored',
      () => {
        if (this.disposed) return;
        this.recovery.beginWebGLRestore();
        frameDiagnostics.recordEvent('webgl_restore_begin');
        try {
          if (this.showcaseCar) this.showcaseCars.set(this.showcaseCar.spec.id, this.showcaseCar);
          this.worldLighting.restore();
          this.applyGraphicsSettings(
            (import.meta.env.DEV ? this.previewGraphics : undefined) ?? settingsManager.settings.graphics,
            true
          );
          this.showroomStage.setMode(lostMode);
          if (this.showroomStage.getMode() === lostMode) this.renderer.toneMappingExposure = lostExposure;
          this.syncVehicleDaylightPaint();
          // Clear contextLost BEFORE precompileScene() while `recovering` still gates the main rAF loop!
          this.recovery.markContextReadyForPrecompile();
          this.sceneCompiled = false;
          this.raceGridCompiled = false;
          this.precompileScene();
          this.renderScene();
          this.recovery.finishWebGLRestore();
          this.scheduleIdleChassisPrewarm();
          if (this.state === 'MENU' && this.loadedRouteId && this.loadedRouteId !== this.selectedRoute.id) {
            this.queueLobbyRoute(this.selectedRoute);
          }
          this.pauseRenderDirty = true;
          const now = performance.now();
          this.lastTime = now;
          this.framePacer.reset(now);
          this.webglLostEl?.classList.add('hidden');
          // Preserve paused state if interrupted mid-race; never auto-resume competitive racing.
          if (this.state === 'PAUSED') {
            this.pauseOverlay.classList.remove('hidden');
          } else if (this.state === 'MENU') {
            this.studio?.setSuspended(false);
          }
          this.audio.resumeIfAllowed();
          frameDiagnostics.recordEvent('webgl_restore_ok');
        } catch (restoreErr) {
          this.recovery.failWebGLRestore();
          this.webglLostEl?.classList.remove('hidden');
          frameDiagnostics.recordEvent('webgl_restore_fail', String(restoreErr));
          console.error('[NEON APEX] WebGL context restoration failed:', restoreErr);
        }
      },
      false
    );
    this.webglReloadBtn?.addEventListener('click', () => {
      window.location.reload();
    });

    this.cameraController = new CameraController(initW / Math.max(initH, 1));

    this.worldLighting = new WorldLighting(this.renderer, this.scene);
    this.sunShadows = new SunShadowController(this.worldLighting.sun);

    this.scene.add(this.particles.group, this.skidMarks.mesh, this.showcaseGroup, this.studioLightsGroup);
    this.buildShowcasePedestal();
    this.showroomStage = new ShowroomStage({
      renderer: this.renderer,
      scene: this.scene,
      hemiLight: this.worldLighting.hemisphere,
      dirKeyLight: this.worldLighting.sun,
      dirRimLight: this.worldLighting.rim,
      studioPointLights: this.studioPointLights,
      showcaseGroup: this.showcaseGroup,
      getTrackWorldGroups: () => ({
        track: this.trackBuild?.group ?? null,
        scenery: this.sceneryBuild?.group ?? null,
        destructibles: this.destructibles?.group ?? null,
      }),
      getBaseExposure: () => this.baseExposure,
      getTrackEnvironment: () => this.worldLighting.environment,
      onModeSettled: () => this.syncVehicleDaylightPaint(),
    });

    // Begin decoding all locally bundled vehicle GLBs offline on startup
    supercarAssets.preloadAll(CAR_SPECS.map((c) => c.modelFile));

    this.speedLines = new SpeedLinesOverlay(speedCanvas, {
      initialQuality: settingsManager.settings.graphics.particles,
      releaseBackingWhenLow: entryCompatAtBoot,
    });

    // Build initial dynamic graphics pipeline & apply saved settings
    this.applyGraphicsSettings(settingsManager.settings.graphics, true);
    this.applyAudioSettings();
    this.audio.setBgmTrack('lobby');

    this.touchControls = new TouchControls({
      onAnyInteract: () => this.audio.unlock(),
      onToggleChange: (enabled) => {
        this.hud.setTouchLabel(enabled);
        this.menuUI?.setTouchEnabled(enabled);
        this.cameraController.setMobileMode(enabled);
      },
      onFullscreenChange: (isFs) => {
        this.menuUI?.setFullscreen(isFs);
      },
      onStatusMessage: (msg) => {
        this.hud.pushCallout(msg, 'cyan');
      },
    });
    this.cameraController.setMobileMode(this.touchControls.enabled);
    this.cameraController.setMode(settingsManager.settings.controls.defaultCamera);
    this.cameraController.setChaseStyle(settingsManager.settings.controls.chaseCameraStyle ?? 'classic');

    // Restore saved preferences (all 3 default to false!)
    try {
      this.allowDriftNitro = localStorage.getItem('neon_apex_allow_drift_nitro') === 'true';
      this.enableStraightOverdrive = localStorage.getItem('neon_apex_enable_straight_overdrive') === 'true';
      this.enableHyperNitro = localStorage.getItem('neon_apex_enable_hyper_nitro') === 'true';
    } catch {
      this.allowDriftNitro = false;
      this.enableStraightOverdrive = false;
      this.enableHyperNitro = false;
    }

    this.unsubscribeProfile = liveProfile?.onRestore(() => this.applyEquippedCosmeticToShowcase());
    this.hudLayoutEditor = new HudLayoutEditor({
      onAnyInteract: () => this.audio.unlock(),
      onNotify: (msg) => this.hud.pushCallout(msg, 'cyan'),
      onTestDrive: (draft, steerMode, autoThrottle) => {
        this.startHudPreviewDrive(draft, steerMode, autoThrottle);
      },
      onSaved: () => {
        this.touchControls.applySettings(settingsManager.settings.controls, true);
      },
    });
    this.settingsUI = new SettingsUI({
      canRunBenchmark: () => this.state === 'MENU' && !this.benchmarkBack,
      onRunBenchmark: () => { void this.startBenchmark(); },
      onAnyInteract: () => this.audio.unlock(),
      onTouchEnabledChange: (enabled) => {
        this.touchControls.setEnabled(enabled);
      },
      getTouchEnabled: () => this.touchControls.enabled,
      onMuteToggle: (muted) => {
        this.audio.setMuted(muted);
        this.hud.setMutedLabel(muted);
        this.menuUI.setMuted(muted);
      },
      getMuted: () => this.audio.muted,
      getBgmTrackTitle: () => {
        const m = getBgmTrackMeta(this.audio.getBgmTrack());
        return i18n.lang === 'en' ? m.titleEn : m.titleZh;
      },
      onNextBgmTrack: () => {
        const nextId = this.audio.nextBgmTrack(this.state !== 'MENU');
        const m = getBgmTrackMeta(nextId);
        this.syncPauseBgmLabel();
        return i18n.lang === 'en' ? m.titleEn : m.titleZh;
      },
      onOpenHudLayoutEditor: (slot) => {
        this.hudLayoutEditor.open(slot);
      },
      onOpenControlsGuide: () => {
        this.menuUI.openControlsGuide();
      },
      onToggleFullscreen: () => {
        void this.touchControls.toggleFullscreen();
      },
      isFullscreen: () => Boolean(document.fullscreenElement),
      onNotify: (msg) => this.hud.pushCallout(msg, 'cyan'),
    });

    // React live whenever any setting changes in SettingsUI or quick toggles
    settingsManager.subscribe((s, section) => {
      if (section === 'graphics' || section === 'all') {
        this.applyGraphicsSettings(s.graphics, false);
      }
      if (section === 'controls' || section === 'all') {
        this.touchControls.applySettings(s.controls, false);
        if (this.playerRacer) {
          this.playerRacer.steeringAssist = s.controls.steeringAssist;
          this.playerRacer.speedAssist = Boolean(s.controls.speedAssist);
          this.playerRacer.nitroIntensity = s.controls.nitroIntensity ?? 'standard';
          if (this.state === 'RACING' || this.state === 'COUNTDOWN' || this.state === 'PAUSED') {
            this.recordRunAssistUsage();
          }
        }
        this.menuUI.setNitroIntensity(s.controls.nitroIntensity ?? 'standard');
        this.cameraController.setMode(s.controls.defaultCamera);
        this.cameraController.setChaseStyle(s.controls.chaseCameraStyle ?? 'classic');
        this.hud.setCameraLabel(this.cameraController.mode);
        if (this.ghostVisual && !(s.controls.showGhost ?? true)) {
          this.ghostVisual.root.visible = false;
        }
      }
      if (section === 'audio' || section === 'all') {
        this.applyAudioSettings();
      }
    });

    // React live when language toggles
    i18n.subscribe(() => {
      this.syncPauseDriftNitroLabel();
      this.syncPauseOverdriveLabel();
      this.syncPauseHyperNitroLabel();
      this.syncPauseBgmLabel();
    });

    // Wire Persistent Global Navigation Shell
    this.appShell = new AppShellNav({
      onNavigate: (page) => this.navigateToShellPage(page),
      onOpenSettings: () => {
        this.audio.unlock();
        this.settingsUI.open('graphics');
      },
    });

    // Wire UI
    this.studio = new StudioThumbnailRenderer(this.renderer, this.scene);
    this.menuUI = new MenuUI({
      studio: this.studio,
      onSelectCar: (idx) => {
        this.audio.unlock();
        this.selectedCarIndex = idx;
        cosmeticManager.setActiveCarId(CAR_SPECS[idx].id);
        this.rebuildShowcaseCar();
        this.garageUI?.syncExternalCarChange();
        this.revSelectedCar();
        this.showcaseRevTimer = 0.44;
        this.showcaseCar?.triggerBackfire(0.32);
      },
      onSelectTrack: (idx) => {
        this.audio.unlock();
        this.selectedTrackIndex = idx;
      },
      onSelectRoute: (route) => {
        this.audio.unlock();
        this.selectedRoute = route;
        this.selectedLaps = route.defaultLaps;
        this.queueLobbyRoute(route);
      },
      onEquipCosmetic: () => {
        this.audio.unlock();
        this.applyEquippedCosmeticToShowcase();
        this.revSelectedCar();
        this.showcaseRevTimer = 0.36;
        this.showcaseCar?.triggerBackfire(0.28);
      },
      onNotify: (msg) => {
        this.hud.pushCallout(msg, 'cyan');
      },
      onSelectLaps: (laps) => {
        this.audio.unlock();
        this.selectedLaps = clamp(Math.round(laps), 1, 3);
      },
      onStartRace: () => {
        this.audio.unlock();
        this.startRace();
      },
      onToggleAudio: () => {
        this.audio.unlock();
        const muted = this.audio.toggleMute();
        this.hud.setMutedLabel(muted);
        return muted;
      },
      onToggleTouch: () => {
        this.audio.unlock();
        return this.touchControls.toggle();
      },
      onToggleFullscreen: () => {
        this.audio.unlock();
        void this.touchControls.toggleFullscreen();
      },
      onToggleDriftNitro: () => {
        this.audio.unlock();
        return this.toggleDriftNitro();
      },
      onToggleOverdrive: () => {
        this.audio.unlock();
        return this.toggleStraightOverdrive();
      },
      onToggleHyperNitro: () => {
        this.audio.unlock();
        return this.toggleHyperNitro();
      },
      onSelectNitroIntensity: (mode) => {
        this.audio.unlock();
        settingsManager.updateControls({ nitroIntensity: mode });
      },
      onOpenSettings: () => {
        this.audio.unlock();
        this.settingsUI.open('graphics');
      },
      onOpenGarage: () => {
        this.navigateToShellPage('customize');
      },
      onOpenDealership: () => {
        this.navigateToShellPage('dealership');
      },
      onSubPageChange: (page) => {
        if (!this.dealershipUI?.isOpen() && !this.garageUI?.isOpen()) {
          this.appShell.setActivePage(page);
          this.frameGarage(false);
        }
      },
      onCarPurchased: () => {
        this.audio.unlock();
        this.revSelectedCar();
        this.showcaseRevTimer = 0.56;
        this.showcaseCar?.triggerBackfire(0.45);
        this.garageUI?.syncExternalCarChange();
        this.appShell.syncDynamicBadges();
      },
      onToggleLang: () => {
        this.audio.unlock();
        i18n.toggleLang();
      },
    });

    this.dealershipUI = new DealershipUI({
      getSelectedCarIndex: () => this.selectedCarIndex,
      onPreviewCar: (idx) => {
        this.audio.unlock();
        this.selectedCarIndex = idx;
        this.rebuildShowcaseCar();
        this.revSelectedCar();
        this.showcaseRevTimer = 0.36;
        this.showcaseCar?.triggerBackfire(0.28);
      },
      onSelectOwnedCarAndClose: (idx) => {
        this.audio.unlock();
        this.selectedCarIndex = idx;
        cosmeticManager.setActiveCarId(CAR_SPECS[idx].id);
        this.menuUI.selectCarExternal(idx);
        this.rebuildShowcaseCar();
        this.garageUI?.syncExternalCarChange();
        this.revSelectedCar();
        this.showcaseRevTimer = 0.44;
        this.showcaseCar?.triggerBackfire(0.32);
      },
      onRequestBuyCar: (carId) => {
        this.audio.unlock();
        this.menuUI.openCarShopModal(carId);
      },
      onOpenGarageForCar: (idx) => {
        this.audio.unlock();
        this.selectedCarIndex = idx;
        cosmeticManager.setActiveCarId(CAR_SPECS[idx].id);
        this.menuUI.selectCarExternal(idx);
        this.rebuildShowcaseCar();
        this.navigateToShellPage('customize');
      },
      onRevPreview: () => {
        this.audio.unlock();
        this.revSelectedCar();
        this.showcaseRevTimer = 0.52;
        this.showcaseCar?.triggerBackfire(0.42);
        if (this.showcaseCar) {
          this.particles.emitCarBackfire(this.showcaseCar, getCarSignature(this.showcaseCar.spec).vfx.backfireHex);
        }
      },
      onTestDrive: (idx) => {
        if (this.state !== 'MENU') return;
        this.audio.unlock();
        this.selectedCarIndex = idx;
        const spec = CAR_SPECS[idx];
        const visual = cosmeticManager.getLoadout(spec.id);
        const mech = performanceManager.getLoadout(spec.id, visual);
        const prevRoute = this.selectedRoute;
        this.dealershipUI?.close(false);
        this.garageDriveDraft = {
          route: prevRoute,
          visual,
          mech,
          restore: () => {
            this.dealershipUI?.open(idx);
          },
        };
        this.startRace({ mode: 'garage-test', recordEligible: false, progressionEligible: false, ghostWriteEligible: false });
        document.body.classList.add('garage-driving');
        const bar = document.createElement('div');
        bar.id = 'garage-drive-bar';
        const button = (id: string, text: string, action: () => void) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.id = id;
          btn.textContent = text;
          btn.addEventListener('click', action);
          bar.append(btn);
        };
        button('drive-back', t('driveBack'), () => this.enterMenu());
        button('drive-nitro', t('driveNitro'), () => { if (this.playerRacer) this.playerRacer.nitro = 100; });
        button('drive-reset', t('driveReset'), () => this.restartRace());
        document.getElementById('app')!.append(bar);
      },
      onOpenChange: (open) => {
        this.menuUI.setVisible(!open && !this.garageUI?.isOpen());
        this.frameGarage(false);
        if (open) {
          this.appShell.setActivePage('dealership');
          this.showroomStage.setMode('bay');
          if (this.showcaseCar) this.showcaseCar.root.rotation.y = 0.35;
        } else if (!this.shellNavigating) {
          if (!this.garageUI?.isOpen()) {
            this.appShell.setActivePage('lobby');
            if (!(import.meta.env.DEV && document.body.classList.contains('devlab-open'))) {
              this.showroomStage.setMode('track');
            }
          }
        }
      },
      onNotify: (msg) => {
        this.hud.pushCallout(msg, 'cyan');
      },
    });

    this.garageUI = new GarageUI({
      studio: this.studio,
      getSelectedCarIndex: () => this.selectedCarIndex,
      onSelectCar: (idx) => {
        this.audio.unlock();
        this.selectedCarIndex = idx;
        cosmeticManager.setActiveCarId(CAR_SPECS[idx].id);
        this.menuUI.selectCarExternal(idx);
        this.rebuildShowcaseCar();
        this.revSelectedCar();
        this.showcaseRevTimer = 0.44;
        this.showcaseCar?.triggerBackfire(0.32);
      },
      onLoadoutChanged: (triggerRev) => {
        this.audio.unlock();
        this.applyEquippedCosmeticToShowcase();
        if (triggerRev) {
          this.revSelectedCar();
          this.showcaseRevTimer = 0.42;
          this.showcaseCar?.triggerBackfire(0.34);
        }
      },
      onPreviewLoadout: (loadout, triggerRev) => {
        this.audio.unlock();
        if (this.showcaseCar) {
          const spec = CAR_SPECS[this.selectedCarIndex];
          const pack = cosmeticManager.getPackById(loadout.packId);
          this.showcaseCar.applyVisualLoadout(loadout, pack);
          this.showcaseCar.setLowQualityMode(settingsManager.settings.graphics.qualityPreset === 'low');
          if (this.showcaseRingMesh) {
            const ringColor = loadout.underglowRgb ?? pack.neonColor ?? spec.neonColor;
            const mat = this.showcaseRingMesh.material as THREE.MeshBasicMaterial;
            mat.color.setHex(ringColor).lerp(new THREE.Color(0xffffff), 0.35).multiplyScalar(1.08);
          }
        }
        if (triggerRev) {
          this.revSelectedCar();
          this.showcaseRevTimer = 0.42;
          this.showcaseCar?.triggerBackfire(0.34);
        }
      },
      onCameraPreset: (preset) => {
        this.cameraController.setMenuCameraPreset(preset);
      },
      onToggleAutoRotate: () => {
        const next = !this.cameraController.isMenuAutoRotate();
        this.cameraController.setMenuAutoRotate(next);
        return next;
      },
      isAutoRotate: () => this.cameraController.isMenuAutoRotate(),
      onToggleWheelSpin: () => {
        this.garageWheelSpin = !this.garageWheelSpin;
        return this.garageWheelSpin;
      },
      isWheelSpinEnabled: () => this.garageWheelSpin,
      onTestDrive: async (visual, mech, restore) => {
        if (this.state !== 'MENU') return;
        this.audio.unlock();
        const track = import.meta.env.DEV
          ? await import('../dev/ProvingGroundTrack').then(m => m.PROVING_GROUND_TRACK).catch(() => null)
          : null;
        if (!this.garageUI?.isOpen() || this.state !== 'MENU') return;
        this.garageUI.suspendForDrive(true);
        if (import.meta.env.DEV) {
          this.drivePreview = { route: this.selectedRoute, mech, restore };
          this.freePracticeActive = true;
          this.practiceStartT = .03;
          this.practiceDraft = visual;
          if (track) {
            this.customPracticeCfg = track;
            this.selectedRoute = buildForwardCircuitRoute(track);
            this.loadRoute(this.selectedRoute);
          }
          this.startRace({ mode: 'lab-test', recordEligible: false, progressionEligible: false, ghostWriteEligible: false });
        } else {
          this.garageDriveDraft = { route: this.selectedRoute, visual, mech, restore };
          this.startRace({ mode: 'garage-test', recordEligible: false, progressionEligible: false, ghostWriteEligible: false });
        }
        document.body.classList.add('garage-driving');
        const bar = document.createElement('div');
        bar.id = 'garage-drive-bar';
        const button = (id: string, text: string, action: () => void) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.id = id;
          btn.textContent = text;
          btn.addEventListener('click', action);
          bar.append(btn);
        };
        button('drive-back', t('driveBack'), () => this.enterMenu());
        button('drive-nitro', t('driveNitro'), () => { if (this.playerRacer) this.playerRacer.nitro = 100; });
        button('drive-reset', t('driveReset'), () => this.restartRace());
        document.getElementById('app')!.append(bar);
      },
      onExhaustPreview: () => {
        if (!this.showcaseCar) return;
        this.revSelectedCar();
        this.exhaustPreviewTimer = 1.25;
        this.showcaseCar.triggerBackfire(1.25);
        this.particles.emitCarBackfire(this.showcaseCar, getCarSignature(this.showcaseCar.spec).vfx.backfireHex);
      },
      onRevPreview: () => {
        this.audio.unlock();
        this.revSelectedCar();
        this.showcaseRevTimer = 0.48;
        this.showcaseCar?.triggerBackfire(0.38);
      },
      getBackdrop: () => this.showroomStage.getMode(),
      onBackdropChange: (mode) => {
        this.garageBackdropPref = mode;
        if (this.garageUI?.isOpen()) {
          this.showroomStage.setMode(mode);
        }
      },
      onOpenChange: (open) => {
        if (!open) {
          this.exhaustPreviewTimer = 0;
          this.particles.clear();
        }
        this.menuUI.setVisible(!open && !this.dealershipUI?.isOpen());
        this.cameraController.setGarageFocus(open);
        this.frameGarage(open);
        if (open) {
          this.appShell.setActivePage('customize');
          this.showroomStage.setMode(this.garageBackdropPref);
          if (this.showcaseCar) this.showcaseCar.root.rotation.y = 0;
        } else if (!this.shellNavigating) {
          if (!this.dealershipUI?.isOpen()) {
            this.appShell.setActivePage('lobby');
            if (!(import.meta.env.DEV && document.body.classList.contains('devlab-open'))) {
              this.showroomStage.setMode('track');
            }
          }
        }
      },
      onRequestBuyCar: (carId) => {
        this.audio.unlock();
        const entry = getCarShopEntry(carId);
        if (currencyManager.getBalance() < entry.price) {
          this.hud.pushCallout(
            t('garageInsufficientCr', { need: formatCredits(entry.price - currencyManager.getBalance()) }),
            'magenta'
          );
          return;
        }
        this.garageUI?.close();
    this.dealershipUI?.close(false);
        this.menuUI.openCarShopModal(carId);
      },
      onAchievementsUnlocked: (list) => {
        for (const a of list) {
          this.hud.pushCallout(
            t('achToastUnlocked', {
              name: i18n.isZh ? a.nameZh : a.nameEn,
              cr: formatCredits(a.rewardCr),
            }),
            'gold'
          );
        }
      },
    });
    this.menuUI.setTouchEnabled(this.touchControls.enabled);
    this.menuUI.setFullscreen(this.touchControls.isFullscreen());
    this.menuUI.setDriftNitroEnabled(this.allowDriftNitro);
    this.menuUI.setOverdriveEnabled(this.enableStraightOverdrive);
    this.menuUI.setHyperNitroEnabled(this.enableHyperNitro);
    this.menuUI.setNitroIntensity(settingsManager.settings.controls.nitroIntensity ?? 'standard');
    this.syncPauseDriftNitroLabel();
    this.syncPauseOverdriveLabel();
    this.syncPauseHyperNitroLabel();
    this.hud.setTouchLabel(this.touchControls.enabled);
    this.hud.setHyperZonesVisible(this.enableHyperNitro);

    this.resultsUI = new ResultsUI({
      onRaceAgain: () => {
        this.audio.unlock();
        this.restartRace();
      },
      onNextTrack: () => {
        this.audio.unlock();
        const nextRouteId = this.menuUI.getNextRouteId(this.selectedRoute.id);
        const nextRoute = getRouteById(nextRouteId) ?? buildForwardCircuitRoute(TRACK_CONFIGS[0]);
        this.selectedRoute = nextRoute;
        const tIdx = TRACK_CONFIGS.findIndex((c) => c.id === nextRoute.trackId);
        this.selectedTrackIndex = tIdx >= 0 ? tIdx : 0;
        this.selectedLaps = nextRoute.defaultLaps;
        this.loadRoute(nextRoute);
        this.menuUI.selectRouteExternal(nextRoute.id);
        this.enterMenu();
      },
      onBackToMenu: () => {
        this.audio.unlock();
        this.enterMenu();
      },
    });

    // HUD & Pause buttons
    this.hud.camBtn.addEventListener('click', () => {
      const m = this.cameraController.toggleMode();
      this.hud.setCameraLabel(m);
    });
    this.hud.audioBtn.addEventListener('click', () => {
      this.audio.unlock();
      const muted = this.audio.toggleMute();
      this.hud.setMutedLabel(muted);
      this.menuUI.setMuted(muted);
    });
    this.hud.pauseBtn.addEventListener('click', () => this.togglePause());
    this.hud.touchBtn.addEventListener('click', () => {
      this.audio.unlock();
      this.touchControls.toggle();
    });
    this.hud.resetBtn.addEventListener('click', () => {
      this.audio.unlock();
      this.resetPlayerToTrack();
    });

    document.getElementById('btn-resume')!.addEventListener('click', () => this.togglePause());
    this.pauseSettingsBtn.addEventListener('click', () => {
      this.audio.unlock();
      this.settingsUI.open('graphics');
    });
    document.getElementById('btn-pause-bgm')?.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.nextBgmTrack(true);
      this.syncPauseBgmLabel();
    });
    this.pauseDriftNitroBtn.addEventListener('click', () => {
      this.audio.unlock();
      const enabled = this.toggleDriftNitro();
      this.menuUI.setDriftNitroEnabled(enabled);
    });
    this.pauseOverdriveBtn.addEventListener('click', () => {
      this.audio.unlock();
      const enabled = this.toggleStraightOverdrive();
      this.menuUI.setOverdriveEnabled(enabled);
    });
    this.pauseHyperNitroBtn.addEventListener('click', () => {
      this.audio.unlock();
      const enabled = this.toggleHyperNitro();
      this.menuUI.setHyperNitroEnabled(enabled);
    });
    document.getElementById('btn-pause-restart')!.addEventListener('click', () => {
      this.pauseOverlay.classList.add('hidden');
      this.restartRace();
    });
    document.getElementById('btn-pause-menu')!.addEventListener('click', () => {
      this.pauseOverlay.classList.add('hidden');
      this.enterMenu();
    });

    // Native Android Back button & Web/Native background auto-pause + audio suspend hooks
    nativeBridge.onBackButton(() => this.handleBackAction());
    nativeBridge.onAppBackground(() => {
      this.handleVisibilityPause();
    });
    nativeBridge.onAppForeground(() => {
      this.lastTime = performance.now();
      this.audio.resumeIfAllowed();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.handleVisibilityPause();
      } else {
        this.lastTime = performance.now();
        this.audio.resumeIfAllowed();
      }
    });

    this.bindInputs();
    this.bindMenuShowroomDrag(canvas);
    // Global first-gesture Web Audio unlock so BGM & SFX wake seamlessly on any click/tap/drag
    const unlockOnce = () => {
      this.audio.unlock();
      window.removeEventListener('pointerdown', unlockOnce, true);
      window.removeEventListener('touchstart', unlockOnce, true);
    };
    window.addEventListener('pointerdown', unlockOnce, { capture: true, passive: true });
    window.addEventListener('touchstart', unlockOnce, { capture: true, passive: true });
    window.addEventListener('resize', this.onResize);
    window.addEventListener('orientationchange', this.onResize);
    window.visualViewport?.addEventListener('resize', this.onResize);
    screen.orientation?.addEventListener?.('change', this.onResize);
    document.addEventListener('fullscreenchange', this.onResize);
    document.addEventListener('webkitfullscreenchange', this.onResize);

    // Start staged 3A boot sequence behind #boot-splash so player NEVER sees raw loading / FOV warp / fallback pop-in
    this.setBootProgress(28, t('bootLoading'));
    this.loadTrack(0);
    this.enterMenu();

    this.lastTime = performance.now();
    this.framePacer.reset(this.lastTime);
    this.fpsWindowStart = this.lastTime;
    this.loop(this.lastTime);

    void this.finishBootSequence();

    // Strict zero-byte production stripping: DEV-only F9 Studio Lab 2.0 dynamically imported inside guard
    if (import.meta.env.DEV) {
      void import('../dev/DevApexLab').then(({ mountDevApexLab, tunedSpec }) =>
        mountDevApexLab({
          closeGarage: () => this.garageUI?.close(),
          onFrame: fn => { this.labFrame = fn; },
          renderFrame: () => {
            if (this.state !== 'MENU' || this.recovery.shouldPauseRenderLoop) throw new Error('Renderer unavailable');
            this.trackBuild?.update(0, this.elapsed);
            this.sceneryBuild?.update(0, this.elapsed, this.cameraController.camera.position);
            this.renderScene();
          },
          getTime: () => this.elapsed,
          setTime: t => { this.elapsed = t; },
          getRoute: () => ({ route: this.selectedRoute, laps: this.selectedLaps }),
          restoreRoute: (route, laps) => {
            if (this.state !== 'MENU') return;
            const hadCustom = Boolean(this.customPracticeCfg);
            this.customPracticeCfg = undefined;
            const changed = hadCustom || route.id !== this.selectedRoute.id;
            this.selectedRoute = route;
            this.selectedLaps = laps;
            this.selectedTrackIndex = TRACK_CONFIGS.findIndex(c => c.id === route.trackId);
            if (changed) this.loadRoute(route);
            this.menuUI.selectRouteExternal(route.id, laps);
          },
          renderer: this.renderer,
          scene: this.scene,
          showroomStage: this.showroomStage,
          cameraController: this.cameraController,
          audio: this.audio,
          particles: this.particles,
          speedLines: this.speedLines,
          hemiLight: this.worldLighting.hemisphere,
          dirKeyLight: this.worldLighting.sun,
          dirRimLight: this.worldLighting.rim,
          showcaseGroup: this.showcaseGroup,
          showcaseOrigin: this.showcaseOrigin,
          getState: () => this.state,
          getPreview: () => (this.state === 'MENU' ? this.showcaseCar : null),
          getRacerCount: () => this.racers.length,
          getPlayerRacer: () => this.playerRacer,
          getSpline: () => this.spline ?? null,
          getTrackWorldGroups: () => ({
            track: this.trackBuild?.group ?? null,
            scenery: this.sceneryBuild?.group ?? null,
            destructibles: this.destructibles?.group ?? null,
          }),
          readCalls: () => this.renderer.info.render.calls,
          readTriangles: () => this.renderer.info.render.triangles,
          readMemory: () => ({
            geometries: this.renderer.info.memory.geometries,
            textures: this.renderer.info.memory.textures,
            programs: this.renderer.info.programs?.length ?? 0,
          }),
          getSelectedCarIndex: () => this.selectedCarIndex,
          selectCar: (idx: number) => {
            if (this.state !== 'MENU') return;
            if (this.showcaseCar) this.showcaseCar.root.position.y = 0.24;
            this.selectedCarIndex = idx;
            cosmeticManager.setActiveCarId(CAR_SPECS[idx].id);
            this.menuUI.selectCarExternal(idx);
            this.rebuildShowcaseCar();
            if (this.showcaseCar && this.showroomStage.labRaceRenderParity) this.showcaseCar.root.position.y = 0;
            this.showcaseCar?.setLowQualityMode((this.previewGraphics ?? settingsManager.settings.graphics).qualityPreset === 'low');
            this.garageUI?.syncExternalCarChange();
          },
          rebuildShowcase: () => this.rebuildShowcaseCar(),
          getSelectedTrackIndex: () => this.selectedTrackIndex,
          selectTrack: (trackIdx: number) => {
            if (this.state !== 'MENU') return;
            this.selectedTrackIndex = trackIdx;
            this.loadTrack(trackIdx);
            this.selectedLaps = this.selectedRoute.defaultLaps;
            this.menuUI.selectRouteExternal(this.selectedRoute.id, this.selectedLaps);
            this.cameraController.snapMenuShowcase(this.showcaseOrigin, this.showcaseGroup.quaternion);
            this.sceneryBuild?.update(0, 0, this.cameraController.camera.position);
          },
          getShowcaseDistance: () => this.labShowcaseS,
          restoreShowcaseDistance: distance => {
            this.labShowcaseS = distance;
            this.studioLightsGroup.position.copy(this.showcaseOrigin);
            this.studioLightsGroup.quaternion.copy(this.showcaseGroup.quaternion);
            resetHeadlightSmoothing();
          },
          setLabRaceRenderParity: enabled => {
            this.showroomStage.setLabRaceRenderParity(enabled);
            if (this.showcaseCar) this.showcaseCar.root.position.y = this.showroomStage.labRaceRenderParity ? 0 : 0.24;
            this.syncVehicleDaylightPaint();
            if (this.showroomStage.getMode() === 'track') this.updateShowcaseShadows();
          },
          teleportShowcaseT: (tNorm, keepCamera) => {
            if (this.state !== 'MENU' || !this.spline) return;
            this.labShowcaseS = clamp(tNorm, 0, 1) * this.spline.totalLength;
            this.positionShowcaseOnTrack();
            resetHeadlightSmoothing();
            if (!keepCamera) this.cameraController.snapMenuShowcase(this.showcaseOrigin, this.showcaseGroup.quaternion);
            this.updateShowcaseShadows();
            this.sceneryBuild?.update(0, this.elapsed, this.cameraController.camera.position);
          },
          getGraphics: () => ({ ...(this.previewGraphics ?? settingsManager.settings.graphics) }),
          applyTempGraphics: override => {
            if (this.state !== 'MENU') return;
            this.previewGraphics = { ...override };
            this.applyGraphicsSettings(override, false);
          },
          restoreGraphics: () => {
            this.previewGraphics = undefined;
            this.applyGraphicsSettings(settingsManager.settings.graphics, false);
          },
          getBaseExposure: () => this.baseExposure,
          launchLiveTestDrive: (mul, loadout) => {
            if (this.state !== 'MENU') return;
            this.audio.unlock();
            this.freePracticeActive = false;
            this.practiceTimeScale = 1;
            this.testSpec = tunedSpec(CAR_SPECS[this.selectedCarIndex], mul);
            this.practiceDraft = { ...loadout };
            this.startRace({ mode: 'lab-test', recordEligible: false, progressionEligible: false, ghostWriteEligible: false });
            // Instant 0-countdown launch with non-persistent experimental physics multipliers
            this.countdownTimer = 0.05;
          },
          launchFreePractice: (options) => {
            if (this.state !== 'MENU' && !(this.freePracticeActive && this.state === 'RACING')) return;
            this.audio.unlock();
            this.freePracticeActive = true;
            this.practiceTimeScale = 1;
            this.practiceStartT = clamp(options.startT ?? 0.03, 0, 1);
            if (options.customTrack) {
              this.customPracticeCfg = options.customTrack;
              this.selectedRoute = buildForwardCircuitRoute(options.customTrack);
              this.loadRoute(this.selectedRoute);
            } else if (typeof options.trackIndex === 'number' && TRACK_CONFIGS[options.trackIndex]) {
              this.customPracticeCfg = undefined;
              this.selectedTrackIndex = options.trackIndex;
              this.loadTrack(options.trackIndex);
            } else {
              this.customPracticeCfg = undefined;
            }
            const baseSpec = CAR_SPECS[this.selectedCarIndex];
            this.testSpec = tunedSpec(baseSpec, options.multipliers);
            this.practiceDraft = { ...options.loadout };
            this.trialSetup = options.mech;
            this.startRace({ mode: 'lab-test', recordEligible: false, progressionEligible: false, ghostWriteEligible: false });
          },
          teleportPlayerToT: (tNorm, initialSpeedKmh = 0) => {
            if (!this.freePracticeActive || !this.playerRacer || !this.spline) return;
            this.practiceStartT = clamp(tNorm, 0, 1);
            const s = this.practiceStartT * this.spline.totalLength;
            resetHeadlightSmoothing();
            this.playerRacer.placeAtDistance(this.spline, s, 0);
            this.playerRacer.speed = Math.max(0, initialSpeedKmh / 3.6);
            this.playerRacer.model.setHeadlightBeamFactor(isDaytimeTrack(this.spline.config.theme)
              ? this.vehicleLighting.evaluateCachedTunnelHeadlightFactor(this.playerRacer.frame.t) : 1);
            this.particles.clear();
            this.skidMarks.clear();
            this.cameraController.resetSnap();
            this.cameraController.updateRace(0.016, this.playerRacer, false);
          },
          hotSwapPracticeCar: (carIndex, mul, loadout) => {
            if (!this.freePracticeActive || !this.playerRacer || !this.spline) return;
            const baseSpec = CAR_SPECS[carIndex];
            if (!baseSpec) return;
            const racer = this.playerRacer;
            const raw = tunedSpec(baseSpec, mul);
            this.trialSetup = undefined;
            const mech = performanceManager.getLoadout(raw.id, loadout);
            const nextSpec = evaluateCarPerformance(raw, loadout, mech).effectiveSpec;
            const pack = cosmeticManager.getPackById(loadout.packId);
            const nextModel = new CarModel(nextSpec, undefined, undefined, true);
            nextModel.applyVisualLoadout(loadout, pack);
            nextModel.setDaylightPaint(isDaytimeTrack(this.spline.config.theme));
            nextModel.setLowQualityMode(settingsManager.settings.graphics.qualityPreset === 'low');
            nextModel.setAnalyticalHeadlightsActive(!getHardwareCapabilities().entryMobile);
            nextModel.setHeadlightBeamFactor(
              isDaytimeTrack(this.spline.config.theme)
                ? this.vehicleLighting.evaluateCachedTunnelHeadlightFactor(racer.frame.t)
                : 1
            );
            resetHeadlightSmoothing();
            this.scene.add(nextModel.root);

            // Keep the physics instance, including private brake, yaw, ramp and boost integrators.
            const oldModel = racer.model;
            Object.assign(racer, { spec: nextSpec, model: nextModel, colorHex: nextSpec.neonHex });
            this.selectedCarIndex = carIndex;
            this.testSpec = raw;
            this.practiceDraft = { ...loadout };
            racer.poseRevision = (racer.poseRevision ?? 0) + 1;
            racer.syncWorldTransform(this.spline, 0, false);
            this.scene.remove(oldModel.root);
            oldModel.dispose();
            this.particles.clear();
            this.skidMarks.clear();
            this.precompileScene();
            this.audio.setCarAudioProfile(resolveEffectiveAudioProfile(nextSpec, mech));
          },
          applyLivePracticeSpec: (mul) => {
            if (!this.freePracticeActive || !this.playerRacer) return;
            const base = CAR_SPECS[this.selectedCarIndex];
            const draft = this.practiceDraft ?? cosmeticManager.getLoadout(base.id);
            this.testSpec = tunedSpec(base, mul);
            const mech = this.trialSetup ?? performanceManager.getLoadout(base.id, draft);
            const spec = evaluateCarPerformance(this.testSpec, draft, mech).effectiveSpec;
            Object.assign(this.playerRacer, { spec });
          },
          applyLivePracticeLoadout: (loadout) => {
            if (!this.freePracticeActive || !this.playerRacer) return;
            this.practiceDraft = { ...loadout };
            const pack = cosmeticManager.getPackById(loadout.packId);
            const raw = this.testSpec ?? CAR_SPECS[this.selectedCarIndex];
            const mech = this.trialSetup ?? performanceManager.getLoadout(raw.id, loadout);
            const spec = evaluateCarPerformance(raw, loadout, mech).effectiveSpec;
            Object.assign(this.playerRacer, { spec });
            this.playerRacer.model.applyVisualLoadout(loadout, pack);
            this.playerRacer.model.setLowQualityMode(settingsManager.settings.graphics.qualityPreset === 'low');
          },
          setPracticeTimeScale: (scale) => {
            this.practiceTimeScale = clamp(scale, 0, 2);
          },
          getPracticeTimeScale: () => this.practiceTimeScale ?? 1,
          refillPracticeNitro: () => {
            if (this.playerRacer) this.playerRacer.nitro = 100;
          },
          getPracticeSteeringAssist: () => this.playerRacer?.steeringAssist ?? settingsManager.settings.controls.steeringAssist,
          setPracticeSteeringAssist: (mode) => {
            if (this.playerRacer) this.playerRacer.steeringAssist = mode;
          },
          getLastPlayerInput: () => this.practiceLastInput ?? { throttle: false, brake: false, left: false, right: false, drift: false, nitro: false },
          returnToShowcase: () => {
            this.enterMenu();
          },
        })
      );
    }
  }

  private setBootProgress(pct: number, label: string): void {
    if (this.bootBarFillEl) {
      this.bootBarFillEl.style.width = `${clamp(pct, 6, 100)}%`;
    }
    if (this.bootSubEl) {
      this.bootSubEl.textContent = label;
    }
  }

  private async finishBootSequence(): Promise<void> {
    const bootStartedAt = performance.now();

    try {
      // 1. Wait for native Android landscape lock to settle (max 420ms) so canvas never stretches from Portrait -> Landscape
      if (nativeBridge.isNative) {
        const waitDeadline = performance.now() + 420;
        while (window.innerWidth < window.innerHeight && performance.now() < waitDeadline) {
          await new Promise((r) => setTimeout(r, 32));
        }
        this.applyGraphicsSettings(settingsManager.settings.graphics, false);
      }

      // 2. Wait for primary showcase supercar GLB to decode offline (safe 3.2s cap so boot can never hang)
      this.setBootProgress(62, t('bootStageModels'));
      const primaryModelFile = CAR_SPECS[this.selectedCarIndex].modelFile;
      await Promise.race([
        supercarAssets.loadModel(primaryModelFile).catch(() => null),
        new Promise((r) => setTimeout(r, 3200)),
      ]);

      // 3. Mount real GLB car, snap camera position + final menu FOV immediately, align sky & precompile shaders
      this.setBootProgress(88, t('bootStageShaders'));
      this.rebuildShowcaseCar();
      this.cameraController.snapMenuShowcase(this.showcaseOrigin, this.showcaseGroup.quaternion);
      this.sceneryBuild?.update(0, 0, this.cameraController.camera.position);
      this.precompileScene();

      // 4. Render 2 real warmed frames behind the curtain so GPU textures/shaders are 100% settled
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          this.cameraController.snapMenuShowcase(this.showcaseOrigin, this.showcaseGroup.quaternion);
          requestAnimationFrame(() => resolve());
        });
      });

      this.setBootProgress(100, t('bootStageReady'));

      // Keep curtain briefly visible (min 380ms total) so transition feels intentional and cinematic
      const elapsedMs = performance.now() - bootStartedAt;
      if (elapsedMs < 380) {
        await new Promise((r) => setTimeout(r, 380 - elapsedMs));
      }
    } catch (err) {
      console.error('[NEON APEX] Boot sequence warning (continuing to lobby):', err);
    } finally {
      (window as Window & { __NEON_APEX_BOOT_READY__?: boolean }).__NEON_APEX_BOOT_READY__ = true;
      if (this.bootSplashEl) {
        this.bootSplashEl.classList.add('fade-out');
        setTimeout(() => this.bootSplashEl?.remove(), 500);
      }
    }

    if (liveProfile && !liveProfile.healthy) {
      this.hud.pushCallout(t('garageSaveFailed'), 'magenta');
    }

    const options = benchmarkFromUrl();
    if (options) void this.startBenchmark(options);

    // Staggered idle pre-warming of remaining chassis geometry caches so first race start is instant
    this.scheduleIdleChassisPrewarm();
  }

  private scheduleIdleChassisPrewarm(): void {
    const generation = ++this.prewarmGeneration;
    let idx = 0;
    const step = (): void => {
      if (this.disposed || generation !== this.prewarmGeneration || idx >= CAR_SPECS.length) return;
      if (this.state !== 'MENU' || this.recovery.shouldPauseRenderLoop) {
        window.setTimeout(step, 500);
        return;
      }
      const spec = CAR_SPECS[idx++];
      if (this.showcaseCars.has(spec.id)) {
        window.setTimeout(step, 30);
        return;
      }
      void supercarAssets
        .loadModel(spec.modelFile)
        .then(() => {
          if (this.disposed || generation !== this.prewarmGeneration) return;
          if (this.state === 'MENU' && !this.recovery.shouldPauseRenderLoop) {
            const car = this.getShowcaseCar(spec);
            if (car !== this.showcaseCar) void this.warmLobbyShaders(car.root).catch(() => undefined);
          } else {
            idx = Math.max(0, idx - 1);
          }
        })
        .catch(() => undefined)
        .finally(() => {
          window.setTimeout(step, 180);
        });
    };
    window.setTimeout(step, 320);
  }

  private handleBackAction(): boolean {
    if (this.benchmarkBack) { this.benchmarkBack(); return true; }
    if (import.meta.env.DEV) {
      const sharing = document.querySelector<HTMLDialogElement>('dialog.share-panel[open]');
      if (sharing) { sharing.close(); return true; }
    }
    if (this.hudPreviewState) {
      this.exitHudPreviewDrive(false);
      return true;
    }
    if (this.hudLayoutEditor.isOpen()) {
      this.hudLayoutEditor.close();
      return true;
    }
    if (import.meta.env.DEV && this.drivePreview) {
      this.enterMenu();
      return true;
    }
    if (this.settingsUI.isOpen()) {
      this.settingsUI.close();
      return true;
    }
    if (this.garageUI?.isOpen()) {
      this.garageUI.close();
      return true;
    }
    if (this.dealershipUI?.isOpen()) {
      if (!this.menuUI.closeOpenModal()) {
        this.dealershipUI.close(true);
      }
      return true;
    }
    if (this.state === 'MENU') {
      return this.menuUI.closeOpenModal();
    }
    if (this.state === 'RACING' || this.state === 'PAUSED') {
      this.togglePause();
      return true;
    }
    if (this.state === 'RESULTS') {
      this.enterMenu();
      return true;
    }
    return false;
  }

  private computeEffectiveDpr(resScale: number): number {
    const rawDpr = window.devicePixelRatio || 1;
    if (resScale <= 0.78) return Math.min(rawDpr, 1.0) * 0.75;
    if (resScale <= 0.9) return Math.min(rawDpr, 1.0) * 0.85;
    if (resScale <= 1.05) return Math.min(rawDpr, 1.25);
    if (resScale <= 1.3) return Math.min(rawDpr, 1.6);
    return Math.min(rawDpr, 2.0);
  }

  private applyAudioSettings(): void {
    const a = settingsManager.settings.audio;
    this.audio.setVolumes(a.masterVolume, a.sfxVolume, a.musicVolume);
  }

  private syncExposure(): void {
    this.renderer.toneMappingExposure = computeUserExposure(
      this.baseExposure,
      settingsManager.settings.graphics.brightness ?? 1.0
    );
  }

  private disposePipeline(): void {
    if (this.composer) {
      for (const pass of this.composer.passes) {
        const disposablePass = pass as { dispose?: () => void };
        disposablePass.dispose?.();
      }
      this.composer.dispose();
      this.composer = null;
      this.renderTarget = null;
    } else if (this.renderTarget) {
      this.renderTarget.dispose();
      this.renderTarget = null;
    }
    this.bloomPass = null;
    this.outputPass = null;
    this.smaaPass = null;
  }

  private releaseSceneBuffers(): void {
    // dispose() detaches stale GL handles, retaining CPU arrays and images for re-upload.
    const resources = new Set<THREE.BufferGeometry | THREE.Material | THREE.Texture>();
    this.scene.traverse(obj => {
      if (obj instanceof THREE.InstancedMesh) obj.dispose();
      if (!(obj instanceof THREE.Mesh || obj instanceof THREE.Line || obj instanceof THREE.Points || obj instanceof THREE.Sprite)) return;
      resources.add(obj.geometry);
      for (const mat of Array.isArray(obj.material) ? obj.material : [obj.material]) {
        if (resources.has(mat)) continue;
        resources.add(mat);
        if (mat instanceof THREE.ShaderMaterial) {
          for (const { value } of Object.values(mat.uniforms)) {
            if (value instanceof THREE.Texture) resources.add(value);
          }
        }
        for (const value of Object.values(mat)) {
          if (value instanceof THREE.Texture) resources.add(value);
        }
      }
    });
    for (const resource of resources) resource.dispose();
  }

  private applyGraphicsSettings(g: GraphicsSettings, forceRebuild: boolean): void {
    const w = Math.max(1, Math.round(window.visualViewport?.width ?? window.innerWidth));
    const h = Math.max(1, Math.round(window.visualViewport?.height ?? window.innerHeight));
    const dpr = this.computeEffectiveDpr(g.resolutionScale);
    const mobile = isMobileDevice();
    const dprChanged = forceRebuild || dpr !== this.lastViewportDpr;
    const sizeChanged = dprChanged || w !== this.lastViewportW || h !== this.lastViewportH;

    this.pauseRenderDirty = true;
    const entryMobile = getHardwareCapabilities().entryMobile;
    const shadows = this.benchmark?.options.shadows ?? (!entryMobile && g.qualityPreset !== 'low');
    this.renderer.shadowMap.enabled = shadows;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.sunShadows.configure(
      shadows && g.qualityPreset === 'low' ? 'medium' : g.qualityPreset,
      !shadows,
      isDaytimeTrack(this.spline?.config.theme ?? 'city')
    );
    if (this.showroomStage.getMode() === 'track') {
      const player = this.playerRacer;
      if (player) this.sunShadows.update(player.worldPos, player.worldForward);
      else this.updateShowcaseShadows();
    } else {
      this.showroomStage.syncShadowFrustum();
    }

    if (this.showroomStage.getMode() === 'track' && !(import.meta.env.DEV && document.body.classList.contains('devlab-open'))) {
      this.syncExposure();
    }

    if (sizeChanged) {
      if (dprChanged) {
        this.renderer.setPixelRatio(dpr);
      }
      this.renderer.setSize(w, h);
      this.cameraController.setAspect(w / Math.max(h, 1));
      this.lastViewportW = w;
      this.lastViewportH = h;
      this.lastViewportDpr = dpr;
    }
    frameDiagnostics.setEnvironment({
      canvasW: Math.round(w * dpr),
      canvasH: Math.round(h * dpr),
      dpr,
      preset: g.qualityPreset,
      entryCompat: isEntryCompatibilityActive(g),
    });

    if (forceRebuild || g.drawDistance !== this.lastDrawDistance) {
      this.cameraController.setDrawDistance(drawDistanceToFar(g.drawDistance));
      this.lastDrawDistance = g.drawDistance;
    }

    this.speedLines.setReleaseBackingWhenLow(isEntryCompatibilityActive(g));

    if (forceRebuild || g.particles !== this.lastParticles) {
      this.particles.setQuality(g.particles);
      this.speedLines.setQuality(g.particles);
      this.lastParticles = g.particles;
    }

    if (sizeChanged) {
      this.speedLines.resize(w, h);
    }

    const isLowPreset = g.qualityPreset === 'low';
    if (forceRebuild || isLowPreset !== this.lastLowPreset) {
      this.showcaseCar?.setLowQualityMode(isLowPreset);
      this.playerRacer?.model.setLowQualityMode(isLowPreset);
      this.lastLowPreset = isLowPreset;
    }

    if (!g.showFps) {
      this.hud.updateFps(60, 16.6, false);
    }

    // Composer supplies device pixels. Keep bloom at the selected fraction of CSS resolution.
    const bloomScale = (g.bloom === 'soft' ? 0.5 : mobile ? 0.65 : 1.0) / dpr;
    const useDirect = g.antiAliasing === 'off' && g.bloom === 'off';
    const pipelineKey = `${useDirect ? 'direct' : 'comp'}:${g.antiAliasing}:${g.bloom}`;

    if (forceRebuild || pipelineKey !== this.lastPipelineKey) {
      this.lastPipelineKey = pipelineKey;
      this.useDirectRender = useDirect;

      this.disposePipeline();

      if (!useDirect) {
        const maxSamples = this.renderer.capabilities.maxSamples || 0;
        const targetSamples =
          g.antiAliasing === 'msaa4_smaa' ? 4 : g.antiAliasing === 'msaa2' ? 2 : 0;
        const msaaSamples = this.renderer.capabilities.isWebGL2
          ? Math.min(maxSamples, targetSamples)
          : 0;

        this.renderTarget = new THREE.WebGLRenderTarget(
          Math.max(1, Math.floor(w * dpr)),
          Math.max(1, Math.floor(h * dpr)),
          {
            type: THREE.HalfFloatType,
            samples: msaaSamples,
          }
        );

        this.composer = new EffectComposer(this.renderer, this.renderTarget);
        this.composer.setPixelRatio(dpr);
        this.composer.setSize(w, h);
        this.composer.addPass(new RenderPass(this.scene, this.cameraController.camera));

        if (g.bloom !== 'off') {
          this.bloomPass = new MipmapBloomPass();
          this.bloomPass.resolutionScale = bloomScale;
          this.bloomPass.radius = g.bloom === 'soft' ? 0.28 : 0.34;
          this.composer.addPass(this.bloomPass);
        }

        this.outputPass = new LookDevOutputPass();
        this.composer.addPass(this.outputPass);

        if (g.antiAliasing === 'smaa' || g.antiAliasing === 'msaa4_smaa') {
          this.smaaPass = new SMAAPass(Math.max(1, Math.floor(w * dpr)), Math.max(1, Math.floor(h * dpr)));
          this.composer.addPass(this.smaaPass);
        }
        this.sceneCompiled = false;
      }
    } else if (this.composer && sizeChanged) {
      if (this.bloomPass) this.bloomPass.resolutionScale = bloomScale;
      if (dprChanged) {
        this.composer.setPixelRatio(dpr);
      }
      this.composer.setSize(w, h);
    }
    this.syncBloom(g);
    this.trackBuild?.setDirectRenderMode?.(this.useDirectRender);
    this.sceneryBuild?.setQualityPreset?.(g.qualityPreset, !!this.renderTarget?.samples);
  }

  private syncBloom(g: GraphicsSettings): void {
    const theme = this.spline?.config.theme ?? 'city';
    const inShowroom = this.showroomStage.getMode() !== 'track';
    this.lastBloomShowroom = inShowroom;
    if (this.bloomPass) {
      const bloom = inShowroom
        ? resolveShowroomBloomSettings(g.bloom)
        : resolveBloomSettings(theme, g.bloom);
      this.bloomPass.threshold = bloom.threshold;
      this.bloomPass.knee = bloom.knee;
      this.bloomPass.strength = bloom.strength;
      this.bloomPass.radius = bloom.radius;
    }
    this.outputPass?.setLookProfile(resolveLookProfile(theme,
      import.meta.env.DEV && this.showroomStage.labRaceRenderParity ? false : this.state === 'MENU' || inShowroom));
  }

  private resetDrivingInputs(): void {
    this.keys.clear();
    this.touchControls?.resetAllInputs();
  }

  private handleVisibilityPause(): void {
    this.audio.suspend();
    if (this.state === 'RACING' || this.state === 'COUNTDOWN') {
      this.togglePause();
    } else {
      this.resetDrivingInputs();
    }
  }

  private precompileScene(): void {
    if (this.recovery.isContextLost) return;
    // Temporarily reveal hidden VFX layers (particles, trails, skidmarks, exhaust flames)
    // without touching Light visibility so first throttle/nitro/drift never stalls on shader compile.
    const hiddenToRestore: THREE.Object3D[] = [];
    const revealHidden = (root: THREE.Object3D | null | undefined): void => {
      if (!root) return;
      root.traverse((obj) => {
        if (obj instanceof THREE.Light) return;
        if (obj.name.toLowerCase().includes('shadow_plane')) return;
        if (!obj.visible) {
          hiddenToRestore.push(obj);
          obj.visible = true;
        }
      });
    };
    revealHidden(this.particles.group);
    revealHidden(this.skidMarks.mesh);
    if (this.racers.length > 0) {
      for (let i = 0; i < this.racers.length; i++) {
        revealHidden(this.racers[i].model.root);
      }
    } else if (this.playerRacer) {
      revealHidden(this.playerRacer.model.root);
    } else if (this.showcaseCar && this.showcaseGroup.visible) {
      revealHidden(this.showcaseCar.root);
    }
    // Warm-compile 1 hidden representative per unique material in scenery (e.g. instanced foliage/cliff kits
    // + customDepthMaterial shadow variants) so first LOD entry never causes a 150ms shader stall mid-drive.
    if (this.sceneryBuild?.group) {
      const seenMats = new Set<THREE.Material>();
      this.sceneryBuild.group.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh) || obj.visible) return;
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        let needsWarm = false;
        for (let i = 0; i < mats.length; i++) {
          if (mats[i] && !seenMats.has(mats[i])) {
            seenMats.add(mats[i]);
            needsWarm = true;
          }
        }
        if (needsWarm) {
          hiddenToRestore.push(obj);
          obj.visible = true;
        }
      });
    }
    const target = this.renderer.getRenderTarget();
    try {
      // RenderPass shades in linear space. Compiling against the canvas instead
      // would warm the ACES/sRGB variant and miss the HDR race programs.
      if (this.composer && !this.useDirectRender) this.renderer.setRenderTarget(this.composer.readBuffer);
      this.renderer.compile(this.scene, this.cameraController.camera);
      this.sceneCompiled = true;
    } catch {
      // Ignore compile failures on restricted drivers
    } finally {
      this.renderer.setRenderTarget(target);
      for (let i = 0; i < hiddenToRestore.length; i++) {
        hiddenToRestore[i].visible = false;
      }
    }
  }

  private syncRealtimeLightingUniforms(): void {
    const camera = this.cameraController.camera;
    const entryMobile = getHardwareCapabilities().entryMobile;
    const onTrack = this.showroomStage.getMode() === 'track' && Boolean(this.spline && this.trackBuild);

    if (entryMobile || !onTrack) {
      resetSharedHeadlightUniforms();
      if (this.showcaseCar) this.vehicleLighting.clearCarUniforms(this.showcaseCar.vehicleLighting);
      for (let i = 0; i < this.racers.length; i++) {
        this.vehicleLighting.clearCarUniforms(this.racers[i].model.vehicleLighting);
      }
      return;
    }

    camera.updateMatrixWorld();
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();

    if (this.racers.length > 0) {
      for (let i = 0; i < this.racers.length; i++) {
        const r = this.racers[i];
        this.vehicleLighting.updateCar(
          r.model.vehicleLighting,
          camera,
          r.worldPos,
          r.frame.t,
          r === this.playerRacer,
          true
        );
      }
      if (this.playerRacer) {
        const pm = this.playerRacer.model;
        const rampH = this.spline.getRampSurface(this.playerRacer.s, this.playerRacer.d).height;
        updateSharedHeadlightUniforms({
          camera,
          chassis: pm.chassis,
          driftYawPivot: pm.driftYawPivot,
          roadUp: this.playerRacer.frame.up,
          headlightFactor: pm.getHeadlightBeamFactor(),
          headlightTintHex: pm.getHeadlightTintHex(),
          halfLampSpacingM: pm.getHeadlightMountHalfWidth(),
          noseForwardZ: pm.getHeadlightNoseZ(),
          mountHeightY: 0.68,
          trafficSide: getTrackTrafficSide(this.spline.config),
          routeTotalLengthM: this.spline.totalLength,
          routeS: this.playerRacer.frame.t * this.spline.totalLength,
          heightAboveRoadM: Math.max(0, this.playerRacer.h - rampH),
          isAirborne: this.playerRacer.isAirborne,
          dt: 1 / 60,
        });
      } else {
        resetSharedHeadlightUniforms();
      }
    } else if (this.showcaseCar) {
      const startOffset =
        import.meta.env.DEV && this.labShowcaseS !== undefined ? this.labShowcaseS :
        this.selectedRoute.kind === 'sector'
          ? this.selectedRoute.startT * this.spline.totalLength + 16
          : 16;
      const tNorm = ((startOffset / Math.max(1, this.spline.totalLength)) % 1 + 1) % 1;
      const startFrame = this.spline.getFrameAtDistance(startOffset);
      if (import.meta.env.DEV && this.labShowcaseS !== undefined) {
        this.showcaseCar.setHeadlightBeamFactor(isDaytimeTrack(this.spline.config.theme)
          ? this.vehicleLighting.evaluateCachedTunnelHeadlightFactor(tNorm) : 1);
      }
      this.vehicleLighting.updateCar(
        this.showcaseCar.vehicleLighting,
        camera,
        this.showcaseOrigin,
        tNorm,
        true,
        true
      );
      updateSharedHeadlightUniforms({
        camera,
        chassis: this.showcaseCar.chassis,
        driftYawPivot: this.showcaseCar.driftYawPivot,
        roadUp: startFrame.up,
        headlightFactor: this.showcaseCar.getHeadlightBeamFactor(),
        headlightTintHex: this.showcaseCar.getHeadlightTintHex(),
        halfLampSpacingM: this.showcaseCar.getHeadlightMountHalfWidth(),
        noseForwardZ: this.showcaseCar.getHeadlightNoseZ(),
        mountHeightY: 0.68,
        trafficSide: getTrackTrafficSide(this.spline.config),
        routeTotalLengthM: this.spline.totalLength,
        routeS: tNorm * this.spline.totalLength,
        heightAboveRoadM: 0,
        isAirborne: false,
        dt: 1 / 60,
      });
    } else {
      resetSharedHeadlightUniforms();
    }
  }

  private renderScene(): void {
    if (this.recovery.isContextLost) return;
    this.syncRealtimeLightingUniforms();
    this.trackBuild?.updateVisibility(this.cameraController.camera);
    this.sceneryBuild?.updateVisibility?.(this.cameraController.camera);
    this.skidMarks.flush();
    if (this.renderer.info.autoReset) {
      this.renderer.info.autoReset = false;
    }
    this.renderer.info.reset();
    if (this.useDirectRender || !this.composer) {
      this.renderer.render(this.scene, this.cameraController.camera);
    } else {
      const inShowroom = this.showroomStage.getMode() !== 'track';
      if (inShowroom !== this.lastBloomShowroom) {
        this.syncBloom(this.benchmarkGraphics ?? settingsManager.settings.graphics);
      }
      this.outputPass?.setLookProfile(
        resolveLookProfile(this.spline?.config.theme ?? 'city',
          import.meta.env.DEV && this.showroomStage.labRaceRenderParity ? false : this.state === 'MENU' || inShowroom)
      );
      this.composer.render();
    }
  }

  private buildShowcasePedestal(): void {
    // Modern GT automotive studio turntable: dark honed basalt platform + brushed aluminum chamfer
    const discGeo = new THREE.CylinderGeometry(3.48, 3.82, 0.24, 48);
    const discMat = new THREE.MeshStandardMaterial({
      color: 0x1b2029,
      metalness: 0.45,
      roughness: 0.36,
    });
    const disc = new THREE.Mesh(discGeo, discMat);
    disc.receiveShadow = true;
    disc.position.y = 0.12;

    const bevelGeo = new THREE.TorusGeometry(3.52, 0.055, 12, 56);
    bevelGeo.rotateX(Math.PI / 2);
    const bevelMat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      metalness: 0.9,
      roughness: 0.22,
    });
    const bevel = new THREE.Mesh(bevelGeo, bevelMat);
    bevel.position.y = 0.24;

    // Subtle thin warm-white recessed turntable rim LED (understated GT7 showroom style)
    const ringGeo = new THREE.TorusGeometry(3.42, 0.02, 8, 56);
    ringGeo.rotateX(Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xe2e8f0).multiplyScalar(1.1),
      toneMapped: false,
    });
    this.showcaseRingMesh = new THREE.Mesh(ringGeo, ringMat);
    this.showcaseRingMesh.position.y = 0.255;

    const studioKey = new THREE.PointLight(0xfff4e6, 1.35, 20, 1.4);
    studioKey.position.set(2.4, 5.2, 2.8);
    const studioRim = new THREE.PointLight(0xbfdbfe, 1.15, 18, 1.5);
    studioRim.position.set(-3.2, 3.4, -3.5);
    this.studioPointLights.push(studioKey, studioRim);

    this.showcaseGroup.add(disc, bevel, this.showcaseRingMesh);
    // Keep studio PointLights in a permanently visible scene-level group (intensity=0 in race)
    // so NUM_POINT_LIGHTS never changes between Menu and Race (eliminating full-scene shader stalls).
    this.studioLightsGroup.add(studioKey, studioRim);
  }

  private applyEquippedCosmeticToShowcase(): void {
    if (!this.showcaseCar) return;
    const spec = CAR_SPECS[this.selectedCarIndex];
    cosmeticManager.setActiveCarId(spec.id);
    const loadout = cosmeticManager.getLoadout(spec.id);
    const pack = cosmeticManager.getPackById(loadout.packId);
    this.showcaseCar.applyVisualLoadout(loadout, pack);
    this.showcaseCar.setLowQualityMode(settingsManager.settings.graphics.qualityPreset === 'low');
    this.showcaseCar.setAnalyticalHeadlightsActive(!getHardwareCapabilities().entryMobile);
    this.showcaseCar.setHeadlightBeamsVisible(!isDaytimeTrack(this.spline?.config.theme ?? 'city'));
    if (this.showcaseRingMesh) {
      const ringColor = loadout.underglowRgb ?? pack.neonColor ?? spec.neonColor;
      const mat = this.showcaseRingMesh.material as THREE.MeshBasicMaterial;
      mat.color.setHex(ringColor).lerp(new THREE.Color(0xffffff), 0.35).multiplyScalar(1.08);
    }
  }

  private getShowcaseCar(spec: typeof CAR_SPECS[number]): CarModel {
    let model = this.showcaseCars.get(spec.id);
    if (!model) {
      model = new CarModel(spec, undefined, undefined, true);
      model.root.position.set(0, 0.24, 0);
      this.showcaseCars.set(spec.id, model);
    }
    return model;
  }

  private clearShowcaseCache(keepActive = false): void {
    // releaseSceneBuffers handles the mounted model on context loss. Keep its
    // CPU state so an in-progress workshop preview survives restoration.
    for (const model of this.showcaseCars.values()) {
      if (model !== this.showcaseCar) model.dispose();
    }
    this.showcaseCars.clear();
    if (!keepActive && this.showcaseCar) {
      this.showcaseGroup.remove(this.showcaseCar.root);
      this.showcaseCar.dispose();
      this.showcaseCar = null;
    }
  }

  private syncVehicleDaylightPaint(): void {
    const daylight = this.spline ? isDaytimeTrack(this.spline.config.theme) : false;
    for (const racer of this.racers) racer.model.setDaylightPaint(daylight);
    const showcaseDaylight = Boolean(
      import.meta.env.DEV &&
      daylight &&
      this.showroomStage.getMode() === 'track' &&
      this.showroomStage.labRaceRenderParity
    );
    for (const model of this.showcaseCars.values()) model.setDaylightPaint(showcaseDaylight);
    this.showcaseCar?.setDaylightPaint(showcaseDaylight);
  }

  private rebuildShowcaseCar(): void {
    const next = this.getShowcaseCar(CAR_SPECS[this.selectedCarIndex]);
    if (next !== this.showcaseCar) {
      if (this.showcaseCar) this.showcaseGroup.remove(this.showcaseCar.root);
      this.showcaseCar = next;
      next.root.rotation.set(0, 0, 0);
      this.showcaseGroup.add(next.root);
    }
    this.applyEquippedCosmeticToShowcase();
    this.syncVehicleDaylightPaint();
  }

  private positionShowcaseOnTrack(): void {
    const startOffset =
      import.meta.env.DEV && this.labShowcaseS !== undefined ? this.labShowcaseS :
      this.selectedRoute.kind === 'sector'
        ? this.selectedRoute.startT * this.spline.totalLength + 16
        : 16;
    const f = this.spline.getFrameAtDistance(startOffset);
    this.showcaseOrigin.copy(f.pos).addScaledVector(f.up, 0.05);
    this.showcaseGroup.position.copy(this.showcaseOrigin);
    const basis = new THREE.Matrix4().makeBasis(f.right, f.up, f.tangent.clone().negate());
    this.showcaseGroup.quaternion.setFromRotationMatrix(basis);
    this.studioLightsGroup.position.copy(this.showcaseOrigin);
    this.studioLightsGroup.quaternion.copy(this.showcaseGroup.quaternion);
    this.showcaseCar?.setHeadlightBeamsVisible(!isDaytimeTrack(this.spline.config.theme));
  }

  private loadTrack(trackIndex: number): void {
    const baseCfg = TRACK_CONFIGS[trackIndex] ?? TRACK_CONFIGS[0];
    this.selectedRoute = buildForwardCircuitRoute(baseCfg);
    this.loadRoute(this.selectedRoute);
  }

  private clearRecentWorlds(): void {
    for (const world of this.recentWorlds.values()) disposeWorld(world);
    this.recentWorlds.clear();
  }

  private async warmLobbyShaders(root: THREE.Object3D, build?: LobbyBuild): Promise<void> {
    if (!this.renderer.extensions.has('KHR_parallel_shader_compile')) return;
    const target = this.renderer.getRenderTarget();
    const mounted = build ? undefined : this.showcaseCar?.root;
    const visible = mounted?.visible;
    const programs = this.renderer.info.programs;
    const previousCount = programs?.length ?? 0;
    try {
      // Submit only the detached subtree, from idle work or a later lobby
      // frame. Match the composer's HDR output and count one exhaust light.
      if (mounted) mounted.visible = false;
      this.renderer.setRenderTarget(this.renderTarget);
      this.renderer.compile(root, this.cameraController.camera, this.scene);
    } finally {
      if (mounted) mounted.visible = !!visible;
      this.renderer.setRenderTarget(target);
    }

    // r170 compileAsync polls disposed materials after a superseding click,
    // shutdown or context loss. Poll only newly submitted links, and stop
    // when the pending preview loses ownership. Idle cars need no polling.
    if (!build || !programs) return;
    const links = programs.slice(previousCount);
    const gl = this.renderer.getContext();
    const ext = gl.getExtension('KHR_parallel_shader_compile');
    if (!ext) return;
    while (this.pendingRoute === build && links.some(link =>
      link.program && !gl.getProgramParameter(link.program, ext.COMPLETION_STATUS_KHR))) {
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    }
  }

  private warmLobbyTextures(world: RouteWorld, build: LobbyBuild): void {
    const textures = new Set<THREE.Texture>();
    const collect = (obj: THREE.Object3D) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const mat = obj.material;
      if (mat.map) textures.add(mat.map);
      if (mat.normalMap) textures.add(mat.normalMap);
      if (mat.roughnessMap) textures.add(mat.roughnessMap);
      if (mat instanceof TriplanarTerrainMaterial) {
        for (const tex of mat.textures) textures.add(tex);
      }
    };
    world.track.group.traverse(collect);
    world.scenery.group.traverse(collect);
    // Spread ready texture uploads over the frames spent waiting for linking.
    // Leave placeholders and any late arrivals to Three's normal upload path.
    const maps = Array.from(textures);
    const upload = () => {
      if (this.pendingRoute !== build) return;
      const start = performance.now();
      while (maps.length) {
        const texture = maps.pop()!;
        if (texture.image?.width > 64) this.renderer.initTexture(texture);
        if (performance.now() - start >= 3) break;
      }
      if (maps.length) build.frame = requestAnimationFrame(upload);
    };
    build.frame = requestAnimationFrame(upload);
  }

  private cancelLobbyBuild(): void {
    const pending = this.pendingRoute;
    if (!pending) return;
    this.pendingRoute = undefined;
    cancelAnimationFrame(pending.frame);
    if (pending.world) disposeWorld(pending.world);
  }

  private queueLobbyRoute(route: RaceRouteDef): void {
    this.cancelLobbyBuild();
    if (route.id === this.loadedRouteId) return;
    if (this.recentWorlds.has(route.id)) {
      this.showLobbyRoute(route);
      return;
    }

    // Keep the current world rendering while preparing the next one. Each
    // stage can be superseded or consumed immediately by startRace.
    const build: LobbyBuild = { route, frame: 0 };
    this.pendingRoute = build;
    const next = (fn: () => void) => {
      build.frame = requestAnimationFrame(() => {
        if (this.pendingRoute === build) fn();
      });
    };
    const prepareWorld = () => {
      const start = performance.now();
      let step = build.steps!.next();
      while (!step.done && performance.now() - start < 6) step = build.steps!.next();
      if (!step.done) {
        next(prepareWorld);
        return;
      }
      const world = step.value;
      build.world = world;
      const group = new THREE.Group().add(world.track.group, world.scenery.group, world.props.group);
      // Include streamed foliage/rock shader variants, but never block the
      // preview on an unavailable kit. Races can take ownership immediately.
      void Promise.race([
        world.scenery.kitsReady, new Promise(resolve => window.setTimeout(resolve, 450)),
      ]).then(() => {
        if (this.pendingRoute !== build) return;
        this.warmLobbyTextures(world, build);
        return this.warmLobbyShaders(group, build);
      }).catch(() => undefined).then(() => {
        if (this.pendingRoute === build) this.showLobbyRoute(route);
      });
    };
    const prepareSpline = () => {
      const base = getTrackConfigById(route.trackId);
      this.worldLighting.preload(getTrackLighting(base.theme));
      const atlas = route.direction === 'forward' ? this.menuUI.takeInitialSpline(base.id) : null;
      build.spline = atlas ?? new TrackSpline(createTrackVariant(base, route.direction));
      build.steps = this.buildWorldSteps(build.spline, route);
      next(prepareWorld);
    };
    next(() => next(prepareSpline));
  }

  private showLobbyRoute(route: RaceRouteDef): void {
    this.loadRoute(route);
    this.cameraController.snapMenuShowcase(this.showcaseOrigin, this.showcaseGroup.quaternion);
  }

  private flushLobbyRoute(): void {
    if (this.pendingRoute) this.showLobbyRoute(this.pendingRoute.route);
  }

  private *buildWorldSteps(spline: TrackSpline, route: RaceRouteDef): Generator<void, RouteWorld> {
    const routeMarkers = route.kind === 'sector'
      ? { startT: route.startT, endT: route.endT, checkpointTs: computeCheckpointTs(route) }
      : undefined;
    const track = yield* buildTrackMeshSteps(spline, { routeMarkers });
    yield;
    const scenery = yield* buildScenerySteps(spline, !!this.renderTarget?.samples, this.benchmarkGraphics?.qualityPreset);
    return { spline, track, scenery, props: new DestructibleProps(spline) };
  }

  private loadRoute(route: RaceRouteDef): void {
    if (import.meta.env.DEV) this.labShowcaseS = undefined;
    if (this.pendingRoute && this.pendingRoute.route.id !== route.id) this.cancelLobbyBuild();
    const build = this.pendingRoute;
    if (build) cancelAnimationFrame(build.frame);
    this.pendingRoute = undefined;
    this.showroomStage.setMode('track');
    const cached = build?.world ?? this.recentWorlds.get(route.id);
    this.recentWorlds.delete(route.id);
    if (this.trackBuild && this.sceneryBuild && this.destructibles) {
      const world = { track: this.trackBuild, scenery: this.sceneryBuild, props: this.destructibles, spline: this.spline };
      this.scene.remove(world.track.group, world.scenery.group, world.props.group);
      // Keep only the last three desktop lobby worlds. Never retain a race,
      // custom practice map, or a second world in a mobile WebView.
      if (this.loadedRouteId && this.state === 'MENU' && !isMobileDevice() && this.loadedRouteId !== route.id) {
        this.recentWorlds.set(this.loadedRouteId, world);
        if (this.recentWorlds.size > 3) {
          const [id, oldest] = this.recentWorlds.entries().next().value!;
          this.recentWorlds.delete(id);
          disposeWorld(oldest);
        }
      } else disposeWorld(world);
    }

    const baseCfg =
      import.meta.env.DEV && this.customPracticeCfg && route.trackId === this.customPracticeCfg.id
        ? this.customPracticeCfg
        : getTrackConfigById(route.trackId);
    const cfg = cached?.spline.config ?? build?.spline?.config ?? createTrackVariant(baseCfg, route.direction);
    const reusedBootSpline =
      !cached && !build?.spline && route.direction === 'forward' && !(import.meta.env.DEV && this.customPracticeCfg && route.trackId === this.customPracticeCfg.id)
        ? this.menuUI.takeInitialSpline(cfg.id)
        : null;
    this.loadedRouteId = import.meta.env.DEV && baseCfg === this.customPracticeCfg ? '' : route.id;
    this.spline = cached?.spline ?? build?.spline ?? reusedBootSpline ?? new TrackSpline(cfg);
    this.scene.background = new THREE.Color(cfg.fogColor);
    // Distance-gated clear-weather fog keeps foreground/midground (0-240m) razor-clean and transparent
    const fogRegime = resolveLightingRegime(cfg.theme);
    const [fogNear, fogFar] =
      fogRegime === 'URBAN_NIGHT_AND_TUNNEL'
        ? [240, 2800]
        : fogRegime === 'MOONLIT_NIGHT'
          ? [260, 3600]
          : fogRegime === 'GOLDEN_DUSK'
            ? [260, 4200]
            : [300, 6000];
    this.scene.fog = new THREE.Fog(cfg.fogColor, fogNear, fogFar);

    const lighting = getTrackLighting(cfg.theme);
    this.worldLighting.apply(lighting);
    const activeGraphics = this.benchmarkGraphics ?? (import.meta.env.DEV ? this.previewGraphics : undefined) ?? settingsManager.settings.graphics;
    const entryMobile = getHardwareCapabilities().entryMobile;
    const shadowsEnabled = this.benchmark?.options.shadows ?? (!entryMobile && activeGraphics.qualityPreset !== 'low');
    this.sunShadows.setDirection(lighting.sunDir);
    this.sunShadows.configure(
      shadowsEnabled && activeGraphics.qualityPreset === 'low' ? 'medium' : activeGraphics.qualityPreset,
      !shadowsEnabled,
      isDaytimeTrack(cfg.theme)
    );
    this.syncBloom(activeGraphics);
    this.baseExposure = lighting.exposure;
    this.syncExposure();

    const world = cached ?? finishBuild(build?.steps ?? this.buildWorldSteps(this.spline, route));
    this.trackBuild = world.track;
    this.trackBuild.setDirectRenderMode(this.useDirectRender);
    this.sceneryBuild = world.scenery;
    this.destructibles = world.props;
    this.vehicleLighting.setTrack(this.spline, world.track.streetLightLayout);
    this.trackBuild.setCountdownState(0);
    this.trackBuild.setHyperZonesVisible(this.enableHyperNitro);
    if (cached) {
      cached.props.resetAll();
      cached.scenery.setQualityPreset?.(this.benchmarkGraphics?.qualityPreset ?? settingsManager.settings.graphics.qualityPreset, !!this.renderTarget?.samples);
    }

    this.scene.add(this.trackBuild.group, this.sceneryBuild.group, this.destructibles.group);
    this.hud.configureTrack(this.spline, route);
    this.hud.setHyperZonesVisible(this.enableHyperNitro);
    this.positionShowcaseOnTrack();
    this.syncVehicleDaylightPaint();
    this.updateShowcaseShadows();
    this.sceneCompiled = false;
    // startRace warms the hidden effects and race grid together before countdown.
    this.raceGridCompiled = false;
  }

  private clearRacers(): void {
    for (const r of this.racers) {
      this.scene.remove(r.model.root);
      r.model.dispose();
    }
    this.racers = [];
    this.aiDrivers.clear();
    this.playerRacer = null;
    this.ghostPlayer = null;
    if (this.ghostVisual) {
      this.ghostVisual.root.visible = false;
    }
  }

  private revSelectedCar(): void {
    const spec = CAR_SPECS[this.selectedCarIndex];
    const mech = this.garageUI?.isOpen() ? this.garageUI.getActiveMech() : performanceManager.getLoadout(spec.id);
    this.audio.playGarageRevPreview(resolveEffectiveAudioProfile(spec, mech));
  }

  private startHudPreviewDrive(draft: HudLayoutProfile, steerMode: SteerMode, autoThrottle: boolean): void {
    this.audio.unlock();
    this.cleanupHudPreviewOverlay(false);
    const prevTouchEnabled = this.touchControls.enabled;
    this.hudLayoutEditor.suspendForPreview();
    this.touchControls.setEnabled(true);
    this.touchControls.setLayoutPreviewOverride(draft, { steerMode, autoThrottle });

    this.startRace({
      mode: 'hud-preview',
      recordEligible: false,
      progressionEligible: false,
      ghostWriteEligible: false,
    });

    const bar = document.createElement('div');
    bar.id = 'hud-preview-bar';
    bar.className = 'hud-preview-bar';

    const timerLabel = document.createElement('span');
    timerLabel.className = 'hud-preview-timer';
    timerLabel.textContent = t('hudPreviewBanner', { sec: 60 });

    const makeBtn = (id: string, label: string, cls: string, onClick: () => void) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = id;
      btn.className = `hud-ed-btn ${cls}`;
      btn.textContent = label;
      btn.addEventListener('click', onClick);
      return btn;
    };

    bar.append(
      timerLabel,
      makeBtn('btn-hud-preview-nitro', t('hudPreviewRefill'), 'accent', () => {
        if (this.playerRacer) this.playerRacer.nitro = 100;
      }),
      makeBtn('btn-hud-preview-back', t('hudPreviewBack'), '', () => {
        this.exitHudPreviewDrive(false);
      }),
      makeBtn('btn-hud-preview-save', t('hudPreviewSaveExit'), 'primary', () => {
        this.exitHudPreviewDrive(true);
      })
    );
    (document.getElementById('app') ?? document.body).append(bar);

    const state = {
      prevTouchEnabled,
      remainingSec: 60,
      timerId: 0,
      barEl: bar,
      timerLabelEl: timerLabel,
    };
    state.timerId = window.setInterval(() => {
      if (!this.hudPreviewState) return;
      if (this.state === 'PAUSED') return;
      this.hudPreviewState.remainingSec = Math.max(0, this.hudPreviewState.remainingSec - 1);
      this.hudPreviewState.timerLabelEl.textContent = t('hudPreviewBanner', {
        sec: this.hudPreviewState.remainingSec,
      });
      if (this.hudPreviewState.remainingSec <= 0) {
        this.exitHudPreviewDrive(false, true);
      }
    }, 1000);
    this.hudPreviewState = state;
  }

  private cleanupHudPreviewOverlay(restoreTouch: boolean): void {
    const prev = this.hudPreviewState;
    if (!prev) return;
    this.hudPreviewState = null;
    window.clearInterval(prev.timerId);
    prev.barEl.remove();
    this.touchControls.setLayoutPreviewOverride(null);
    if (restoreTouch) {
      this.touchControls.setEnabled(prev.prevTouchEnabled);
    }
  }

  private exitHudPreviewDrive(saveAndClose: boolean, timedOut = false): void {
    if (!this.hudPreviewState) return;
    this.cleanupHudPreviewOverlay(true);
    this.enterMenu();
    if (saveAndClose) {
      this.hudLayoutEditor.saveCurrentDraft();
    } else {
      this.hudLayoutEditor.resumeFromPreview();
      if (timedOut) {
        this.hud.pushCallout(t('hudPreviewEnded'), 'cyan');
      }
    }
  }

  private enterMenu(): void {
    this.cleanupHudPreviewOverlay(true);
    this.session = OFFICIAL;
    if (import.meta.env.DEV) {
      this.testSpec = undefined;
      this.practiceDraft = undefined;
      this.trialSetup = undefined;
      this.freePracticeActive = false;
      this.practiceTimeScale = 1;
      this.practiceStartT = undefined;
      this.practiceLastInput = undefined;
    }
    this.state = 'MENU';
    if (import.meta.env.DEV && this.drivePreview) {
      document.body.classList.remove('garage-driving');
      document.getElementById('garage-drive-bar')?.remove();
      this.selectedRoute = this.drivePreview.route;
      if (this.customPracticeCfg) {
        this.customPracticeCfg = undefined;
        this.loadRoute(this.selectedRoute);
      }
    } else if (this.garageDriveDraft) {
      document.body.classList.remove('garage-driving');
      document.getElementById('garage-drive-bar')?.remove();
      this.selectedRoute = this.garageDriveDraft.route;
    }
    document.body.classList.remove('in-race');
    this.recovery.resetOptionalFaults();
    this.recovery.onCoreFrameSuccess();
    this.feedbackBus.reset();
    if (!this.recovery.shouldPauseRenderLoop) {
      this.studio?.setSuspended(false);
    }
    this.clearRacers();
    this.particles.clear();
    this.skidMarks.clear();
    this.trackBuild?.setCountdownState(0);
    this.showcaseGroup.visible = true;
    this.studioPointLights.forEach((l, i) => {
      l.intensity = i === 0 ? 1.35 : 1.15;
    });
    this.positionShowcaseOnTrack();
    this.cameraController.snapMenuShowcase(this.showcaseOrigin, this.showcaseGroup.quaternion);
    this.sceneryBuild?.update(0, 0, this.cameraController.camera.position);
    this.frameGarage(false);
    this.appShell.setVisible(true);
    this.appShell.setActivePage('lobby');
    this.menuUI.setVisible(true);
    this.hud.setVisible(false);
    this.hud.showCountdown(null);
    this.resultsUI.setVisible(false);
    this.pauseOverlay.classList.add('hidden');
    this.resetDrivingInputs();
    this.audio.setEngineActive(false, false);
    this.audio.setBgmTrack('lobby');
    if (import.meta.env.DEV && this.drivePreview) {
      const { restore } = this.drivePreview;
      this.drivePreview = undefined;
      restore?.();
      this.garageUI?.suspendForDrive(false);
    } else if (this.garageDriveDraft) {
      const { restore } = this.garageDriveDraft;
      this.garageDriveDraft = undefined;
      restore?.();
      this.garageUI?.suspendForDrive(false);
    }
  }

  private navigateToShellPage(page: ShellPage): void {
    if (this.state !== 'MENU') return;
    this.audio.unlock();
    this.flushLobbyRoute();
    this.shellNavigating = true;
    try {
      if (page !== 'dealership' && this.dealershipUI?.isOpen()) {
        this.dealershipUI.close(true);
      }
      if (page !== 'customize' && this.garageUI?.isOpen()) {
        this.garageUI.close();
      }
      if (page !== 'dealership' && page !== 'customize' && !(import.meta.env.DEV && document.body.classList.contains('devlab-open'))) {
        this.showroomStage.setMode('track');
      }
      if (page === 'lobby') {
        this.menuUI.setVisible(true);
        this.menuUI.closeAllSubPages(false);
        this.appShell.setActivePage('lobby');
      } else if (page === 'tracks') {
        this.menuUI.setVisible(true);
        this.menuUI.openTrackAtlas();
        this.appShell.setActivePage('tracks');
      } else if (page === 'garage') {
        this.menuUI.setVisible(true);
        this.menuUI.openMyGarage();
        this.appShell.setActivePage('garage');
      } else if (page === 'achievements') {
        this.menuUI.setVisible(true);
        this.menuUI.openAchievements();
        this.appShell.setActivePage('achievements');
      } else if (page === 'dealership') {
        this.menuUI.closeAllSubPages(false);
        this.dealershipUI?.open();
        this.appShell.setActivePage('dealership');
      } else if (page === 'customize') {
        this.menuUI.closeAllSubPages(false);
        this.menuUI.setVisible(false);
        this.garageUI?.open();
        this.appShell.setActivePage('customize');
      }
    } finally {
      this.shellNavigating = false;
    }
  }


  /** Keep selectedRoute and selectedCarIndex intact. Benchmark cars never
   * enter the player, ghost, settlement or progression paths. */
  public async startBenchmark(options: BenchmarkOptions = {}): Promise<void> {
    if (this.state !== 'MENU' || this.benchmark || this.disposed || this.recovery.shouldPauseRenderLoop) return;
    const run = new BenchmarkRun(options, this.renderer);
    const { status } = run;
    const ui = new BenchmarkUI(() => run.abort());
    const previousPage = this.appShell.getActivePage();
    const saved = settingsManager.settings.graphics;
    const graphics = options.preset ? buildPresetGraphics(options.preset, false, saved.brightness)
      : { ...saved, showFps: false };
    const close = () => {
      this.benchmarkBack = undefined;
      ui.dispose();
    };
    this.benchmarkBack = () => run.abort();
    this.benchmark = run;
    this.benchmarkGraphics = graphics;
    cancelAnimationFrame(this.animFrameId);
    this.state = 'BENCHMARK';
    try {
      run.validate(TRACK_CONFIGS.map(track => track.id));
      this.cancelLobbyBuild();
      this.clearRecentWorlds();
      this.studio.setSuspended(true);
      this.dealershipUI?.close(false);
      this.garageUI?.close();
      this.menuUI.setVisible(false);
      this.appShell.setVisible(false);
      this.showroomStage.setMode('track');
      this.showcaseGroup.visible = false;
      this.studioPointLights.forEach(light => { light.intensity = 0; });
      this.cameraController.camera.clearViewOffset();
      this.resetDrivingInputs();
      this.applyGraphicsSettings(graphics, false);
      const gl = this.renderer.getContext();
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      const hardware = {
        renderer: String(gl.getParameter(dbg ? dbg.UNMASKED_RENDERER_WEBGL : gl.RENDERER)),
        width: gl.drawingBufferWidth, height: gl.drawingBufferHeight, dpr: this.renderer.getPixelRatio(),
        preset: graphics.qualityPreset, aa: graphics.antiAliasing, bloom: graphics.bloom,
        shadows: this.renderer.shadowMap.enabled,
      };
      const models = Promise.all(CAR_SPECS.map(spec => supercarAssets.loadModel(spec.modelFile).catch(() => null)));
      for (let idx = 0; idx < run.tracks.length; idx++) {
        const id = run.tracks[idx];
        status.state = 'loading';
        status.currentStage = idx + 1;
        status.progress = 0;
        ui.stage(id, idx + 1, run.tracks.length, hardware);
        await nextFrame();
        if (run.stopped) return;
        this.clearRacers();
        this.particles.clear();
        this.skidMarks.clear();
        const cfg = getTrackConfigById(id);
        const route = buildForwardCircuitRoute(cfg);
        this.worldLighting.preload(getTrackLighting(cfg.theme));
        const spline = new TrackSpline(createTrackVariant(cfg, route.direction));
        const steps = this.buildWorldSteps(spline, route);
        let step = steps.next();
        while (!step.done) {
          const deadline = performance.now() + 7;
          while (!step.done && performance.now() < deadline) step = steps.next();
          if (!step.done) {
            await nextFrame();
            if (run.stopped) { disposeWorld(finishBuild(steps)); return; }
          }
        }
        this.pendingRoute = { route, frame: 0, world: step.value };
        this.loadRoute(route);
        await run.waitForAssets(Promise.all([models, this.sceneryBuild!.kitsReady, this.worldLighting.environmentReady]));
        if (run.stopped) return;
        const update = this.createBenchmarkRace(graphics);
        this.sceneryBuild?.update(0, 0, this.cameraController.camera.position);
        this.precompileScene();
        await run.measure(idx, ui, update, () => this.renderScene());
        if (run.stopped) return;
      }
      status.report = run.finish(hardware, isMobileDevice());
    } catch (error) {
      run.abort(error);
    } finally {
      run.timer.dispose();
      this.benchmark = undefined;
      this.benchmarkGraphics = undefined;
      if (this.disposed) { close(); return; }
      try {
        this.clearRacers();
        if (!this.recovery.isContextLost) {
          this.applyGraphicsSettings(settingsManager.settings.graphics, false);
          if (this.loadedRouteId !== this.selectedRoute.id || status.currentStage) this.loadRoute(this.selectedRoute);
        }
        this.enterMenu();
        if (previousPage !== 'lobby') this.navigateToShellPage(previousPage);
      } catch (error) {
        run.abort(error);
        this.state = 'MENU';
      }
      this.lastTime = performance.now();
      this.framePacer.reset(this.lastTime);
      this.animFrameId = requestAnimationFrame(this.loop);
      const back = () => {
        close();
        if (!this.recovery.isContextLost) this.settingsUI.open('graphics');
      };
      if (status.report && !run.stopped) {
        const report = status.report;
        this.benchmarkBack = back;
        ui.summary(report, {
          close: back,
          rerun: () => { close(); void this.startBenchmark(options); },
          apply: () => { settingsManager.applyQualityPreset(report.verdict.recommendedPreset); back(); },
        });
        status.state = 'complete';
      } else {
        back();
        if (status.error) this.hud.pushCallout(t('benchFailed'), 'magenta');
      }
    }
  }

  private createBenchmarkRace(graphics: GraphicsSettings) {
    const camera = this.cameraController.camera;
    const spline = this.spline;
    const grid = this.racers;
    const drivers: AIDriver[] = [];
    let seed = 1729;
    const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
    for (let i = 0; i < 6; i++) {
      const profile = AI_PROFILES[i % AI_PROFILES.length];
      const spec = CAR_SPECS[i % CAR_SPECS.length];
      const model = new CarModel(spec, i === 5 ? undefined : profile.overridePrimary, profile.overrideNeon, false);
      model.setDaylightPaint(isDaytimeTrack(spline.config.theme));
      model.setLowQualityMode(graphics.qualityPreset === 'low');
      this.scene.add(model.root);
      const racer = new RacerPhysics({ id: 'bench-' + i, name: profile.name, spec, model,
        isPlayer: false, colorHex: profile.overrideNeonHex, totalLaps: 99 });
      racer.placeOnGrid(spline, i);
      racer.disableLapFinish = true;
      grid.push(racer);
      drivers.push(new AIDriver(profile, random));
    }
    const frame = spline.getFrameAtDistance(0);
    const target = new THREE.Vector3();
    const impact = (pos: THREE.Vector3) => this.particles.emitImpactBurst(pos, 0xff9352, 6);
    let tick = 0;
    const fixed = 1 / 60;
    return (time: number, dt: number, progress: number) => {
      // Fixed simulation steps keep the pack on the same line at each shot
      // regardless of display refresh or GPU throughput.
      while (tick < Math.floor(time * 60)) {
        tick++;
        for (let i = 0; i < grid.length; i++) {
          const car = grid[i];
          const ai = drivers[i].computeInput(fixed, car, grid, grid[3], spline, 'pro', tick * fixed);
          car.step(fixed, ai.input, spline, ai.paceScale);
          this.destructibles?.checkHit(car.worldPos, car.worldForward, car.speed, impact);
          const drift = car.isDrifting && !car.isAirborne;
          if (drift) car.model.getRearWheelWorldPositions(this._wheelL, this._wheelR);
          this.skidMarks.recordWheelPair(car.id, this._wheelL, this._wheelR, car.frame.up, drift, car.driftTier);
          if (drift && tick % 3 === 0) this.particles.emitTireSmoke(this._wheelL, car.worldForward, car.frame.up, 0xb4becb);
          if ((car.isNitroActive || car.boostPadTimer > 0 || tick < 45) && tick % 3 === i % 3)
            this.particles.emitCarExhaust(car.model, car.isSuperNitro, getCarSignature(car.spec).vfx.exhaustHex);
        }
        resolveMultiCarInteractions(grid, spline, fixed, impact);
        this.destructibles?.update(fixed);
        this.particles.update(fixed);
      }
      this.trackBuild?.update(dt, time);
      this.sunShadows.update(grid[3].worldPos, grid[3].worldForward);
      const chase = THREE.MathUtils.smoothstep(progress, 0.12, 0.39);
      const vista = THREE.MathUtils.smoothstep(progress, 0.61, 1);
      const pan = Math.sin(progress * Math.PI * 3);
      const rear = grid[5];
      spline.getFrameAtDistance(rear.s + 20 - 31 * chase - 21 * vista, frame);
      const side = (1 - chase) * Math.min(7.8, spline.halfWidth - 1) + chase * (pan * 2.6 - vista * 17);
      camera.position.copy(frame.pos).addScaledVector(frame.right, side)
        .addScaledVector(frame.up, 1.15 + chase * 2.6 + vista * 20);
      spline.getFrameAtDistance(rear.s + 11 + 14 * chase + 16 * vista, frame);
      target.copy(frame.pos).addScaledVector(frame.up, 0.85);
      camera.up.copy(frame.up);
      camera.lookAt(target);
      camera.fov = (camera.aspect < 1 ? 76 : 56) + 6 * chase - 14 * vista;
      camera.updateProjectionMatrix();
      this.sceneryBuild?.update(dt, time, camera.position);
    };
  }

  private restartRace(): void {
    this.startRace(this.session);
  }

  private startRace(policy: Readonly<RaceSessionPolicy> = OFFICIAL): void {
    if (policy.mode === 'official' && liveProfile) {
      const car = CAR_SPECS[this.selectedCarIndex];
      if (!liveProfile.isCarOwned(car.id)) {
        const entry = getCarShopEntry(car.id);
        if (currencyManager.getBalance() >= entry.price) {
          this.menuUI.openCarShopModal(car.id);
        } else {
          this.hud.pushCallout(
            t('shopLockedRaceMsg', { car: car.name, price: formatCredits(entry.price) }),
            'magenta'
          );
        }
        return;
      }
    }
    this.flushLobbyRoute();
    this.clearRecentWorlds();
    this.resetDrivingInputs();
    this.recovery.resetOptionalFaults();
    this.recovery.onCoreFrameSuccess();
    this.feedbackBus.reset();
    this.wallHitsThisRace = 0;
    this.studio?.setSuspended(true);
    frameDiagnostics.setSessionContext(
      this.selectedRoute.trackId,
      this.selectedRoute.id,
      CAR_SPECS[this.selectedCarIndex].id
    );
    frameDiagnostics.recordEvent('race_start', this.selectedRoute.id);
    if (import.meta.env.DEV) {
      this.labShowcaseS = undefined;
      this.showroomStage.setLabRaceRenderParity(false);
    }
    this.session = policy;
    const startCtrl = settingsManager.settings.controls;
    this.raceDifficultySnapshot = startCtrl.aiDifficulty ?? 'pro';
    this.raceSteeringAssistSnapshot = startCtrl.steeringAssist ?? 'standard';
    this.assistTaintedDuringRun = false;
    this.raceAssistMask = 0;
    this.raceArcadeModsEverActive = false;
    this.raceSpeedAssistEverActive = false;
    this.raceAutoThrottleEverActive = false;
    this.recordRunAssistUsage();
    this.settlementId = 'run_'+Date.now().toString(36)+'_'+Math.random().toString(36).slice(2,10);
    this.garageUI?.close();
    this.dealershipUI?.close(false);
    this.appShell.setVisible(false);
    this.cameraController.camera.clearViewOffset();
    this.showroomStage.setMode('track');
    document.body.classList.add('in-race');
    this.clearRacers();
    this.particles.clear();
    this.skidMarks.clear();
    this.destructibles?.resetAll();
    this.showcaseGroup.visible = false;
    this.studioPointLights.forEach((l) => {
      l.intensity = 0;
    });

    const route = this.selectedRoute;
    this.audio.setBgmTrack(resolveRaceBgmTrack(route.trackId, getTrackConfigById(route.trackId)?.theme));
    const isHudPreview = policy.mode === 'hud-preview';
    const isGarageTest = policy.mode === 'garage-test';
    const isDevFreePractice = import.meta.env.DEV && this.freePracticeActive === true;
    const isFreeSolo = isDevFreePractice || isHudPreview || isGarageTest;
    const isSoloSector = route.kind === 'sector';
    const raceLaps = isFreeSolo ? 99 : isSoloSector ? 1 : this.selectedLaps || route.defaultLaps;
    const rawPlayerSpec = (import.meta.env.DEV ? this.testSpec : undefined) ?? CAR_SPECS[this.selectedCarIndex];
    cosmeticManager.setActiveCarId(rawPlayerSpec.id);
    const playerLoadout = (isGarageTest ? this.garageDriveDraft?.visual : undefined)
      ?? (import.meta.env.DEV && policy.mode === 'lab-test' ? this.practiceDraft : undefined)
      ?? cosmeticManager.getLoadout(rawPlayerSpec.id);
    const playerMech = (isGarageTest ? this.garageDriveDraft?.mech : undefined)
      ?? (import.meta.env.DEV ? this.drivePreview?.mech ?? this.trialSetup : undefined)
      ?? performanceManager.getLoadout(rawPlayerSpec.id, playerLoadout);
    const perfEval = evaluateCarPerformance(rawPlayerSpec, playerLoadout, playerMech);
    this.raceIsStock = perfEval.isStock;
    const playerSpec = perfEval.effectiveSpec;
    const cosmetic = cosmeticManager.getPackById(playerLoadout.packId);
    const isLowPreset = settingsManager.settings.graphics.qualityPreset === 'low';
    this.audio.setCarAudioProfile(resolveEffectiveAudioProfile(playerSpec, playerMech));
    this.overrunPopCooldown = 0;

    if (isFreeSolo) {
      const model = new CarModel(playerSpec, undefined, undefined, true);
      model.applyVisualLoadout(playerLoadout, cosmetic);
      model.setLowQualityMode(isLowPreset);
      this.scene.add(model.root);
      const racer = new RacerPhysics({
        id: 'player',
        name: 'PLAYER',
        spec: playerSpec,
        model,
        isPlayer: true,
        colorHex: playerSpec.neonHex,
        totalLaps: 99,
      });
      racer.allowDriftNitro = this.allowDriftNitro;
      racer.enableStraightOverdrive = this.enableStraightOverdrive;
      racer.enableHyperNitro = this.enableHyperNitro;
      racer.steeringAssist = settingsManager.settings.controls.steeringAssist;
      racer.speedAssist = Boolean(settingsManager.settings.controls.speedAssist);
      racer.nitroIntensity = settingsManager.settings.controls.nitroIntensity ?? 'standard';
      racer.disableLapFinish = true;
      const startT = !isHudPreview && import.meta.env.DEV ? clamp(this.practiceStartT ?? 0.03, 0, 1) : 0.02;
      const startS = startT * this.spline.totalLength;
      racer.placeAtDistance(this.spline, startS, 0);
      if (isHudPreview) racer.nitro = 80;
      this.racers.push(racer);
      this.playerRacer = racer;
      this.sectorProgress = null;
    } else if (isSoloSector) {
      // Solo Sector Time Trial / License Test on closed parent spline (no AI clutter)
      const model = new CarModel(playerSpec, undefined, undefined, true);
      model.applyVisualLoadout(playerLoadout, cosmetic);
      model.setLowQualityMode(isLowPreset);
      this.scene.add(model.root);
      const racer = new RacerPhysics({
        id: 'player',
        name: 'PLAYER',
        spec: playerSpec,
        model,
        isPlayer: true,
        colorHex: playerSpec.neonHex,
        totalLaps: 1,
      });
      racer.allowDriftNitro = this.allowDriftNitro;
      racer.enableStraightOverdrive = this.enableStraightOverdrive;
      racer.enableHyperNitro = this.enableHyperNitro;
      racer.steeringAssist = settingsManager.settings.controls.steeringAssist;
      racer.speedAssist = Boolean(settingsManager.settings.controls.speedAssist);
      racer.nitroIntensity = settingsManager.settings.controls.nitroIntensity ?? 'standard';
      racer.disableLapFinish = true;
      const startS = route.startT * this.spline.totalLength;
      racer.placeAtDistance(this.spline, startS, 0);
      this.racers.push(racer);
      this.playerRacer = racer;

      const prevRec = recordsManager.getBestForRoute(route.id, route.mode);
      this.sectorProgress = new RaceProgressTracker(
        route,
        this.spline.totalLength,
        prevRec?.bestCheckpointTimes ?? []
      );
    } else {
      this.sectorProgress = null;
      // Spawn 5 PI-matched AI Racers across all 5 chassis + 1 Player = 6-car Grid (Player starts in P4!)
      const matchedGrid = buildMatchedAIGrid(
        perfEval.pi,
        settingsManager.settings.controls.aiDifficulty,
        Math.floor(Date.now() / 1000)
      );
      const gridOrder: { isPlayer: boolean; aiIndex?: number }[] = [
        { isPlayer: false, aiIndex: 0 },
        { isPlayer: false, aiIndex: 1 },
        { isPlayer: false, aiIndex: 2 },
        { isPlayer: true },
        { isPlayer: false, aiIndex: 3 },
        { isPlayer: false, aiIndex: 4 },
      ];

      gridOrder.forEach((slot, gridIdx) => {
        if (slot.isPlayer) {
          const model = new CarModel(playerSpec, undefined, undefined, true);
          model.applyVisualLoadout(playerLoadout, cosmetic);
          model.setLowQualityMode(isLowPreset);
          this.scene.add(model.root);
          const racer = new RacerPhysics({
            id: 'player',
            name: 'PLAYER',
            spec: playerSpec,
            model,
            isPlayer: true,
            colorHex: playerSpec.neonHex,
            totalLaps: raceLaps,
          });
          racer.allowDriftNitro = this.allowDriftNitro;
          racer.enableStraightOverdrive = this.enableStraightOverdrive;
          racer.enableHyperNitro = this.enableHyperNitro;
          racer.steeringAssist = settingsManager.settings.controls.steeringAssist;
          racer.speedAssist = Boolean(settingsManager.settings.controls.speedAssist);
          racer.nitroIntensity = settingsManager.settings.controls.nitroIntensity ?? 'standard';
          racer.disableLapFinish = false;
          racer.placeOnGrid(this.spline, gridIdx);
          this.racers.push(racer);
          this.playerRacer = racer;
        } else {
          const matched = matchedGrid[slot.aiIndex!];
          const prof = matched.profile;
          const model = new CarModel(matched.baseSpec, prof.overridePrimary, prof.overrideNeon, false);
          this.scene.add(model.root);
          const racer = new RacerPhysics({
            id: `ai-${slot.aiIndex}`,
            name: prof.name,
            spec: matched.effectiveSpec,
            model,
            isPlayer: false,
            colorHex: prof.overrideNeonHex,
            totalLaps: raceLaps,
          });
          racer.allowDriftNitro = this.allowDriftNitro;
          racer.enableStraightOverdrive = this.enableStraightOverdrive;
          racer.enableHyperNitro = this.enableHyperNitro;
          racer.steeringAssist = settingsManager.settings.controls.steeringAssist;
          racer.placeOnGrid(this.spline, gridIdx);
          this.racers.push(racer);
          this.aiDrivers.set(racer.id, new AIDriver(prof));
        }
      });
    }

    this.syncVehicleDaylightPaint();
    this.state = isFreeSolo ? 'RACING' : 'COUNTDOWN';
    this.countdownTimer = isFreeSolo ? 0 : 3.2;
    this.lastCountdownStage = -1;
    this.startRevRpm = 0.16;
    this.finishSlowMoTimer = 0;

    // Personal Best Ghost Car: only in Solo Sector Time Trial / License runs (never cluttering 6-car AI grids)
    this.ghostRecorder.reset();
    this.ghostPlayer = null;
    if (!this.ghostVisual) {
      this.ghostVisual = new GhostCarVisual();
      this.scene.add(this.ghostVisual.root);
    }
    this.ghostVisual.root.visible = false;
    const showGhost = settingsManager.settings.controls.showGhost ?? true;
    const ghostEligible = !isFreeSolo && showGhost && isSoloSector;
    const token = ++this.ghostLoadToken;
    if (ghostEligible) {
      const ghostKey: GhostRecordKey = {
        trackId: route.trackId,
        routeId: route.id,
        direction: route.direction,
        mode: route.mode,
        laps: raceLaps,
        rulesetVersion: CURRENT_RULESET,
        view: 'overall',
      };
      const bestRec = recordsManager.getRouteRecord({
        trackId: route.trackId,
        routeId: route.id,
        direction: route.direction,
        mode: route.mode,
        laps: raceLaps,
        rulesetVersion: CURRENT_RULESET,
      });
      const expectedRunId = bestRec?.overall.bestRace?.runId ?? null;
      const expectedTimeSec = bestRec?.overall.bestRace?.timeSec ?? null;
      void loadGhostRecordingV2(ghostKey, {
        expectedRunId,
        legacyExpectedTimeSec: expectedTimeSec,
      }).then((rec) => {
        if (token !== this.ghostLoadToken || !rec) return;
        if (this.state !== 'COUNTDOWN' && this.state !== 'RACING') return;
        this.ghostPlayer = new GhostPlayer(rec);
        if (this.ghostVisual) {
          this.ghostVisual.setCarModel(rec.carId || rawPlayerSpec.id);
          this.ghostPlayer.sampleAt(0, this._ghostPos, this._ghostQuat);
          this.ghostVisual.root.position.copy(this._ghostPos);
          this.ghostVisual.root.quaternion.copy(this._ghostQuat);
          // Stay faded out on the starting grid (distance=0) until ghost separates > 5m
          this.ghostVisual.update(0, 0);
        }
        this.hud.pushCallout(t('hudGhostActive'), 'cyan');
      });
    }

    this.menuUI.setVisible(false);
    this.resultsUI.setVisible(false);
    this.pauseOverlay.classList.add('hidden');
    this.hud.setVisible(true);
    this.touchControls.applyHudLayout();
    this.hud.showCountdown(null);
    this.hud.setCameraLabel(this.cameraController.mode);
    this.cameraController.resetSnap();
    if (this.playerRacer) {
      const day = isDaytimeTrack(this.spline.config.theme);
      resetHeadlightSmoothing();
      this.playerRacer.model.setAnalyticalHeadlightsActive(!getHardwareCapabilities().entryMobile);
      this.playerRacer.model.setHeadlightBeamFactor(
        day ? this.vehicleLighting.evaluateCachedTunnelHeadlightFactor(this.playerRacer.frame.t) : 1
      );
    }
    this.audio.setEngineActive(true, !isFreeSolo);
    if (!this.sceneCompiled || !this.raceGridCompiled) {
      this.precompileScene();
      this.raceGridCompiled = true;
    }
    this.lastTime = performance.now();
  }

  private syncPauseDriftNitroLabel(): void {
    this.pauseDriftNitroBtn.textContent = this.allowDriftNitro
      ? t('pauseDriftNitroOn')
      : t('pauseDriftNitroOff');
    this.pauseDriftNitroBtn.style.borderColor = this.allowDriftNitro ? '#00ff9d' : '';
  }

  private recordRunAssistUsage(): void {
    const c = settingsManager.settings.controls;
    const speedOn = Boolean(c.speedAssist);
    const arcadeOn = this.allowDriftNitro || this.enableStraightOverdrive || this.enableHyperNitro;
    const touchAutoGas = Boolean(this.touchControls?.enabled) && Boolean(c.autoThrottle);
    const mask = computeAssistMask({
      speedAssist: speedOn,
      allowDriftNitro: this.allowDriftNitro,
      enableStraightOverdrive: this.enableStraightOverdrive,
      enableHyperNitro: this.enableHyperNitro,
    });
    this.raceAssistMask |= mask;
    if (arcadeOn) this.raceArcadeModsEverActive = true;
    if (speedOn) this.raceSpeedAssistEverActive = true;
    if (touchAutoGas) this.raceAutoThrottleEverActive = true;
    if (speedOn || arcadeOn || c.steeringAssist !== 'manual' || touchAutoGas) {
      this.assistTaintedDuringRun = true;
    }
    if (c.steeringAssist === 'standard') {
      this.raceSteeringAssistSnapshot = 'standard';
    } else if (c.steeringAssist === 'sport' && this.raceSteeringAssistSnapshot === 'manual') {
      this.raceSteeringAssistSnapshot = 'sport';
    }
  }

  private toggleDriftNitro(): boolean {
    this.allowDriftNitro = !this.allowDriftNitro;
    try {
      localStorage.setItem('neon_apex_allow_drift_nitro', String(this.allowDriftNitro));
    } catch {
      // Ignore storage failures
    }
    for (const r of this.racers) {
      r.allowDriftNitro = this.allowDriftNitro;
    }
    if (this.state === 'RACING' || this.state === 'COUNTDOWN' || this.state === 'PAUSED') {
      this.recordRunAssistUsage();
    }
    this.syncPauseDriftNitroLabel();
    if (this.state === 'RACING' || this.state === 'PAUSED') {
      this.hud.pushCallout(
        this.allowDriftNitro ? t('msgDriftNitroOn') : t('msgDriftNitroOff'),
        this.allowDriftNitro ? 'green' : 'cyan'
      );
    }
    return this.allowDriftNitro;
  }

  private syncPauseOverdriveLabel(): void {
    this.pauseOverdriveBtn.textContent = this.enableStraightOverdrive
      ? t('pauseOverdriveOn')
      : t('pauseOverdriveOff');
    this.pauseOverdriveBtn.style.borderColor = this.enableStraightOverdrive ? '#2dd4bf' : '';
  }

  private toggleStraightOverdrive(): boolean {
    this.enableStraightOverdrive = !this.enableStraightOverdrive;
    try {
      localStorage.setItem('neon_apex_enable_straight_overdrive', String(this.enableStraightOverdrive));
    } catch {
      // Ignore storage failures
    }
    for (const r of this.racers) {
      r.enableStraightOverdrive = this.enableStraightOverdrive;
      if (!this.enableStraightOverdrive) {
        r.straightOverdriveTimer = 0;
        r.overdriveStage = 0;
      }
    }
    if (this.state === 'RACING' || this.state === 'COUNTDOWN' || this.state === 'PAUSED') {
      this.recordRunAssistUsage();
    }
    this.syncPauseOverdriveLabel();
    if (this.state === 'RACING' || this.state === 'PAUSED') {
      this.hud.pushCallout(
        this.enableStraightOverdrive ? t('msgOverdriveOn') : t('msgOverdriveOff'),
        this.enableStraightOverdrive ? 'green' : 'cyan'
      );
    }
    return this.enableStraightOverdrive;
  }

  private syncPauseHyperNitroLabel(): void {
    this.pauseHyperNitroBtn.textContent = this.enableHyperNitro
      ? t('pauseHyperNitroOn')
      : t('pauseHyperNitroOff');
    this.pauseHyperNitroBtn.style.borderColor = this.enableHyperNitro ? '#fde047' : '';
  }

  private toggleHyperNitro(): boolean {
    this.enableHyperNitro = !this.enableHyperNitro;
    try {
      localStorage.setItem('neon_apex_enable_hyper_nitro', String(this.enableHyperNitro));
    } catch {
      // Ignore storage failures
    }
    for (const r of this.racers) {
      r.enableHyperNitro = this.enableHyperNitro;
      if (!this.enableHyperNitro) {
        r.inHyperZone = false;
        r.hyperZoneRemaining = 0;
        r.hyperZoneTotal = 0;
      }
    }
    if (this.state === 'RACING' || this.state === 'COUNTDOWN' || this.state === 'PAUSED') {
      this.recordRunAssistUsage();
    }
    this.trackBuild?.setHyperZonesVisible(this.enableHyperNitro);
    this.hud.setHyperZonesVisible(this.enableHyperNitro);
    this.syncPauseHyperNitroLabel();
    if (this.state === 'RACING' || this.state === 'PAUSED') {
      this.hud.pushCallout(
        this.enableHyperNitro ? t('msgHyperNitroOn') : t('msgHyperNitroOff'),
        this.enableHyperNitro ? 'gold' : 'cyan'
      );
    }
    return this.enableHyperNitro;
  }

  private resetPlayerToTrack(): void {
    if (this.state !== 'RACING' || !this.playerRacer) return;
    this.resetDrivingInputs();
    this.playerRacer.resetToTrack(this.spline);
    this.sectorProgress?.notifyReset(this.playerRacer.s);
    this.hud.pushCallout(t('msgTrackReset'), 'cyan');
  }

  private syncPauseBgmLabel(): void {
    const btn = document.getElementById('btn-pause-bgm');
    if (!btn) return;
    const m = getBgmTrackMeta(this.audio.getBgmTrack());
    btn.textContent = i18n.lang === 'en' ? `♪ Radio: ${m.titleEn} ⏭` : `♪ 电台：${m.titleZh} ⏭`;
  }

  private togglePause(): void {
    if (this.state === 'RACING' || this.state === 'COUNTDOWN') {
      this.resetDrivingInputs();
      this.pausedFromState = this.state;
      this.state = 'PAUSED';
      this.pauseRenderDirty = true;
      this.pauseOverlay.classList.remove('hidden');
      this.syncPauseBgmLabel();
      this.audio.setEngineActive(false, false);
    } else if (this.state === 'PAUSED') {
      this.resetDrivingInputs();
      this.state = this.pausedFromState;
      const now = performance.now();
      this.lastTime = now;
      this.framePacer.reset(now);
      this.pauseOverlay.classList.add('hidden');
      this.audio.setEngineActive(true, this.pausedFromState === 'RACING');
    }
  }

  private bindInputs(): void {
    const gameCodes = new Set([
      'KeyW', 'KeyA', 'KeyS', 'KeyD',
      'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
      'Space', 'ShiftLeft', 'ShiftRight', 'KeyE', 'KeyN',
    ]);

    window.addEventListener('keydown', (e) => {
      if (this.benchmarkBack) {
        if (e.code === 'Escape' && !e.repeat) this.benchmarkBack();
        return;
      }
      if (e.target instanceof HTMLTextAreaElement ||
          (e.target instanceof HTMLInputElement && e.target.type !== 'range' && e.target.type !== 'color')) return;
      if (e.target instanceof HTMLInputElement && e.target.type === 'range' && this.garageUI?.isOpen()) return;
      this.audio.unlock();
      if (gameCodes.has(e.code)) {
        e.preventDefault();
      }
      // Auto-repeat must not resurrect a held direction cleared by pause or blur.
      if (e.repeat) return;
      this.keys.add(e.code);

      if (e.code === 'KeyC' && (this.state === 'RACING' || this.state === 'COUNTDOWN')) {
        const m = this.cameraController.toggleMode();
        this.hud.setCameraLabel(m);
        this.hud.pushCallout(m === 'HOOD' ? t('msgCamHood') : t('msgCamChase'), 'cyan');
      } else if (e.code === 'KeyR') {
        this.resetPlayerToTrack();
      } else if (e.code === 'KeyM') {
        const muted = this.audio.toggleMute();
        this.hud.setMutedLabel(muted);
        this.menuUI.setMuted(muted);
      } else if (e.code === 'Escape') {
        if (import.meta.env.DEV && this.drivePreview) return this.enterMenu();
        if (this.settingsUI.isOpen()) {
          this.settingsUI.close();
        } else if (this.garageUI?.isOpen()) {
          this.garageUI.close();
        } else if (this.dealershipUI?.isOpen()) {
          if (!this.menuUI.closeOpenModal()) {
            this.dealershipUI.close(true);
          }
        } else if (this.state === 'MENU') {
          this.menuUI.closeOpenModal();
        } else if (this.state === 'RACING' || this.state === 'COUNTDOWN' || this.state === 'PAUSED') {
          this.togglePause();
        }
      } else if (e.code === 'KeyP') {
        if (this.state === 'RACING' || this.state === 'COUNTDOWN' || this.state === 'PAUSED') {
          this.togglePause();
        }
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    window.addEventListener('blur', () => {
      this.keys.clear();
    });
  }

  private bindMenuShowroomDrag(canvas: HTMLCanvasElement): void {
    const points = new Map<number, { x: number; y: number }>();
    const detail = () => this.garageUI?.isOpen() || this.dealershipUI?.isOpen() || (import.meta.env.DEV && document.body.classList.contains('devlab-open'));
    const span = () => {
      const [a, b] = points.values();
      return Math.hypot(a.x - b.x, a.y - b.y);
    };
    canvas.style.touchAction = 'none';

    canvas.addEventListener('pointerdown', (e) => {
      if (this.state !== 'MENU' || points.size >= (detail() ? 2 : 1)) return;
      points.set(e.pointerId, { x: e.clientX, y: e.clientY });
      canvas.setPointerCapture(e.pointerId);
      this.cameraController.setMenuDragging(true);
    });

    window.addEventListener('pointermove', (e) => {
      const p = points.get(e.pointerId);
      if (!p || this.state !== 'MENU') return;
      const before = points.size === 2 ? span() : 0;
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX;
      p.y = e.clientY;
      if (points.size === 2) {
        if (detail()) this.cameraController.zoomMenuBy((before - span()) * 0.003);
      } else this.cameraController.orbitMenuBy(-dx * 0.0085, detail() ? dy * 0.008 : 0);
    });

    canvas.addEventListener(
      'wheel',
      (e) => {
        if (this.state !== 'MENU' || !detail()) return;
        e.preventDefault();
        this.cameraController.zoomMenuBy(Math.sign(e.deltaY) * 0.06);
      },
      { passive: false }
    );

    const stop = (e: PointerEvent) => {
      if (points.delete(e.pointerId) && !points.size) this.cameraController.setMenuDragging(false);
    };
    canvas.addEventListener('lostpointercapture', stop);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
  }

  private pollPlayerInput(isCountdown = false): InputState {
    const touch = this.touchControls.getInput(isCountdown);
    let gpThrottle = false;
    let gpBrake = false;
    let gpLeft = false;
    let gpRight = false;
    let gpDrift = false;
    let gpNitro = false;
    let gpSteer = 0;

    // Standard HTML5 Gamepad API polling (Xbox / PlayStation / Bluetooth mobile controllers, zero GC)
    let pads: (Gamepad | null)[] | null = null;
    try {
      pads = navigator.getGamepads ? navigator.getGamepads() : null;
    } catch {
      pads = null;
    }
    if (pads) {
      for (let i = 0; i < pads.length; i++) {
        const gp = pads[i];
        if (!gp || !gp.connected) continue;
        if (!this.gpNotified) {
          this.gpNotified = true;
          this.hud.pushCallout(t('msgGamepadConnected'), 'cyan');
        }
        const ax = gp.axes[0] ?? 0;
        if (Math.abs(ax) > 0.14) {
          gpSteer = clamp((Math.abs(ax) - 0.14) / 0.86, 0, 1) * Math.sign(ax);
        }
        gpLeft = gpSteer < -0.18 || !!gp.buttons[14]?.pressed;
        gpRight = gpSteer > 0.18 || !!gp.buttons[15]?.pressed;
        gpThrottle = (gp.buttons[7]?.value ?? 0) > 0.18 || !!gp.buttons[0]?.pressed;
        gpBrake = (gp.buttons[6]?.value ?? 0) > 0.18 || !!gp.buttons[1]?.pressed;
        gpDrift = !!gp.buttons[2]?.pressed || !!gp.buttons[4]?.pressed;
        gpNitro = !!gp.buttons[5]?.pressed || !!gp.buttons[3]?.pressed;

        const pausePressed = !!gp.buttons[9]?.pressed;
        if (pausePressed && !this.gpPrevPause && (this.state === 'RACING' || this.state === 'PAUSED')) {
          this.togglePause();
        }
        this.gpPrevPause = pausePressed;

        const camPressed = !!gp.buttons[8]?.pressed;
        if (camPressed && !this.gpPrevCam && (this.state === 'RACING' || this.state === 'COUNTDOWN')) {
          const m = this.cameraController.toggleMode();
          this.hud.setCameraLabel(m);
          this.hud.pushCallout(m === 'HOOD' ? t('msgCamHood') : t('msgCamChase'), 'cyan');
        }
        this.gpPrevCam = camPressed;
        break;
      }
    }

    this.input.throttle = this.keys.has('KeyW') || this.keys.has('ArrowUp') || touch.throttle || gpThrottle;
    this.input.brake = this.keys.has('KeyS') || this.keys.has('ArrowDown') || touch.brake || gpBrake;
    this.input.left = this.keys.has('KeyA') || this.keys.has('ArrowLeft') || touch.left || gpLeft;
    this.input.right = this.keys.has('KeyD') || this.keys.has('ArrowRight') || touch.right || gpRight;
    this.input.drift = this.keys.has('Space') || touch.drift || gpDrift;
    this.input.nitro =
      this.keys.has('ShiftLeft') ||
      this.keys.has('ShiftRight') ||
      this.keys.has('KeyE') ||
      this.keys.has('KeyN') ||
      touch.nitro ||
      gpNitro;
    const rawTouchAxis = touch.steerAxis ?? 0;
    const touchAxis = Number.isFinite(rawTouchAxis) ? rawTouchAxis : 0;
    const safeGpSteer = Number.isFinite(gpSteer) ? gpSteer : 0;
    this.input.steerAxis = Math.abs(safeGpSteer) > Math.abs(touchAxis) ? safeGpSteer : touchAxis;
    return this.input;
  }

  private pollGamepadPauseOnly(): void {
    let pads: (Gamepad | null)[] | null = null;
    try {
      pads = navigator.getGamepads ? navigator.getGamepads() : null;
    } catch {
      pads = null;
    }
    if (!pads) return;
    for (let i = 0; i < pads.length; i++) {
      const gp = pads[i];
      if (!gp || !gp.connected) continue;
      const pausePressed = !!gp.buttons[9]?.pressed;
      if (pausePressed && !this.gpPrevPause && this.state === 'PAUSED') {
        this.togglePause();
      }
      this.gpPrevPause = pausePressed;
      break;
    }
  }

  private frameGarage(open: boolean): void {
    const cam = this.cameraController.camera;
    const width = window.innerWidth, height = window.innerHeight;
    const dealerOpen = !!this.dealershipUI?.isOpen();
    const myGarageOpen = this.appShell?.getActivePage() === 'garage';
    const isCompactLandscape = width <= 1180 || height <= 560;

    if (width <= 760 && height > width && this.state === 'MENU') {
      this.cameraController.setShowroomZoomFactor(open ? 0.92 : 1.0);
      cam.setViewOffset(width, height, 0, height * (open ? .015 : dealerOpen ? .21 : myGarageOpen ? .22 : .2), width, height);
      return;
    }

    if (open) {
      // 3-Column Workshop: center car mathematically between Left Drawer & Right Telemetry Dock
      const leftRect = document.querySelector('.garage-v2-drawer')?.getBoundingClientRect();
      const rightRect = document.querySelector('.garage-right-dock')?.getBoundingClientRect();
      const stageLeft = leftRect && leftRect.width > 0 ? leftRect.right : width * 0.28;
      const stageRight = rightRect && rightRect.width > 0 ? rightRect.left : width * 0.78;
      const gapW = Math.max(200, stageRight - stageLeft);
      const centerShiftX = width * 0.5 - (stageLeft + stageRight) * 0.5;
      // Pull camera back proportionally when the open center stage is narrower on mobile landscape!
      const zoomFactor = isCompactLandscape
        ? Math.min(1.42, Math.max(1.12, (width * 0.62) / gapW))
        : Math.min(1.22, Math.max(1.02, (width * 0.58) / gapW));
      this.cameraController.setShowroomZoomFactor(zoomFactor);
      cam.setViewOffset(width, height, centerShiftX, height <= 540 ? 6 : -12, width, height);
    } else if (dealerOpen || myGarageOpen) {
      // Side-Split Showroom (My Garage / Dealership): optical-center car cleanly inside open gap!
      const leftSel = dealerOpen ? '.dealer-left-rail' : '.my-garage-left';
      const rightSel = dealerOpen ? '.dealer-spec-card' : '.my-garage-right';
      const leftRect = document.querySelector(leftSel)?.getBoundingClientRect();
      const rightRect = document.querySelector(rightSel)?.getBoundingClientRect();
      const stageLeft = leftRect && leftRect.width > 0 ? leftRect.right : width * 0.22;
      const stageRight = rightRect && rightRect.width > 0 ? rightRect.left : width * 0.76;
      const gapW = Math.max(220, stageRight - stageLeft);
      const centerShiftX = width * 0.5 - (stageLeft + stageRight) * 0.5;
      const zoomFactor = isCompactLandscape
        ? Math.min(1.38, Math.max(1.16, (width * 0.68) / gapW))
        : Math.min(1.12, Math.max(1.0, (width * 0.62) / gapW));
      this.cameraController.setShowroomZoomFactor(zoomFactor);
      cam.setViewOffset(width, height, centerShiftX, height <= 540 ? 6 : -12, width, height);
    } else {
      // Lobby: adapt cleanly when Left & Right Dual Wings are open vs collapsed,
      // and sit at true optical center below the top shell bar & above the inline launch console!
      const leftPop = document.getElementById('hub-quick-car-popover');
      const rightPop = document.getElementById('hub-quick-track-panel');
      const leftOpen = !!leftPop && !leftPop.classList.contains('hidden');
      const rightOpen = !!rightPop && !rightPop.classList.contains('hidden');
      if (leftOpen || rightOpen) {
        const lRect = leftOpen ? document.getElementById('hub-car-dock')?.getBoundingClientRect() : null;
        const rRect = rightOpen ? document.getElementById('hub-track-dock')?.getBoundingClientRect() : null;
        const stageLeft = lRect && lRect.width > 0 ? lRect.right : 0;
        const stageRight = rRect && rRect.width > 0 ? rRect.left : width;
        const gapW = Math.max(240, stageRight - stageLeft);
        const centerShiftX = width * 0.5 - (stageLeft + stageRight) * 0.5;
        const zoomFactor = isCompactLandscape
          ? Math.min(1.42, Math.max(1.2, (width * 0.68) / gapW))
          : Math.min(1.14, Math.max(1.0, (width * 0.62) / gapW));
        this.cameraController.setShowroomZoomFactor(zoomFactor);
        cam.setViewOffset(width, height, centerShiftX, height <= 540 ? 10 : -14, width, height);
      } else {
        this.cameraController.setShowroomZoomFactor(isCompactLandscape ? 1.12 : 1.0);
        cam.setViewOffset(width, height, 0, height <= 540 ? 12 : -14, width, height);
      }
    }
  }

  private onResize = (): void => {
    if (this.recovery.shouldPauseRenderLoop || this.resizeRafId !== 0) return;
    this.resizeRafId = requestAnimationFrame(() => {
      this.resizeRafId = 0;
      if (this.recovery.shouldPauseRenderLoop) return;
      this.applyGraphicsSettings(this.benchmarkGraphics ?? (import.meta.env.DEV ? this.previewGraphics : undefined) ?? settingsManager.settings.graphics, false);
      if (this.state === 'MENU' && !(import.meta.env.DEV && document.body.classList.contains('devlab-open'))) {
        this.frameGarage(!!this.garageUI?.isOpen());
      }
      this.hud.updateRotateHint();
    });
  };

  private loop = (now: number): void => {
    this.animFrameId = requestAnimationFrame(this.loop);
    if (this.recovery.shouldPauseRenderLoop) return;

    const g = settingsManager.settings.graphics;
    if (!this.framePacer.shouldRender(now, g.fpsCap)) {
      return;
    }

    const frameStart = performance.now();
    const frameDeltaMs = Math.max(0, now - this.lastTime);
    const rawDt = Math.min(frameDeltaMs / 1000, 0.05);
    this.lastTime = now;

    try {
      if (this.state === 'PAUSED') {
        this.pollGamepadPauseOnly();
        const devLabOpen = import.meta.env.DEV && document.body.classList.contains('devlab-open');
        if (import.meta.env.DEV) this.labFrame?.(0, now);
        if (this.pauseRenderDirty || devLabOpen) {
          this.pauseRenderDirty = false;
          this.renderScene();
          this.recordFpsTick(now, performance.now() - frameStart, g.showFps);
        }
        return;
      }

      const simDt =
        this.state === 'FINISH_SLOWMO'
          ? rawDt * 0.28
          : import.meta.env.DEV && this.freePracticeActive && this.state === 'RACING'
            ? rawDt * (this.practiceTimeScale ?? 1)
            : rawDt;
      const worldDt = import.meta.env.DEV && this.state === 'MENU' && document.body.classList.contains('devlab-open')
        ? simDt * Number(document.body.dataset.devlabTimescale ?? '1') : simDt;
      this.elapsed += worldDt;

      this.trackBuild?.update(worldDt, this.elapsed);

      if (this.state === 'MENU') {
        this.updateMenuState(rawDt);
      } else if (this.state === 'COUNTDOWN') {
        this.updateCountdownState(rawDt);
      } else if (this.state === 'RACING' || this.state === 'FINISH_SLOWMO') {
        this.updateRacingState(simDt, rawDt);
      } else if (this.state === 'RESULTS') {
        // Gentle finish camera orbit in background of results screen
        if (this.playerRacer) {
          this.cameraController.updateRace(rawDt * 0.4, this.playerRacer, true);
        }
        this.particles.update(rawDt * 0.3);
        this.speedLines.update(rawDt, 0, false, false, false, false);
      }

      if (import.meta.env.DEV) this.labFrame?.(simDt, now);
      if (this.recovery.isSubsystemAllowed('scenery')) {
        try {
          this.sceneryBuild?.update(worldDt, this.elapsed, this.cameraController.camera.position);
        } catch (err) {
          this.recordOptionalFault('scenery', err);
        }
      }
      this.renderScene();
      this.recovery.onCoreFrameSuccess();
      const workMs = performance.now() - frameStart;
      this.recordFpsTick(now, workMs, g.showFps);
      this.sampleDiagnostics(now, frameDeltaMs, workMs);
    } catch (err) {
      const outcome = this.recovery.recordCoreLoopError(now);
      if (outcome.shouldLog) {
        console.error('[NEON APEX] Frame loop error recovered:', err);
      }
      frameDiagnostics.recordEvent('core_err', err instanceof Error ? err.message : String(err));
      // Escalate repeated core JS errors to a recoverable normal Pause menu (NOT WebGL Lost overlay!).
      if (outcome.action === 'safe-pause') {
        this.resetDrivingInputs();
        if (this.state === 'RACING' || this.state === 'COUNTDOWN') {
          this.pausedFromState = this.state;
          this.state = 'PAUSED';
          this.pauseRenderDirty = true;
          this.pauseOverlay.classList.remove('hidden');
          this.syncPauseBgmLabel();
          try {
            this.audio.setEngineActive(false, false);
          } catch {
            // Ignore audio pause errors during recovery
          }
          this.hud.pushCallout(
            i18n.lang === 'en' ? 'Frame error recovered — Race paused' : '画面异常已自动保护，请点击继续或重赛',
            'gold'
          );
        }
      }
    }
  };

  private recordOptionalFault(name: OptionalSubsystem, err: unknown): void {
    const res = this.recovery.recordOptionalFault(name, performance.now());
    frameDiagnostics.recordEvent(`opt_${name}`, `#${res.count}`);
    if (res.shouldLog) {
      console.warn(`[NEON APEX] Optional subsystem (${name}) fault isolated:`, err);
    }
  }

  private sampleDiagnostics(now: number, frameDeltaMs: number, cpuWorkMs: number): void {
    const haptics = nativeBridge.getHapticStats();
    const fb = this.feedbackBus.getStats();
    const info = this.renderer.info;
    const stateCode =
      this.state === 'MENU' ? 0
      : this.state === 'COUNTDOWN' ? 1
      : this.state === 'RACING' ? 2
      : this.state === 'PAUSED' ? 3
      : this.state === 'FINISH_SLOWMO' ? 4
      : 5;
    frameDiagnostics.recordSample({
      nowMs: now,
      frameDeltaMs,
      cpuWorkMs,
      drawCalls: info.render.calls,
      triangles: info.render.triangles,
      geometries: info.memory.geometries,
      textures: info.memory.textures,
      programs: info.programs ? info.programs.length : 0,
      hapticsSent: haptics.sent,
      hapticsDropped: haptics.dropped,
      nitroSuppressed: fb.suppressed,
      audioState: this.audio.getAudioStateCode(),
      stateCode,
      raceSec: this.playerRacer ? this.playerRacer.raceTime : 0,
    });
  }

  private recordFpsTick(now: number, workMs: number, showFps: boolean): void {
    if (!showFps) return;
    this.fpsFrames += 1;
    this.fpsAccumMs += workMs;
    const span = now - this.fpsWindowStart;
    if (span >= 400) {
      const fps = (this.fpsFrames * 1000) / Math.max(span, 1);
      const avgFrameMs = span / Math.max(this.fpsFrames, 1);
      const devTelemetry = import.meta.env.DEV
        ? `${this.renderer.info.render.calls}DC · ${Math.round(this.renderer.info.render.triangles / 1000)}K△ · ${this.useDirectRender ? 'DIRECT' : 'POST'}`
        : undefined;
      this.hud.updateFps(fps, avgFrameMs, true, devTelemetry);
      this.fpsFrames = 0;
      this.fpsAccumMs = 0;
      this.fpsWindowStart = now;
    }
  }

  private updateShowcaseShadows(): void {
    if (import.meta.env.DEV && this.showroomStage.labRaceRenderParity) {
      this.sunShadows.update(this.showcaseOrigin, this._streakPos.set(0, 0, -1).applyQuaternion(this.showcaseGroup.quaternion));
      return;
    }
    this.sunShadows.updateShowcase(this.showcaseOrigin);
  }

  private updateMenuState(dt: number): void {
    if (this.showroomStage.getMode() === 'track') this.updateShowcaseShadows();
    if (import.meta.env.DEV && document.body.classList.contains('devlab-open')) {
      const timeScale = Number(document.body.dataset.devlabTimescale ?? '1');
      const scaledDt = dt * (Number.isFinite(timeScale) ? clamp(timeScale, 0, 2) : 1);
      this.cameraController.updateMenuShowcase(dt, this.showcaseOrigin, this.showcaseGroup.quaternion);
      if (scaledDt > 0) this.particles.update(scaledDt);
      return;
    }
    if (this.showcaseRevTimer > 0) {
      this.showcaseRevTimer = Math.max(0, this.showcaseRevTimer - dt);
    }
    if (this.showcaseCar) {
      if (!this.garageUI?.isOpen()) {
        this.showcaseCar.root.rotation.y += dt * 0.42;
      } else {
        this.showcaseCar.root.rotation.y = damp(this.showcaseCar.root.rotation.y, 0, 8, dt);
      }
      const revBoost = this.exhaustPreviewTimer > 0 ? 1.05 : clamp(this.showcaseRevTimer / 0.32, 0, 1) * 0.82;
      this.showcaseCar.updateVisuals({
        dt,
        speed: this.garageUI?.isOpen() ? (this.garageWheelSpin ? 10 : 0) : 14,
        steerVisual: this.garageUI?.isOpen() ? 0 : Math.sin(this.elapsed * 0.8) * 0.35,
        visualSlipAngle: 0,
        bodyRoll: 0,
        bodyPitch: revBoost > 0 ? -0.024 * revBoost : 0,
        suspensionY: Math.sin(this.elapsed * 2.2) * 0.015,
        isBraking: false,
        isDrifting: false,
        boostIntensity: revBoost,
        isSuperNitro: false,
      });
      if (this.exhaustPreviewTimer > 0) {
        const vfx = getCarSignature(this.showcaseCar.spec).vfx;
        const next = Math.max(0, this.exhaustPreviewTimer - dt);
        if (Math.floor(next * 30) !== Math.floor(this.exhaustPreviewTimer * 30)) {
          this.particles.emitCarExhaust(this.showcaseCar, false, this.showcaseCar.getCustomFlameHex() ?? vfx.flameOuter);
        }
        if (Math.floor(next * 3) !== Math.floor(this.exhaustPreviewTimer * 3)) {
          this.particles.emitCarBackfire(this.showcaseCar, vfx.backfireHex);
        }
        this.exhaustPreviewTimer = next;
      }
      if (this.garageUI?.isOpen() || this.dealershipUI?.isOpen()) this.particles.update(dt);
    }
    this.cameraController.updateMenuShowcase(dt, this.showcaseOrigin, this.showcaseGroup.quaternion);
    this.speedLines.update(dt, 0, false, false, false, false);
  }

  private updateCountdownState(dt: number): void {
    const inp = this.pollPlayerInput(true);
    this.countdownTimer -= dt;

    // Interactive revving on the starting grid!
    const targetRev = inp.throttle ? 0.96 : 0.18;
    this.startRevRpm = damp(this.startRevRpm, targetRev, inp.throttle ? 3.2 : 4.2, dt);

    const stage = this.countdownTimer > 2.15 ? 1 : this.countdownTimer > 1.15 ? 2 : this.countdownTimer > 0.15 ? 3 : 4;
    if (stage !== this.lastCountdownStage) {
      this.lastCountdownStage = stage;
      this.trackBuild?.setCountdownState(stage);
      this.audio.playCountdownBeep(stage === 4);
    }

    const label = stage === 1 ? '3' : stage === 2 ? '2' : stage === 3 ? '1' : t('countdownGo');
    this.hud.showCountdown(label, stage === 4, this.startRevRpm, stage < 4);

    if (this.playerRacer) {
      this.sunShadows.update(this.playerRacer.worldPos, this.playerRacer.worldForward);
      if (isDaytimeTrack(this.spline.config.theme)) {
        this.playerRacer.model.setHeadlightBeamFactor(
          this.vehicleLighting.evaluateCachedTunnelHeadlightFactor(this.playerRacer.frame.t)
        );
      }
      // Engine vibration visual & live audio revving
      this.playerRacer.model.updateVisuals({
        dt,
        speed: 0,
        steerVisual: (inp.right ? 1 : 0) - (inp.left ? 1 : 0),
        visualSlipAngle: 0,
        bodyRoll: 0,
        bodyPitch: inp.throttle ? 0.025 : 0,
        suspensionY: (Math.random() - 0.5) * this.startRevRpm * 0.02,
        isBraking: inp.brake,
        isDrifting: false,
        boostIntensity: this.startRevRpm > 0.62 ? 0.45 : 0,
        isSuperNitro: false,
      });

      this.audio.updateTelemetry({
        speedKmh: 0,
        rpmNorm: this.startRevRpm,
        gear: 1,
        isDrifting: false,
        driftTier: 0,
        isNitro: false,
        isSuperNitro: false,
        isAirborne: false,
      });

      this.cameraController.updateRace(dt, this.playerRacer, false);
      const tel = this.playerRacer.getTelemetry(this.racers.length);
      this.hud.update(tel, this.racers, this.spline);
      this.touchControls.updateVisuals(tel, true);
    }

    if (this.countdownTimer <= 0) {
      this.state = 'RACING';
      // Check Perfect Start sweet spot (62% - 88% RPM)
      if (this.playerRacer && this.startRevRpm >= 0.60 && this.startRevRpm <= 0.90) {
        this.playerRacer.applyPerfectStart();
        this.audio.playPerfectStart();
        this.cameraController.addShake(0.45);
        this.hud.pushCallout(t('msgPerfectStart'), 'green');
        this.particles.emitImpactBurst(this.playerRacer.worldPos, 0x00ff9d, 28);
      }
      setTimeout(() => {
        if (this.state === 'RACING') this.hud.showCountdown(null);
      }, 650);
    }
  }

  private updateRacingState(simDt: number, rawDt: number): void {
    const player = this.playerRacer!;
    const playerInput = this.pollPlayerInput();
    if (import.meta.env.DEV && this.freePracticeActive) {
      this.practiceLastInput = playerInput;
      if (simDt <= 0) {
        this.sunShadows.update(player.worldPos, player.worldForward);
        this.cameraController.updateRace(rawDt, player, false);
        const tel = player.getTelemetry(this.racers.length);
        this.hud.update(tel, this.racers, this.spline);
        return;
      }
    }

    const playerEvents: PhysicsEvents = {
      onDriftBoost: (tier, distMeters, points) => {
        const names = ['', t('msgDriftBoost1'), t('msgDriftBoost2'), t('msgDriftBoost3')];
        const colors: ('cyan' | 'gold' | 'magenta')[] = ['cyan', 'cyan', 'gold', 'magenta'];
        this.hud.pushCallout(`${names[tier]} ${Math.round(distMeters)}m +${points}`, colors[tier]);
        this.audio.playDriftBoost(tier);
        this.cameraController.addShake(0.2 + tier * 0.14);
        this.touchControls.vibrate(tier >= 2 ? [20, 15, 30] : 22);
      },
      onBoostPad: () => {
        this.hud.pushCallout(t('msgBoostPad'), 'cyan');
        this.audio.playBoostPad();
        this.cameraController.addShake(0.32);
        this.touchControls.vibrate(20);
      },
      onJumpLaunch: () => {
        this.audio.playJumpLaunch();
        this.cameraController.addShake(0.25);
      },
      onLanding: (airTime, points) => {
        this.hud.pushCallout(t('msgAirTime', { s: airTime.toFixed(1), pts: points }), 'gold');
        this.audio.playLanding();
        this.cameraController.addShake(clamp(airTime * 0.35, 0.25, 0.65));
        this.touchControls.vibrate(25);
        this.particles.emitImpactBurst(player.worldPos, 0x00f2ff, 20);
      },
      onWallHit: (worldPos, intensity) => {
        this.audio.playCollision(intensity * 0.85);
        this.cameraController.addShake(intensity * 0.55);
        this.touchControls.vibrate(32);
        this.particles.emitImpactBurst(worldPos, 0xffae00, 18);
        if (intensity >= 0.45 && player.isNitroActive) {
          this.wallHitsThisRace++;
          if (
            !this.nitroTipShownInSession &&
            this.wallHitsThisRace >= 3 &&
            settingsManager.settings.controls.nitroIntensity === 'standard'
          ) {
            this.nitroTipShownInSession = true;
            this.hud.pushCallout(
              i18n.lang === 'en'
                ? 'Tip: Try Smooth/Gentle Nitro in Rules for tighter control'
                : '提示：觉得氮气过快可在首页「规则」切换顺滑/柔和档',
              'cyan'
            );
          }
        }
      },
      onGearShift: () => {
        this.audio.playGearShift();
        const pSig = getCarSignature(player.spec);
        player.model.triggerBackfire(pSig.vfx.backfireStyle === 'pop_multi' ? 0.14 : 0.1);
        const isArc = pSig.vfx.backfireStyle === 'arc';
        const burstCount = pSig.vfx.backfireStyle === 'pop_multi' ? 12 : 8;
        this.particles.emitCarBackfire(player.model, pSig.vfx.backfireHex, isArc, burstCount);
      },
      onNitroStart: (isSuper) => {
        // Defer side effects until player.step() finishes so same-frame hard-braking
        // cancellation never triggers 60-120/s feedback storms.
        this.feedbackBus.queueNitroStart(isSuper);
      },
      onOverdriveStage: (stage) => {
        this.audio.playNitroStart(stage === 2);
        this.cameraController.addShake(stage === 2 ? 0.36 : 0.16);
        this.touchControls.vibrate(stage === 2 ? [18, 14, 30] : 16);
        this.hud.pushCallout(
          stage === 2 ? t('msgOverdrive2') : t('msgOverdrive1'),
          stage === 2 ? 'gold' : 'green'
        );
      },
      onHyperZoneEnter: (lengthMeters) => {
        const lenLabel =
          lengthMeters >= 1000 ? `${(lengthMeters / 1000).toFixed(1)} KM` : `${Math.round(lengthMeters)}M`;
        this.audio.playBoostPad();
        this.cameraController.addShake(0.24);
        this.touchControls.vibrate([16, 12, 26]);
        this.hud.pushCallout(t('msgHyperEnter', { len: lenLabel }), 'gold');
      },
      onLapComplete: (newLap) => {
        const isFinal = newLap === player.totalLaps;
        this.audio.playLapChime(isFinal);
        this.hud.pushCallout(
          isFinal ? t('msgFinalLap') : t('msgLapProgress', { lap: newLap, total: player.totalLaps }),
          isFinal ? 'magenta' : 'cyan'
        );
      },
    };

    // 1. Step every racer (Player + 5 AI)
    const camPos = this.cameraController.camera.position;
    const isMob = isMobileDevice();
    const aiCullDistSq = 520 * 520;
    // Only emit particles/skidmarks for nearby AI racers so distant off-screen AI never waste mobile GPU fillrate
    const aiVfxCullDistSq = isMob ? 135 * 135 : 240 * 240;
    // Normalize continuous per-frame particle emission rates against 60Hz baseline so 90/120Hz phones never spawn 2x!
    const rateScale = clamp(simDt * 60, 0.25, 1.5);

    for (const r of this.racers) {
      let distSq = 0;
      if (r.isPlayer) {
        const effectiveInput =
          this.state === 'FINISH_SLOWMO'
            ? { throttle: true, brake: false, left: false, right: false, drift: false, nitro: false }
            : playerInput;
        this.feedbackBus.beginFrame();
        r.step(simDt, effectiveInput, this.spline, 1.0, this.state === 'RACING' ? playerEvents : undefined);
        this.feedbackBus.flush(r.isNitroActive, r.isSuperNitro, {
          onConfirmedNitroStart: (isSuper) => {
            this.audio.playNitroStart(isSuper);
            this.cameraController.addShake(isSuper ? 0.52 : 0.26);
            this.touchControls.vibrate(isSuper ? [28, 18, 46] : 24);
            if (isSuper) {
              this.hud.pushCallout(t('msgSuperNitro'), 'magenta');
            }
          },
        });
        // step synchronizes the final world transform after the lap event.
        if (r.finished && this.state === 'RACING') this.enterFinishSlowMo();
      } else {
        const ai = this.aiDrivers.get(r.id)!;
        const aiDiff = this.raceDifficultySnapshot ?? settingsManager.settings.controls.aiDifficulty ?? 'pro';
        const { input, paceScale } = ai.computeInput(simDt, r, this.racers, player, this.spline, aiDiff, player.raceTime);
        r.step(simDt, input, this.spline, paceScale);
        distSq = r.worldPos.distanceToSquared(camPos);
        // Distance-cull sub-pixel AI cars >520m away (saves 160K-360K tris & 15+ DC per distant car!)
        r.model.root.visible = distSq <= aiCullDistSq;
      }

      const emitNearbyVfx = r.isPlayer || distSq <= aiVfxCullDistSq;

      // Check destructible neon cones (skip particle burst for far-away AI!)
      const smashed = this.destructibles?.checkHit(r.worldPos, r.worldForward, r.speed, (conePos) => {
        if (emitNearbyVfx) {
          this.particles.emitImpactBurst(conePos, 0xff7b00, r.isPlayer ? 12 : 6);
        }
        if (r.isPlayer && this.state === 'RACING') {
          r.styleScore += 50;
          this.audio.playConeSmash();
          this.cameraController.addShake(0.14);
        }
      });
      void smashed;

      // Per-car Drift Sparks, Tire Smoke & Ground Skid Marks (driven by each vehicle's VFX signature!)
      const rSig = getCarSignature(r.spec);
      const layingSkids = emitNearbyVfx && r.isDrifting && !r.isAirborne && r.speed > 20;
      if (layingSkids) {
        r.model.getRearWheelWorldPositions(this._wheelL, this._wheelR);
      }
      this.skidMarks.recordWheelPair(r.id, this._wheelL, this._wheelR, r.frame.up, layingSkids, r.driftTier);

      if (layingSkids) {
        if (Math.random() < rateScale) {
          const sparkCount = r.isPlayer ? 2 + r.driftTier + rSig.vfx.sparkBonus : 1;
          this.particles.emitDriftSparks(
            this._wheelL,
            r.worldForward,
            r.frame.up,
            r.driftTier,
            sparkCount,
            rSig.vfx.sparkPalette
          );
          this.particles.emitDriftSparks(
            this._wheelR,
            r.worldForward,
            r.frame.up,
            r.driftTier,
            sparkCount,
            rSig.vfx.sparkPalette
          );
        }
        const smokeProb = (r.isPlayer ? rSig.vfx.smokeChance : 0.22) * rateScale;
        if (Math.random() < smokeProb) {
          const smokeHex = (r.isPlayer ? r.model.getCustomSmokeHex() : null) ?? rSig.vfx.smokeTint;
          if (isMob) {
            // Alternate left/right rear tire on mobile so smoke puffs never double-stack on the same frame!
            this.smokeWheelToggle = !this.smokeWheelToggle;
            this.particles.emitTireSmoke(
              this.smokeWheelToggle ? this._wheelL : this._wheelR,
              r.worldForward,
              r.frame.up,
              smokeHex
            );
          } else {
            this.particles.emitTireSmoke(this._wheelL, r.worldForward, r.frame.up, smokeHex);
            this.particles.emitTireSmoke(this._wheelR, r.worldForward, r.frame.up, smokeHex);
          }
        }
      }

      // Exhaust Particles & Player Dynamic Nitro Light Ribbon Trails
      // When drift-nitro lock is active during drift, cleanly shut off ALL exhaust flames & orange trails!
      const boostLockedInDrift = r.isDrifting && !r.allowDriftNitro;
      const boosting =
        !boostLockedInDrift &&
        (r.isNitroActive || r.miniBoostTimer > 0 || r.boostPadTimer > 0 || r.overdriveStage >= 1);
      if (boosting && emitNearbyVfx) {
        if (Math.random() < (r.isPlayer ? 0.82 : 0.32) * rateScale) {
          const blueFlame = r.isSuperNitro || (!r.isNitroActive && r.overdriveStage >= 1);
          const customFlame = r.isPlayer ? r.model.getCustomFlameHex() : null;
          const exhaustHex = customFlame ?? (blueFlame ? rSig.vfx.superExhaustHex : rSig.vfx.exhaustHex);
          this.particles.emitCarExhaust(r.model, blueFlame, exhaustHex);
        }
      }
      if (r.isPlayer) {
        r.model.getExhaustWorldPositions(this._exL, this._exR);
        const superTrail = r.isSuperNitro || (!r.isNitroActive && r.overdriveStage === 2);
        const customFlame = r.model.getCustomFlameHex();
        this.particles.updatePlayerTrails(
          this._exL,
          this._exR,
          r.worldUp,
          !boostLockedInDrift && boosting,
          superTrail,
          customFlame ?? (superTrail ? rSig.vfx.superTrailHex : rSig.vfx.trailHex),
          simDt
        );

        // Audio-synced Anti-Lag / Overrun Pop & Bang during high-speed drift or braking (signature for M4 / V12!)
        if (this.overrunPopCooldown > 0) {
          this.overrunPopCooldown -= simDt;
        } else if (
          this.state === 'RACING' &&
          this.audio.overrunCrackle > 0 &&
          !boosting &&
          r.speed > 44 &&
          (r.isDrifting || playerInput.brake)
        ) {
          if (Math.random() < this.audio.overrunCrackle * simDt * 4.5) {
            this.overrunPopCooldown = rSig.vfx.backfireStyle === 'pop_multi' ? 0.14 : 0.34;
            this.audio.playOverrunPop();
            r.model.triggerBackfire(0.085);
            this.particles.emitCarBackfire(r.model, rSig.vfx.backfireHex, false, 7);
          }
        }
        if (r.isSlipstreaming && Math.random() < 0.55 * rateScale) {
          this._streakPos
            .copy(r.worldPos)
            .addScaledVector(r.worldForward, 5 + Math.random() * 5)
            .addScaledVector(r.worldRight, (Math.random() - 0.5) * 3.4)
            .addScaledVector(r.worldUp, 0.6 + Math.random() * 1.1);
          this.particles.emitSlipstreamStreak(this._streakPos, r.worldForward);
        }
      }
    }

    // 1.5. Sector / License Progress & Checkpoint Split Evaluation + Personal Best Ghost
    if (this.state === 'RACING') {
      this.ghostRecorder.capture(player.raceTime, player.worldPos, player.model.root.quaternion);
      if (this.ghostPlayer && this.ghostVisual) {
        const allowGhost = settingsManager.settings.controls.showGhost ?? true;
        const active = allowGhost && this.ghostPlayer.sampleAt(player.raceTime, this._ghostPos, this._ghostQuat);
        if (active) {
          this.ghostVisual.root.position.copy(this._ghostPos);
          this.ghostVisual.root.quaternion.copy(this._ghostQuat);
          const distToCar = player.worldPos.distanceTo(this._ghostPos);
          const distToCam = this.cameraController.camera.position.distanceTo(this._ghostPos);
          this.ghostVisual.update(player.raceTime, Math.min(distToCar, distToCam));
        } else {
          this.ghostVisual.root.visible = false;
        }
      }
    }

    if (this.sectorProgress && this.state === 'RACING') {
      const { checkpointEvent, justFinished } = this.sectorProgress.update(player.s, player.raceTime, simDt);
      if (checkpointEvent) {
        this.audio.playCheckpointChime(
          checkpointEvent.deltaSec === null ? null : checkpointEvent.deltaSec <= 0
        );
        if (checkpointEvent.deltaSec !== null) {
          const absDelta = Math.abs(checkpointEvent.deltaSec).toFixed(2);
          const faster = checkpointEvent.deltaSec <= 0;
          this.hud.pushCallout(
            faster
              ? t('calloutCheckpointFast', {
                  idx: checkpointEvent.index + 1,
                  total: checkpointEvent.total,
                  delta: `-${absDelta}`,
                })
              : t('calloutCheckpointSlow', {
                  idx: checkpointEvent.index + 1,
                  total: checkpointEvent.total,
                  delta: absDelta,
                }),
            faster ? 'green' : 'gold'
          );
        } else {
          this.hud.pushCallout(
            t('calloutCheckpointSplit', {
              idx: checkpointEvent.index + 1,
              total: checkpointEvent.total,
              time: formatTime(checkpointEvent.splitTimeSec),
            }),
            'cyan'
          );
        }
      }
      if (justFinished) {
        player.finished = true;
        player.finishTime = this.sectorProgress.finishTime ?? player.raceTime;
        this.enterFinishSlowMo();
      }
    }

    // 2. Multi-car Slipstream & Collision Resolution
    resolveMultiCarInteractions(this.racers, this.spline, simDt, (mid, intensity, involvesPlayer) => {
      if (involvesPlayer || mid.distanceToSquared(camPos) <= aiVfxCullDistSq) {
        this.particles.emitImpactBurst(mid, 0x00f2ff, involvesPlayer ? 16 : 7);
      }
      if (involvesPlayer && this.state === 'RACING') {
        this.audio.playCollision(intensity);
        this.cameraController.addShake(intensity * 0.62);
      }
    });

    // 3. Live Race Ranking Calculation
    const sorted = [...this.racers].sort((a, b) => {
      if (a.finished && b.finished) return (a.finishTime ?? 9999) - (b.finishTime ?? 9999);
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.totalProgress - a.totalProgress;
    });
    sorted.forEach((r, idx) => {
      r.rank = idx + 1;
    });

    // 4. Update VFX, Props, Camera, Audio & HUD
    this.destructibles?.update(simDt);
    this.particles.update(simDt);

    const isSlowMo = this.state === 'FINISH_SLOWMO';
    this.sunShadows.update(player.worldPos, player.worldForward);
    if (isDaytimeTrack(this.spline.config.theme)) {
      player.model.setHeadlightBeamFactor(
        this.vehicleLighting.evaluateCachedTunnelHeadlightFactor(player.frame.t)
      );
    }
    this.cameraController.updateRace(rawDt, player, isSlowMo);
    if (this.ghostVisual?.root.visible) {
      this.ghostVisual.applyFrustumCull(this.cameraController.camera);
    }

    const tel = player.getTelemetry(this.racers.length);
    tel.raceMode = this.selectedRoute.mode;
    tel.routeKind = this.selectedRoute.kind;
    if (this.sectorProgress) {
      tel.sectorProgressNorm = this.sectorProgress.progressNorm;
      tel.checkpointDeltaSec = this.sectorProgress.lastDeltaSec;
      tel.checkpointIndex = this.sectorProgress.crossedCheckpoints;
      tel.totalCheckpoints = this.sectorProgress.totalCheckpoints;
      tel.targetGoldSec = this.selectedRoute.targetTimes?.gold ?? null;
      if (this.selectedRoute.mode === 'license' && this.selectedRoute.licenseGoals) {
        tel.licenseDrifts = player.completedDrifts;
        tel.licenseMinDrifts = this.selectedRoute.licenseGoals.minDrifts;
        tel.licenseWallHits = player.heavyWallHits;
        tel.licenseMaxWallHits = this.selectedRoute.licenseGoals.maxHeavyWallHits;
        tel.licenseTargetTimeSec = this.selectedRoute.licenseGoals.targetTimeSec;
      }
    }
    if (this.recovery.isSubsystemAllowed('hud')) {
      try {
        this.hud.update(tel, this.racers, this.spline);
      } catch (err) {
        this.recordOptionalFault('hud', err);
      }
    }
    if (this.recovery.isSubsystemAllowed('touch')) {
      try {
        this.touchControls.updateVisuals(tel, false);
      } catch (err) {
        this.recordOptionalFault('touch', err);
      }
    }
    const anyBoost =
      tel.isNitroActive || player.miniBoostTimer > 0 || player.boostPadTimer > 0 || tel.overdriveStage >= 1;
    if (this.recovery.isSubsystemAllowed('vfx')) {
      try {
        this.speedLines.update(
          rawDt,
          tel.speedKmh,
          anyBoost,
          tel.isSuperNitro || tel.overdriveStage === 2,
          tel.isSlipstreaming,
          !isSlowMo
        );
      } catch (err) {
        this.recordOptionalFault('vfx', err);
      }
    }

    if (this.recovery.isSubsystemAllowed('audio')) {
      try {
        this.audio.updateTelemetry({
          speedKmh: tel.speedKmh,
          rpmNorm: tel.rpmNorm,
          gear: tel.gear,
          isDrifting: tel.isDrifting,
          driftTier: tel.driftTier,
          isNitro: anyBoost,
          isSuperNitro: tel.isSuperNitro || tel.overdriveStage === 2,
          isAirborne: tel.isAirborne,
        });
      } catch (err) {
        this.recordOptionalFault('audio', err);
      }
    }

    // 5. Advance Finish Slow-Mo into Results Screen
    if (isSlowMo) {
      this.finishSlowMoTimer -= rawDt;
      if (this.finishSlowMoTimer <= 0) {
        this.showResults(sorted);
      }
    }
  }

  private enterFinishSlowMo(): void {
    if (this.state === 'FINISH_SLOWMO' || this.state === 'RESULTS') return;
    this.resetDrivingInputs();
    this.state = 'FINISH_SLOWMO';
    this.finishSlowMoTimer = 2.75;
    const p = this.playerRacer!;
    this.ghostRecorder.freeze(p.finishTime ?? p.raceTime, p.worldPos, p.model.root.quaternion);
    this.audio.playFinishFanfare(p.rank === 1);
    this.hud.pushCallout(
      p.rank === 1 ? t('msgFinishWin') : t('msgFinishRank', { rank: p.rank }),
      p.rank === 1 ? 'gold' : 'cyan'
    );
    this.particles.emitImpactBurst(p.worldPos.clone().add(new THREE.Vector3(0, 1.5, 0)), 0xffb800, 45);
    this.particles.emitImpactBurst(p.worldPos.clone().add(new THREE.Vector3(0, 1.5, 0)), 0x00f2ff, 45);
  }

  private showResults(sortedRacers: RacerPhysics[]): void {
    this.state = 'RESULTS';
    this.hud.setVisible(false);
    this.audio.setEngineActive(false, false);

    const p = this.playerRacer!;
    const playerFinish = p.finishTime ?? p.raceTime;

    // Estimate realistic, strictly monotonic finish times for any AI cars still behind the line
    let prevFinishTime: number | null = null;
    const standings: RacerStanding[] = sortedRacers.map((r, idx) => {
      let fTime = r.finishTime;
      if (fTime === null) {
        const remaining = Math.max(0, r.totalLaps * this.spline.totalLength - r.totalProgress);
        const estimated = playerFinish + remaining / Math.max(r.speed, 65);
        const minMonotonic = prevFinishTime !== null ? prevFinishTime + 0.08 : playerFinish + 0.05;
        fTime = Math.max(estimated, minMonotonic);
      }
      prevFinishTime = fTime;
      return {
        id: r.id,
        name: r.name,
        carName: r.spec.name,
        colorHex: r.colorHex,
        isPlayer: r.isPlayer,
        rank: idx + 1,
        finished: true,
        finishTime: fTime,
        totalProgress: r.totalProgress,
      };
    });

    const route = this.selectedRoute;
    const isSoloSector = route.kind === 'sector';
    const bestLap = isSoloSector ? playerFinish : (p.bestLapTime ?? playerFinish / p.totalLaps);

    const { medal, licensePassed } = isSoloSector
      ? evaluateSectorMedal(route, playerFinish, p.completedDrifts, p.heavyWallHits)
      : { medal: null, licensePassed: false };

    const liveAssistMask = computeAssistMask({
      speedAssist: Boolean(settingsManager.settings.controls.speedAssist),
      allowDriftNitro: this.allowDriftNitro,
      enableStraightOverdrive: this.enableStraightOverdrive,
      enableHyperNitro: this.enableHyperNitro,
    });
    const assistMask = (this.raceAssistMask ?? 0) | liveAssistMask;
    const settledDifficulty = this.raceDifficultySnapshot ?? settingsManager.settings.controls.aiDifficulty;
    const settledSteeringAssist = this.raceSteeringAssistSnapshot ?? settingsManager.settings.controls.steeringAssist;
    const settledSpeedAssist = Boolean(this.raceSpeedAssistEverActive || settingsManager.settings.controls.speedAssist);
    const settledArcadeMods = Boolean(
      this.raceArcadeModsEverActive || this.allowDriftNitro || this.enableStraightOverdrive || this.enableHyperNitro
    );
    const settledAutoThrottle = Boolean(this.raceAutoThrottleEverActive || settingsManager.settings.controls.autoThrottle);
    const finalLaps = isSoloSector ? 1 : p.totalLaps;

    const policy = this.session;
    const official = policy.mode === 'official';
    const tuningId = this.raceIsStock ? 'stock' : 'modified';
    let saveGhosts = () => {};
    const wasGoldBefore =
      route.mode === 'time-trial' && recordsManager.getMedal(route.id, 'time-trial') === 'gold';
    const wasLicensePassedBefore =
      route.mode === 'license' && recordsManager.isLicensePassed(route.id);

    const assistBonus = calculateAssistBonus({
      steeringAssist: settledSteeringAssist,
      speedAssist: settledSpeedAssist,
      autoThrottle: settledAutoThrottle,
      isTouchActive: Boolean(this.touchControls?.enabled),
      arcadeModsActive: settledArcadeMods,
      assistTainted: this.assistTaintedDuringRun,
    });

    const settle = () => {
      const recordRes = official && policy.recordEligible ? recordsManager.submitRouteResult({
        runId: this.settlementId,
        trackId: route.trackId,
        routeId: route.id,
        direction: route.direction,
        mode: route.mode,
        laps: finalLaps,
        rank: p.rank,
        totalTime: playerFinish,
        bestLapTime: bestLap,
        topSpeedKmh: p.topSpeedKmh,
        medal,
        checkpointTimes: this.sectorProgress?.recordedCheckpointTimes ?? [],
        carId: p.spec.id,
        assistProfile: settledSteeringAssist,
        speedAssist: settledSpeedAssist,
        assistMask,
        isStock: this.raceIsStock,
        tuningId,
      }) : null;

      const distanceKm = isSoloSector
        ? (this.sectorProgress?.targetDistance ?? 3500) / 1000
        : (this.spline.totalLength * p.totalLaps) / 1000;
      const wonOrGold = isSoloSector ? medal === 'gold' || licensePassed : p.rank === 1;
      const masteryRes = official && policy.progressionEligible ? masteryManager.recordRun({
        carId: p.spec.id,
        distanceKm,
        driftMeters: Math.max(p.longestDriftMeters, p.completedDrifts * 60),
        wonOrGold,
        assistMul: assistBonus.multiplier,
      }) : null;

      // Save personal best v2 ghost recordings asynchronously; show "Ghost Saved" ONLY after tx commit!
      if (recordRes && policy.ghostWriteEligible && (isSoloSector || this.spline.totalLength <= 6500) &&
          (recordRes.isNewBestRaceOverall || recordRes.isNewBestRaceStock)) {
        const saveTasks: (()=>Promise<boolean>)[] = [];
        if (recordRes.isNewBestRaceOverall) {
          const overallRec = this.ghostRecorder.buildRecordingV2(
            {
              trackId: route.trackId,
              routeId: route.id,
              direction: route.direction,
              mode: route.mode,
              laps: finalLaps,
              rulesetVersion: CURRENT_RULESET,
              view: 'overall',
            },
            { runId: recordRes.runId, totalTime: playerFinish, carId: p.spec.id, tuningId }
          );
          if (overallRec) saveTasks.push(()=>saveGhostRecordingV2(overallRec));
        }
        if (recordRes.isNewBestRaceStock) {
          const stockRec = this.ghostRecorder.buildRecordingV2(
            {
              trackId: route.trackId,
              routeId: route.id,
              direction: route.direction,
              mode: route.mode,
              laps: finalLaps,
              rulesetVersion: CURRENT_RULESET,
              view: 'stock',
            },
            { runId: recordRes.runId, totalTime: playerFinish, carId: p.spec.id, tuningId }
          );
          if (stockRec) saveTasks.push(()=>saveGhostRecordingV2(stockRec));
        }
        saveGhosts = () => {
          void Promise.all(saveTasks.map(save=>save())).then(flags=>{
            if (flags.some(Boolean)) this.resultsUI.markGhostSaved(recordRes.runId);
          });
        };
      }

      const unlockedCosmeticIds = official && policy.progressionEligible ? cosmeticManager.syncFromRecords(true) : [];
      const crPayout =
        official && policy.progressionEligible
          ? currencyManager.awardRacePayout({
              distanceKm,
              rank: p.rank,
              difficulty: settledDifficulty,
              raceMode: route.mode,
              driftMeters: Math.max(p.longestDriftMeters, p.completedDrifts * 60),
              completedDrifts: p.completedDrifts,
              isNewBest: Boolean(recordRes?.isNewBestRace || (!isSoloSector && recordRes?.isNewBestLap)),
              isFirstConquer: Boolean(recordRes?.isNewBestRace && recordRes?.previousBestRace === null),
              medal,
              licensePassed,
              isFirstGold: route.mode === 'time-trial' && medal === 'gold' && !wasGoldBefore,
              isFirstLicense: route.mode === 'license' && licensePassed && !wasLicensePassedBefore,
              assistMul: assistBonus.multiplier,
              assistBonusPct: assistBonus.bonusPct,
              isPurist: assistBonus.isPurist,
            })
          : undefined;
      return {recordRes, masteryRes, unlockedCosmeticIds, crPayout};
    };
    const settled = liveProfile && official && (policy.recordEligible || policy.progressionEligible)
      ? liveProfile.settle(this.settlementId, settle) : settle();
    if (settled) saveGhosts();
    const {recordRes, masteryRes, unlockedCosmeticIds, crPayout} = settled ?? {
      recordRes:null, masteryRes:null, unlockedCosmeticIds:[], crPayout:undefined,
    };
    const unlockedAchievements =
      settled && liveProfile && official && policy.progressionEligible
        ? liveProfile.evaluateAchievements({
            trackId: route.trackId,
            routeId: route.id,
            direction: route.direction,
            mode: route.mode,
            carId: p.spec.id as CarId,
            rank: p.rank,
            topSpeedKmh: p.topSpeedKmh,
            longestDriftMeters: p.longestDriftMeters,
            completedDrifts: p.completedDrifts,
            medal,
            licensePassed,
            difficulty: settledDifficulty,
            steeringAssist: settledSteeringAssist,
            assistMask,
            isStock: this.raceIsStock,
          })
        : [];
    for (const a of unlockedAchievements) {
      this.hud.pushCallout(
        t('achToastUnlocked', {
          name: i18n.isZh ? a.nameZh : a.nameEn,
          cr: formatCredits(a.rewardCr),
        }),
        'gold'
      );
    }
    if (crPayout) crPayout.newBalance = currencyManager.getBalance();

    const results: RaceResults = {
      unofficial: !official || !policy.recordEligible,
      saveFailed: !settled,
      runId: recordRes?.runId,
      trackId: route.trackId,
      routeId: route.id,
      routeName: i18n.isZh ? route.nameZh : route.nameEn,
      raceMode: route.mode,
      routeKind: route.kind,
      direction: route.direction,
      rank: p.rank,
      totalRacers: this.racers.length,
      totalTime: playerFinish,
      bestLapTime: bestLap,
      topSpeedKmh: p.topSpeedKmh,
      longestDriftMeters: p.longestDriftMeters,
      totalAirTime: p.totalAirTime,
      styleScore: p.styleScore,
      standings,
      isNewBestLap: !isSoloSector && recordRes?.isNewBestLap,
      isNewBestRace: recordRes?.isNewBestRace,
      previousBestLap: recordRes?.previousBestLap,
      previousBestRace: recordRes?.previousBestRace,
      medal,
      targetTimes: route.targetTimes,
      licensePassed,
      licenseDrifts: p.completedDrifts,
      licenseMinDrifts: route.licenseGoals?.minDrifts,
      unlockedAchievements: unlockedAchievements.map((a) => ({
        id: a.id,
        icon: a.icon,
        nameZh: a.nameZh,
        nameEn: a.nameEn,
        rewardCr: a.rewardCr,
      })),
      licenseWallHits: p.heavyWallHits,
      licenseMaxWallHits: route.licenseGoals?.maxHeavyWallHits,
      licenseTargetTimeSec: route.licenseGoals?.targetTimeSec,
      unlockedCosmeticIds,
      masteryXpGained: masteryRes?.xpGained,
      masteryLevel: masteryRes?.newLevel,
      masteryLeveledUp: masteryRes?.leveledUp,
      masteryTitle: i18n.isZh ? masteryRes?.info.titleZh : masteryRes?.info.titleEn,
      ghostSaved: false,
      crPayout,
    };

    this.resultsUI.show(results);
  }

  public setAdActive(active: boolean) {
    this.audio.setAdActive(active);
  }

  public openSaveSettings() {
    this.audio.unlock();
    this.settingsUI.open('save');
  }

  public dispose(): void {
    this.disposed = true;
    this.benchmarkBack?.();
    cancelAnimationFrame(this.animFrameId);
    if (this.resizeRafId !== 0) {
      cancelAnimationFrame(this.resizeRafId);
      this.resizeRafId = 0;
    }
    this.cleanupHudPreviewOverlay(false);
    this.hudLayoutEditor.dispose();
    this.unsubscribeProfile?.();
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('orientationchange', this.onResize);
    window.visualViewport?.removeEventListener('resize', this.onResize);
    screen.orientation?.removeEventListener?.('change', this.onResize);
    document.removeEventListener('fullscreenchange', this.onResize);
    document.removeEventListener('webkitfullscreenchange', this.onResize);
    this.showroomStage.dispose();
    this.sunShadows.dispose();
    this.worldLighting.dispose();
    this.clearRacers();
    this.cancelLobbyBuild();
    this.clearRecentWorlds();
    this.clearShowcaseCache();
    disposeRoadTextures();
    disposeCityAtlases();
    this.trackBuild?.dispose();
    this.sceneryBuild?.dispose();
    this.destructibles?.dispose();
    this.ghostVisual?.dispose();
    this.particles.dispose();
    this.skidMarks.dispose();
    this.disposePipeline();
    this.audio.dispose();
    this.studio.dispose();
    this.renderer.dispose();
  }
}
