export type LightingRegime =
  | 'DAYLIGHT'
  | 'GOLDEN_DUSK'
  | 'MOONLIT_NIGHT'
  | 'URBAN_NIGHT_AND_TUNNEL';

export type ShowroomVariant = 'bay' | 'dark' | 'light';

export interface BloomRegimeSpec {
  readonly threshold: number;
  readonly softThreshold: number;
  readonly knee: number;
  readonly strength: number;
  readonly softStrength: number;
  readonly radius: number;
  readonly softRadius: number;
}

export interface PhotometryRegimeBudget {
  readonly regime: LightingRegime;
  readonly skyZenithY: readonly [number, number];
  readonly skyHorizonY: readonly [number, number];
  readonly pollutionDomeMaxY: number;
  readonly waterReflectionP95MaxY: number;
  readonly asphaltAlbedoY: readonly [number, number];
  readonly lampDiffuseMaxDeltaY: number;
  readonly lampSpecularMaxDeltaY: number;
  readonly glassReflectionP99MaxY: number;
  readonly litInteriorY: readonly [number, number];
  readonly signageEmissionCeilingY: number;
  readonly cityGroundEmissionCeilingY: number;
  readonly envIntensityRange: readonly [number, number];
  readonly rimIntensityRange: readonly [number, number];
  readonly exposureRange: readonly [number, number];
  readonly bloom: BloomRegimeSpec;
}

export interface ShowroomPhotometryProfile {
  readonly variant: ShowroomVariant;
  readonly backgroundHex: number;
  readonly fogDensity: number;
  readonly envIntensity: number;
  readonly exposure: number;
  readonly hemiSkyHex: number;
  readonly hemiGroundHex: number;
  readonly hemiIntensity: number;
  readonly keyHex: number;
  readonly keyIntensity: number;
  readonly rimHex: number;
  readonly rimIntensity: number;
  readonly pointIntensities: readonly [number, number];
}

/**
 * Global photometric invariants enforced across every shader, material and track.
 * All Y values are scene-linear Rec.709 relative luminance before exposure & ACES.
 */
export const GLOBAL_PHOTOMETRY_INVARIANTS = {
  iblClampKnee: 16,
  iblClampMax: 32,
  urbanHorizonToZenithMaxRatio: 6.0,
  horizonDiscontinuityMaxRatio: 1.25,
  lampSpecToDiffuseMaxRatio: 0.4,
  userBrightnessRange: [0.8, 1.4] as readonly [number, number],
  garageEnvIntensityRange: [1.15, 1.38] as readonly [number, number],
  garageHemiIntensityRange: [1.42, 2.15] as readonly [number, number],
  garageKeyIntensityRange: [2.05, 2.35] as readonly [number, number],
  garageRimIntensityRange: [1.05, 1.5] as readonly [number, number],
  garageExposureRange: [1.08, 1.18] as readonly [number, number],
} as const;

export const PHOTOMETRY_REGIMES: Readonly<Record<LightingRegime, PhotometryRegimeBudget>> = {
  DAYLIGHT: {
    regime: 'DAYLIGHT',
    skyZenithY: [0.25, 0.6],
    skyHorizonY: [0.45, 1.0],
    pollutionDomeMaxY: 0,
    waterReflectionP95MaxY: 0.65,
    asphaltAlbedoY: [0.02, 0.04],
    lampDiffuseMaxDeltaY: 0,
    lampSpecularMaxDeltaY: 0,
    glassReflectionP99MaxY: 0.85,
    litInteriorY: [0.015, 0.1],
    signageEmissionCeilingY: 0.45,
    cityGroundEmissionCeilingY: 0.12,
    envIntensityRange: [0.58, 0.68],
    rimIntensityRange: [0.28, 0.34],
    exposureRange: [1.14, 1.16],
    bloom: {
      threshold: 1.22,
      softThreshold: 1.26,
      knee: 0.5,
      strength: 0.16,
      softStrength: 0.13,
      radius: 0.27,
      softRadius: 0.22,
    },
  },
  GOLDEN_DUSK: {
    regime: 'GOLDEN_DUSK',
    skyZenithY: [0.07, 0.24],
    skyHorizonY: [0.2, 0.65],
    pollutionDomeMaxY: 0.012,
    waterReflectionP95MaxY: 0.42,
    asphaltAlbedoY: [0.02, 0.04],
    lampDiffuseMaxDeltaY: 0.024,
    lampSpecularMaxDeltaY: 0.0085,
    glassReflectionP99MaxY: 0.42,
    litInteriorY: [0.12, 0.56],
    signageEmissionCeilingY: 0.75,
    cityGroundEmissionCeilingY: 0.24,
    envIntensityRange: [0.34, 0.36],
    rimIntensityRange: [0.40, 0.42],
    exposureRange: [1.00, 1.02],
    bloom: {
      threshold: 1.06,
      softThreshold: 1.10,
      knee: 0.45,
      strength: 0.23,
      softStrength: 0.18,
      radius: 0.27,
      softRadius: 0.22,
    },
  },
  MOONLIT_NIGHT: {
    regime: 'MOONLIT_NIGHT',
    skyZenithY: [0.004, 0.02],
    skyHorizonY: [0.015, 0.055],
    pollutionDomeMaxY: 0.008,
    waterReflectionP95MaxY: 0.055,
    asphaltAlbedoY: [0.02, 0.04],
    lampDiffuseMaxDeltaY: 0.032,
    lampSpecularMaxDeltaY: 0.0115,
    glassReflectionP99MaxY: 0.28,
    litInteriorY: [0.12, 0.68],
    signageEmissionCeilingY: 0.9,
    cityGroundEmissionCeilingY: 0.32,
    envIntensityRange: [0.26, 0.31],
    rimIntensityRange: [0.48, 0.62],
    exposureRange: [0.98, 1.00],
    bloom: {
      threshold: 0.98,
      softThreshold: 1.02,
      knee: 0.4,
      strength: 0.30,
      softStrength: 0.24,
      radius: 0.27,
      softRadius: 0.22,
    },
  },
  URBAN_NIGHT_AND_TUNNEL: {
    regime: 'URBAN_NIGHT_AND_TUNNEL',
    skyZenithY: [0.006, 0.025],
    skyHorizonY: [0.035, 0.095],
    pollutionDomeMaxY: 0.020,
    waterReflectionP95MaxY: 0.12,
    asphaltAlbedoY: [0.02, 0.04],
    lampDiffuseMaxDeltaY: 0.03,
    lampSpecularMaxDeltaY: 0.0105,
    glassReflectionP99MaxY: 0.30,
    litInteriorY: [0.18, 0.96],
    signageEmissionCeilingY: 1.2,
    cityGroundEmissionCeilingY: 0.38,
    envIntensityRange: [0.28, 0.31],
    rimIntensityRange: [0.56, 0.60],
    exposureRange: [0.99, 1.01],
    bloom: {
      threshold: 1.00,
      softThreshold: 1.04,
      knee: 0.4,
      strength: 0.34,
      softStrength: 0.27,
      radius: 0.26,
      softRadius: 0.22,
    },
  },
};

/**
 * CIE 088-informed continuous high-speed tunnel photometry contract.
 * Applies uniformly across all 7 circuits / 11 tunnel zones.
 */
export const TUNNEL_PHOTOMETRY = {
  asphaltInteriorY: [0.014, 0.038] as readonly [number, number],
  daylightOutdoorReferenceY: 0.065,
  daylightInteriorMaxY: 0.038,
  vaultConcreteY: [0.035, 0.105] as readonly [number, number],
  ledDiffuserY: [0.85, 1.35] as readonly [number, number],
  amberStripY: [0.22, 0.42] as readonly [number, number],
  urbanLedTargetY: 1.15,
  mountainLedTargetY: 1.05,
  amberStripTargetY: 0.32,
  maxLongitudinalRipple: 1.15,
  maxMichelsonModulation: (1.15 - 1) / (1.15 + 1),
  maxScreeningBandModulation: 0.03,
  screeningBandHz: [2.5, 15.0] as readonly [number, number],
  railOffsetM: 5.5,
  roadTransverse: {
    baseIrradiance: 0.34,
    railIrradiance: 0.12,
    lateralFalloff: 0.036,
    grazingSpecGain: 0.0018,
    amberEdgeFalloff: 0.58,
    amberEdgeGain: 0.10,
    amberSpecGain: 0.004,
  },
  roadTransverseByRegime: {
    DAYLIGHT: { baseIrradiance: 0.72, railIrradiance: 0.18, grazingSpecGain: 0.0015, amberEdgeGain: 0.055 },
    GOLDEN_DUSK: { baseIrradiance: 0.40, railIrradiance: 0.12, grazingSpecGain: 0.0015, amberEdgeGain: 0.070 },
    URBAN_NIGHT_AND_TUNNEL: { baseIrradiance: 0.34, railIrradiance: 0.12, grazingSpecGain: 0.0018, amberEdgeGain: 0.100 },
    MOONLIT_NIGHT: { baseIrradiance: 0.32, railIrradiance: 0.11, grazingSpecGain: 0.0015, amberEdgeGain: 0.070 },
  } as Readonly<Record<LightingRegime, {
    readonly baseIrradiance: number;
    readonly railIrradiance: number;
    readonly grazingSpecGain: number;
    readonly amberEdgeGain: number;
  }>>,
  outdoorOcclusionByRegime: {
    DAYLIGHT: 0.94,
    GOLDEN_DUSK: 0.85,
    URBAN_NIGHT_AND_TUNNEL: 0.72,
    MOONLIT_NIGHT: 0.68,
  } as Readonly<Record<LightingRegime, number>>,
  portal: {
    approachM: 35,
    thresholdM: 45,
    transitionM: 100,
    exitM: 70,
    minInteriorFraction: 0.2,
    presenceHalfSpanM: 18,
    streetlightExclusionM: 18,
  },
  thresholdBoostByRegime: {
    DAYLIGHT: 1.10,
    GOLDEN_DUSK: 1.06,
    MOONLIT_NIGHT: 1.0,
    URBAN_NIGHT_AND_TUNNEL: 1.0,
  } as Readonly<Record<LightingRegime, number>>,
  exitBoostByRegime: {
    DAYLIGHT: 1.06,
    GOLDEN_DUSK: 1.03,
    MOONLIT_NIGHT: 1.0,
    URBAN_NIGHT_AND_TUNNEL: 1.0,
  } as Readonly<Record<LightingRegime, number>>,
} as const;

export const SHOWROOM_PHOTOMETRY: Readonly<Record<ShowroomVariant, ShowroomPhotometryProfile>> = {
  bay: {
    variant: 'bay',
    backgroundHex: 0x131b29,
    fogDensity: 0.017,
    envIntensity: 1.38,
    exposure: 1.18,
    hemiSkyHex: 0xeaf3ff,
    hemiGroundHex: 0x3a4a63,
    hemiIntensity: 1.85,
    keyHex: 0xfff7ed,
    keyIntensity: 2.05,
    rimHex: 0xbbe4ff,
    rimIntensity: 1.45,
    pointIntensities: [1.15, 1.05],
  },
  dark: {
    variant: 'dark',
    backgroundHex: 0x070b14,
    fogDensity: 0.018,
    envIntensity: 1.32,
    exposure: 1.16,
    hemiSkyHex: 0xbedeff,
    hemiGroundHex: 0x162134,
    hemiIntensity: 1.42,
    keyHex: 0xfff4e6,
    keyIntensity: 2.15,
    rimHex: 0x38bdf8,
    rimIntensity: 1.5,
    pointIntensities: [1.0, 1.2],
  },
  light: {
    variant: 'light',
    backgroundHex: 0xdbe3ee,
    fogDensity: 0.0085,
    envIntensity: 1.15,
    exposure: 1.08,
    hemiSkyHex: 0xffffff,
    hemiGroundHex: 0x7b8899,
    hemiIntensity: 1.63,
    keyHex: 0xffffff,
    keyIntensity: 2.15,
    rimHex: 0xdbeafe,
    rimIntensity: 1.27,
    pointIntensities: [0.45, 0.45],
  },
};

/**
 * v3.2 Real-time lighting interaction budgets (scene-linear Rec.709 Y).
 */
export const INTERACTION_PHOTOMETRY = {
  vehicleLampSpecularMaxY: 0.85,
  vehicleTunnelSpecularMaxY: 1.15,
  vehicleDiffuseWrapMaxY: 0.045,
  headlightAsphaltMaxY: 0.105,
  headlightDaylightTunnelAsphaltMaxY: 0.005,
  headlightAsphaltSpecMaxY: 0.032,
  headlightPaintMaxY: 0.30,
  headlightSteelMaxY: 0.16,
  cyberHeadlightAsphaltMaxY: 0.058,
  cyberHeadlightAsphaltSpecMaxY: 0.022,
  cyberHeadlightPaintMaxY: 0.46,
  cyberRailReflKneeY: 0.028,
  cyberRailReflMaxY: 0.050,
  retroStudReturnMaxY: 1.25,
  streetlightMistMaxY: 0.018,
} as const;
