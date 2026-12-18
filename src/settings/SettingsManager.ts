import { CameraMode } from '../types';
import {
  cloneLayoutConfig,
  createDefaultHudLayoutConfig,
  HUD_DEFAULT_EDGE_INSET,
  HUD_MAX_EDGE_INSET,
  HUD_MIN_EDGE_INSET,
  HudCustomSlotId,
  HudLayoutConfig,
  HudLayoutId,
  HudLayoutProfile,
  normalizeHudLayoutConfig,
  normalizeLayoutProfile,
} from './TouchHudLayout';

export type QualityPreset = 'low' | 'medium' | 'high' | 'ultra' | 'custom';
export type AntiAliasingMode = 'off' | 'smaa' | 'msaa2' | 'msaa4_smaa';
export type BloomMode = 'off' | 'soft' | 'cinematic';
export type ParticleQuality = 'low' | 'medium' | 'high';
export type DrawDistanceMode = 'near' | 'medium' | 'far';
export type FpsCap = 30 | 60 | 90 | 120 | 0;
export type SteerMode = 'joystick' | 'buttons' | 'tilt';
export type SteeringAssistMode = 'standard' | 'sport' | 'manual';
export type NitroIntensityMode = 'standard' | 'smooth' | 'gentle';
export type AIDifficulty = 'rookie' | 'pro' | 'expert' | 'apex';

export interface GraphicsSettings {
  qualityPreset: QualityPreset;
  resolutionScale: number; // 0.7 | 0.85 | 1.0 | 1.25 | 1.5
  fpsCap: FpsCap;
  antiAliasing: AntiAliasingMode;
  bloom: BloomMode;
  particles: ParticleQuality;
  drawDistance: DrawDistanceMode;
  brightness: number; // 0.8..1.4 (1.0 = calibrated default exposure)
  showFps: boolean;
}

export interface ControlSettings {
  steerMode: SteerMode;
  steeringAssist: SteeringAssistMode;
  speedAssist: boolean;
  nitroIntensity: NitroIntensityMode;
  autoThrottle: boolean;
  steerSensitivity: number; // 0.7..1.4
  buttonScale: number;      // 0.8..1.25
  buttonOpacity: number;    // 0.45..1.0
  edgeInsetPx: number;      // 0..56 full-screen bezel safe margin
  haptics: boolean;
  defaultCamera: CameraMode;
  aiDifficulty: AIDifficulty;
  showGhost: boolean;
  hudLayout: HudLayoutConfig;
}

export interface AudioSettings {
  masterVolume: number; // 0..1
  sfxVolume: number;    // 0..1
  musicVolume: number;  // 0..1
}

export interface GameSettings {
  graphics: GraphicsSettings;
  controls: ControlSettings;
  audio: AudioSettings;
}

const STORAGE_KEY = 'neon_apex_settings_v3';
const LEGACY_STORAGE_KEY = 'neon_apex_settings_v2';

export function isMobileDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const uaMob = /Android|iPhone|iPad|iPod|Mobile|HarmonyOS|MicroMessenger/i.test(ua);
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const smallEdge = Math.min(window.innerWidth || 1280, window.innerHeight || 800) <= 720;
  return uaMob || coarse || smallEdge;
}

export function detectRecommendedPreset(): Exclude<QualityPreset, 'custom'> {
  if (!isMobileDevice()) {
    // Preserve full desktop WebGL2 fidelity (4x MSAA + HDR Bloom + SMAA) by default!
    return 'ultra';
  }

  const cores = navigator.hardwareConcurrency || 4;
  const memGb = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 4;

  // Inspect WebGL GPU renderer string if available
  let gpuTier: 'low' | 'mid' | 'high' = 'mid';
  try {
    const c = document.createElement('canvas');
    const gl = (c.getContext('webgl2') || c.getContext('webgl')) as WebGLRenderingContext | null;
    if (gl) {
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      const renderer = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '') : '';
      if (/Adreno\s*\(TM\)\s*(7[3-9]\d|8\d\d)|Apple\s+GPU|Immortalis|Xclipse|Mali-G7(1[0-9]|2\d)/i.test(renderer)) {
        gpuTier = 'high';
      } else if (/Adreno\s*\(TM\)\s*([3-5]\d\d|61\d)|Mali-G[35]\d|Mali-T\d+|PowerVR|SwiftShader|llvmpipe/i.test(renderer)) {
        gpuTier = 'low';
      }
      // Immediately release the probe WebGL context so Android WebView never wastes a context slot
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  } catch {
    // Fallback to cores/memory heuristics
  }

  if (gpuTier === 'low' || cores <= 4 || memGb <= 3) return 'low';
  if (gpuTier === 'high' && cores >= 6 && memGb >= 6) return 'high';
  return 'medium';
}

export function buildPresetGraphics(
  preset: Exclude<QualityPreset, 'custom'>,
  showFps = false,
  brightness = 1.0
): GraphicsSettings {
  const mobile = isMobileDevice();
  switch (preset) {
    case 'low':
      return {
        qualityPreset: 'low',
        resolutionScale: 0.75,
        fpsCap: 60,
        antiAliasing: 'off',
        bloom: 'off',
        particles: 'low',
        drawDistance: 'near',
        brightness,
        showFps,
      };
    case 'medium':
      return {
        qualityPreset: 'medium',
        resolutionScale: 1.0,
        fpsCap: 60,
        antiAliasing: mobile ? 'off' : 'smaa',
        bloom: mobile ? 'off' : 'soft',
        particles: 'medium',
        drawDistance: 'medium',
        brightness,
        showFps,
      };
    case 'high':
      return {
        qualityPreset: 'high',
        resolutionScale: 1.25,
        fpsCap: 0,
        // On mobile WebView, single-pass Direct Render + WebGL2 hardware MSAA avoids
        // 11-pass HalfFloat UnrealBloomPass overhead, delivering locked 90-120Hz fluidity!
        antiAliasing: mobile ? 'off' : 'msaa2',
        bloom: mobile ? 'off' : 'soft',
        particles: 'high',
        drawDistance: mobile ? 'medium' : 'far',
        brightness,
        showFps,
      };
    case 'ultra':
    default:
      return {
        qualityPreset: 'ultra',
        resolutionScale: 1.5,
        fpsCap: 0,
        antiAliasing: 'msaa4_smaa',
        bloom: 'cinematic',
        particles: 'high',
        drawDistance: 'far',
        brightness,
        showFps,
      };
  }
}

export function createDefaultSettings(): GameSettings {
  const preset = detectRecommendedPreset();
  return {
    graphics: buildPresetGraphics(preset, false),
    controls: {
      steerMode: isMobileDevice() ? 'buttons' : 'joystick',
      steeringAssist: 'standard',
      speedAssist: false,
      nitroIntensity: 'standard',
      autoThrottle: true,
      steerSensitivity: 1.0,
      buttonScale: 1.0,
      buttonOpacity: 0.92,
      edgeInsetPx: isMobileDevice() ? HUD_DEFAULT_EDGE_INSET : 0,
      haptics: true,
      defaultCamera: 'CHASE',
      aiDifficulty: 'pro',
      showGhost: true,
      hudLayout: createDefaultHudLayoutConfig(),
    },
    audio: {
      masterVolume: 0.75,
      sfxVolume: 0.85,
      musicVolume: 0.48,
    },
  };
}

export function drawDistanceToFar(mode: DrawDistanceMode): number {
  const mobile = isMobileDevice();
  if (mode === 'near') return mobile ? 1400 : 1800;
  if (mode === 'medium') return mobile ? 2600 : 4200;
  return mobile ? 5600 : 9800;
}

type SettingsChangeSection = 'graphics' | 'controls' | 'audio' | 'all';
type SettingsListener = (settings: GameSettings, section: SettingsChangeSection, transient?: boolean) => void;

const VALID_STEER_MODES: readonly SteerMode[] = ['joystick', 'buttons', 'tilt'];
const VALID_ASSIST_MODES: readonly SteeringAssistMode[] = ['standard', 'sport', 'manual'];
const VALID_NITRO_INTENSITIES: readonly NitroIntensityMode[] = ['standard', 'smooth', 'gentle'];
const VALID_AI_DIFFS: readonly AIDifficulty[] = ['rookie', 'pro', 'expert', 'apex'];
const VALID_CAMS: readonly CameraMode[] = ['CHASE', 'HOOD'];

function clampNum(raw: unknown, min: number, max: number, fallback: number): number {
  const n = typeof raw === 'number' ? raw : Number(raw);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

export function normalizeControlSettings(
  raw: Partial<ControlSettings> | undefined,
  fallback: ControlSettings
): ControlSettings {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    steerMode: VALID_STEER_MODES.includes(src.steerMode as SteerMode) ? (src.steerMode as SteerMode) : fallback.steerMode,
    steeringAssist: VALID_ASSIST_MODES.includes(src.steeringAssist as SteeringAssistMode)
      ? (src.steeringAssist as SteeringAssistMode)
      : fallback.steeringAssist,
    speedAssist: typeof src.speedAssist === 'boolean' ? src.speedAssist : fallback.speedAssist,
    nitroIntensity: VALID_NITRO_INTENSITIES.includes(src.nitroIntensity as NitroIntensityMode)
      ? (src.nitroIntensity as NitroIntensityMode)
      : fallback.nitroIntensity,
    autoThrottle: typeof src.autoThrottle === 'boolean' ? src.autoThrottle : fallback.autoThrottle,
    steerSensitivity: clampNum(src.steerSensitivity, 0.7, 1.4, fallback.steerSensitivity),
    buttonScale: clampNum(src.buttonScale, 0.8, 1.25, fallback.buttonScale),
    buttonOpacity: clampNum(src.buttonOpacity, 0.45, 1.0, fallback.buttonOpacity),
    edgeInsetPx: Math.round(clampNum(src.edgeInsetPx, HUD_MIN_EDGE_INSET, HUD_MAX_EDGE_INSET, fallback.edgeInsetPx)),
    haptics: typeof src.haptics === 'boolean' ? src.haptics : fallback.haptics,
    defaultCamera: VALID_CAMS.includes(src.defaultCamera as CameraMode) ? (src.defaultCamera as CameraMode) : fallback.defaultCamera,
    aiDifficulty: VALID_AI_DIFFS.includes(src.aiDifficulty as AIDifficulty) ? (src.aiDifficulty as AIDifficulty) : fallback.aiDifficulty,
    showGhost: typeof src.showGhost === 'boolean' ? src.showGhost : fallback.showGhost,
    hudLayout: normalizeHudLayoutConfig(src.hudLayout ?? fallback.hudLayout),
  };
}

export class SettingsManager {
  private data: GameSettings;
  private readonly listeners = new Set<SettingsListener>();

  constructor() {
    this.data = this.load();
  }

  public get settings(): GameSettings {
    return this.data;
  }

  private load(): GameSettings {
    const def = createDefaultSettings();
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        // Migrate controls, audio, brightness & showFps from v2 while adopting v3's silky mobile graphics defaults
        const legacyRaw = localStorage.getItem(LEGACY_STORAGE_KEY);
        if (legacyRaw) {
          const legacy = JSON.parse(legacyRaw) as Partial<GameSettings>;
          const rawB = Number(legacy.graphics?.brightness);
          const migratedBrightness = Number.isFinite(rawB) ? Math.min(1.4, Math.max(0.8, rawB)) : 1.0;
          const migratedShowFps = Boolean(legacy.graphics?.showFps);
          return {
            graphics: isMobileDevice()
              ? { ...def.graphics, brightness: migratedBrightness, showFps: migratedShowFps }
              : { ...def.graphics, ...(legacy.graphics ?? {}), brightness: migratedBrightness },
            controls: normalizeControlSettings(legacy.controls, def.controls),
            audio: { ...def.audio, ...(legacy.audio ?? {}) },
          };
        }
        return def;
      }
      const parsed = JSON.parse(raw) as Partial<GameSettings>;
      const mergedGraphics = { ...def.graphics, ...(parsed.graphics ?? {}) };
      const rawBrightness = Number(mergedGraphics.brightness);
      mergedGraphics.brightness = Number.isFinite(rawBrightness)
        ? Math.min(1.4, Math.max(0.8, rawBrightness))
        : 1.0;
      return {
        graphics: mergedGraphics,
        controls: normalizeControlSettings(parsed.controls, def.controls),
        audio: { ...def.audio, ...(parsed.audio ?? {}) },
      };
    } catch {
      return def;
    }
  }

  private save(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.data));
    } catch {
      // Ignore storage failures
    }
  }

  private emit(section: SettingsChangeSection, transient = false): void {
    if (!transient) {
      this.save();
    }
    for (const cb of this.listeners) {
      cb(this.data, section, transient);
    }
  }

  public subscribe(listener: SettingsListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  public applyQualityPreset(preset: Exclude<QualityPreset, 'custom'>): void {
    const keepFps = this.data.graphics.showFps;
    const keepBrightness = this.data.graphics.brightness;
    this.data.graphics = buildPresetGraphics(preset, keepFps, keepBrightness);
    this.emit('graphics');
  }

  public autoDetectGraphics(): Exclude<QualityPreset, 'custom'> {
    const rec = detectRecommendedPreset();
    this.applyQualityPreset(rec);
    return rec;
  }

  public updateGraphics(patch: Partial<GraphicsSettings>): void {
    const keys = Object.keys(patch);
    const isMetaOnly =
      keys.length > 0 && keys.every((k) => k === 'showFps' || k === 'brightness');
    this.data.graphics = {
      ...this.data.graphics,
      ...patch,
      qualityPreset: isMetaOnly ? this.data.graphics.qualityPreset : (patch.qualityPreset ?? 'custom'),
    };
    this.emit('graphics');
  }

  public updateControls(patch: Partial<ControlSettings>, opts?: { transient?: boolean }): void {
    this.data.controls = normalizeControlSettings({ ...this.data.controls, ...patch }, this.data.controls);
    this.emit('controls', Boolean(opts?.transient));
  }

  public flushControls(): void {
    this.emit('controls', false);
  }

  public setActiveHudLayout(id: HudLayoutId): void {
    const next = cloneLayoutConfig(this.data.controls.hudLayout);
    next.activeId = id;
    this.updateControls({ hudLayout: next });
  }

  public saveCustomHudLayout(slotId: HudCustomSlotId, profile: HudLayoutProfile, activate = true): void {
    const next = cloneLayoutConfig(this.data.controls.hudLayout);
    next.customSlots[slotId] = normalizeLayoutProfile(slotId, { ...profile, id: slotId, updatedAtMs: Date.now() });
    if (activate) next.activeId = slotId;
    this.updateControls({ hudLayout: next });
  }

  public updateAudio(patch: Partial<AudioSettings>): void {
    this.data.audio = { ...this.data.audio, ...patch };
    this.emit('audio');
  }

  public resetAll(): void {
    this.data = createDefaultSettings();
    this.emit('all');
  }
}

export const settingsManager = new SettingsManager();
