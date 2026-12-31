import type { TrackTheme } from '../../types';
import {
  GLOBAL_PHOTOMETRY_INVARIANTS,
  PHOTOMETRY_REGIMES,
  SHOWROOM_PHOTOMETRY,
  TUNNEL_PHOTOMETRY,
  type LightingRegime,
  type PhotometryRegimeBudget,
  type ShowroomPhotometryProfile,
  type ShowroomVariant,
} from './PhotometrySpec';

export type BloomQualityMode = 'off' | 'soft' | 'cinematic';

export interface ResolvedBloomSettings {
  readonly enabled: boolean;
  readonly threshold: number;
  readonly knee: number;
  readonly strength: number;
  readonly radius: number;
}

export interface ResolvedLuminanceLimit {
  readonly knee: number;
  readonly ceiling: number;
}

export interface ResolvedTrackPhotometry {
  readonly theme: TrackTheme;
  readonly regime: LightingRegime;
  readonly isDaytime: boolean;
  readonly budget: PhotometryRegimeBudget;
  readonly bloom: ResolvedBloomSettings;
  readonly lampDiffuseLimit: ResolvedLuminanceLimit;
  readonly lampSpecularLimit: ResolvedLuminanceLimit;
  readonly interiorLimit: ResolvedLuminanceLimit;
  readonly cityGroundLimit: ResolvedLuminanceLimit;
  readonly waterReflectionLimit: ResolvedLuminanceLimit;
  readonly tunnelThresholdBoost: number;
  readonly tunnelExitBoost: number;
}

export interface LookProfile {
  readonly contrast: number;
  readonly vibrance: number;
  readonly shadowTint: readonly [number, number, number];
}

const SHOWROOM_LOOK_PROFILE: LookProfile = Object.freeze({
  contrast: 0,
  vibrance: 0,
  shadowTint: Object.freeze([1, 1, 1] as const),
});

const CYBER_LOOK_PROFILE: LookProfile = Object.freeze({
  contrast: 0.13,
  vibrance: 0.17,
  shadowTint: Object.freeze([0.97, 0.99, 1.04] as const),
});

const DAYLIGHT_LOOK_PROFILE: LookProfile = Object.freeze({
  contrast: 0.08,
  vibrance: 0.14,
  shadowTint: Object.freeze([1.0, 1.0, 1.0] as const),
});

const DUSK_LOOK_PROFILE: LookProfile = Object.freeze({
  contrast: 0.10,
  vibrance: 0.13,
  shadowTint: Object.freeze([0.98, 0.97, 1.03] as const),
});

const TOUGE_LOOK_PROFILE: LookProfile = Object.freeze({
  contrast: 0.08,
  vibrance: 0.09,
  shadowTint: Object.freeze([0.98, 0.99, 1.02] as const),
});

const SHOWROOM_BLOOM_OFF: ResolvedBloomSettings = Object.freeze({
  enabled: false,
  threshold: 1.18,
  knee: 0.45,
  strength: 0,
  radius: 0.24,
});

const SHOWROOM_BLOOM_SOFT: ResolvedBloomSettings = Object.freeze({
  enabled: true,
  threshold: 1.22,
  knee: 0.45,
  strength: 0.14,
  radius: 0.22,
});

const SHOWROOM_BLOOM_CINEMATIC: ResolvedBloomSettings = Object.freeze({
  enabled: true,
  threshold: 1.18,
  knee: 0.45,
  strength: 0.18,
  radius: 0.24,
});

export function isCyberNightTrack(theme: TrackTheme): boolean {
  return theme === 'coaster' || theme === 'city' || theme === 'tunnel' || theme === 'fjord';
}

export function resolveLookProfile(theme: TrackTheme, isShowroom = false): LookProfile {
  if (isShowroom) return SHOWROOM_LOOK_PROFILE;
  if (isCyberNightTrack(theme)) return CYBER_LOOK_PROFILE;
  const regime = resolveLightingRegime(theme);
  if (regime === 'DAYLIGHT') return DAYLIGHT_LOOK_PROFILE;
  if (regime === 'GOLDEN_DUSK') return DUSK_LOOK_PROFILE;
  return TOUGE_LOOK_PROFILE;
}

export function resolveShowroomBloomSettings(mode: BloomQualityMode = 'cinematic'): ResolvedBloomSettings {
  if (mode === 'off') return SHOWROOM_BLOOM_OFF;
  return mode === 'soft' ? SHOWROOM_BLOOM_SOFT : SHOWROOM_BLOOM_CINEMATIC;
}

export function resolveLightingRegime(theme: TrackTheme): LightingRegime {
  switch (theme) {
    case 'manx':
    case 'nujiang':
    case 'canyon':
    case 'dune':
    case 'sakura':
      return 'DAYLIGHT';
    case 'bridge':
    case 'island':
      return 'GOLDEN_DUSK';
    case 'akina':
    case 'mountain':
    case 'fjord':
    case 'coaster':
      return 'MOONLIT_NIGHT';
    case 'city':
    case 'tunnel':
    default:
      return 'URBAN_NIGHT_AND_TUNNEL';
  }
}

export function resolveBloomSettings(
  theme: TrackTheme,
  mode: BloomQualityMode = 'cinematic'
): ResolvedBloomSettings {
  const regime = resolveLightingRegime(theme);
  const spec = PHOTOMETRY_REGIMES[regime].bloom;
  if (mode === 'off') {
    return {
      enabled: false,
      threshold: spec.threshold,
      knee: spec.knee,
      strength: 0,
      radius: spec.radius,
    };
  }
  const soft = mode === 'soft';
  const cyberNeon = theme === 'coaster' || theme === 'city' || theme === 'tunnel';
  const strengthBoost = cyberNeon ? (soft ? 0.05 : 0.09) : 0;
  const radius = cyberNeon ? (soft ? 0.28 : 0.34) : (soft ? spec.softRadius : spec.radius);
  return {
    enabled: true,
    threshold: soft ? spec.softThreshold : spec.threshold,
    knee: spec.knee,
    strength: (soft ? spec.softStrength : spec.strength) + strengthBoost,
    radius,
  };
}

export function resolveTrackPhotometry(
  theme: TrackTheme,
  bloomMode: BloomQualityMode = 'cinematic'
): ResolvedTrackPhotometry {
  const regime = resolveLightingRegime(theme);
  const budget = PHOTOMETRY_REGIMES[regime];
  const interiorCeil = budget.litInteriorY[1];
  const interiorKnee = Math.min(interiorCeil * 0.72, Math.max(budget.litInteriorY[0], interiorCeil * 0.65));
  const groundCeil = budget.cityGroundEmissionCeilingY;
  const waterCeil = budget.waterReflectionP95MaxY;
  const diffCeil = Math.max(budget.lampDiffuseMaxDeltaY, 0.0001);
  const specCeil = Math.min(
    budget.lampSpecularMaxDeltaY,
    budget.lampDiffuseMaxDeltaY * GLOBAL_PHOTOMETRY_INVARIANTS.lampSpecToDiffuseMaxRatio
  );

  return {
    theme,
    regime,
    isDaytime: regime === 'DAYLIGHT',
    budget,
    bloom: resolveBloomSettings(theme, bloomMode),
    lampDiffuseLimit: { knee: diffCeil * 0.72, ceiling: diffCeil },
    lampSpecularLimit: { knee: Math.max(specCeil * 0.7, 0.0001), ceiling: Math.max(specCeil, 0.0001) },
    interiorLimit: { knee: interiorKnee, ceiling: interiorCeil },
    cityGroundLimit: { knee: groundCeil * 0.62, ceiling: groundCeil },
    waterReflectionLimit: { knee: waterCeil * 0.72, ceiling: waterCeil },
    tunnelThresholdBoost: TUNNEL_PHOTOMETRY.thresholdBoostByRegime[regime],
    tunnelExitBoost: TUNNEL_PHOTOMETRY.exitBoostByRegime[regime],
  };
}

export function resolveShowroomPhotometry(variant: ShowroomVariant): ShowroomPhotometryProfile {
  return SHOWROOM_PHOTOMETRY[variant];
}

export function computeUserExposure(baseExposure: number, userBrightness: number): number {
  const [minB, maxB] = GLOBAL_PHOTOMETRY_INVARIANTS.userBrightnessRange;
  const clamped = Math.max(minB, Math.min(maxB, Number.isFinite(userBrightness) ? userBrightness : 1));
  return baseExposure * clamped;
}
