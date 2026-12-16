import { getMechanicalPart, MECHANICAL_SLOTS, tuningModifiers, VehicleMechanicalLoadout } from './VehicleMechanicalLoadout';
import type { CarSpec } from '../types';
import type { BodyKitId, SpoilerId, VehicleVisualLoadout } from './VehicleVisualLoadout';

export type StatKey =
  | 'maxSpeed'
  | 'acceleration'
  | 'handling'
  | 'driftControl'
  | 'driftChargeRate'
  | 'nitroPower'
  | 'nitroCapacity';

export type PerformanceClass = 'C' | 'B' | 'A' | 'S1' | 'S2' | 'X';

export const PERFORMANCE_CLASS_ORDER: readonly PerformanceClass[] = ['C', 'B', 'A', 'S1', 'S2', 'X'];

export function getClassIndex(cls: PerformanceClass): number {
  return PERFORMANCE_CLASS_ORDER.indexOf(cls);
}

export interface PartStatModifiers {
  maxSpeed?: number;
  acceleration?: number;
  handling?: number;
  driftControl?: number;
  driftChargeRate?: number;
  nitroPower?: number;
  nitroCapacity?: number;
}

export interface StatBarRatings {
  speed: number;
  accel: number;
  handling: number;
  drift: number;
  nitro: number;
}

export type EffectiveCarSpec = CarSpec;

export interface PerformanceEvaluation {
  effectiveSpec: EffectiveCarSpec;
  pi: number;
  carClass: PerformanceClass;
  isStock: boolean;
  ratings: StatBarRatings;
  multipliers: Record<StatKey, number>;
}

export interface TradeoffTag {
  labelZh: string;
  labelEn: string;
  positive: boolean;
}

const STAT_KEYS: readonly StatKey[] = [
  'maxSpeed',
  'acceleration',
  'handling',
  'driftControl',
  'driftChargeRate',
  'nitroPower',
  'nitroCapacity',
];

/** Soft-cap ceilings for positive upgrade deltas via `C * tanh(deltaPos / C)` */
const POSITIVE_SOFT_CAPS: Record<StatKey, number> = {
  maxSpeed: 0.14,
  acceleration: 0.22,
  handling: 0.20,
  driftControl: 0.22,
  driftChargeRate: 0.25,
  nitroPower: 0.18,
  nitroCapacity: 0.25,
};

/** Realistic Aero Downforce vs Drag tradeoffs (Stage 0 stock = 0 across the board) */
export const SPOILER_MODIFIERS: Record<SpoilerId, PartStatModifiers> = {
  stock: {},
  'aero-fin': { maxSpeed: 0.02, handling: -0.01 },
  'gt-carbon': { handling: 0.04, maxSpeed: -0.015, driftControl: 0.02 },
  'cyber-blade': { handling: 0.04, maxSpeed: -0.015, driftControl: 0.02 },
  'time-attack': { handling: 0.07, maxSpeed: -0.025, driftControl: 0.03 },
  'swan-neck': { handling: 0.06, maxSpeed: -0.018, driftControl: 0.02 },
  'ducktail-carbon': { maxSpeed: 0.015, handling: -0.005, driftControl: 0.01 },
  'chassis-gt': { handling: 0.085, maxSpeed: -0.035, driftControl: 0.025 },
};

export const BODY_KIT_MODIFIERS: Record<BodyKitId, PartStatModifiers> = {
  stock: {},
  'carbon-street': { handling: 0.02, maxSpeed: -0.005, driftControl: 0.01 },
  'gt-wide': { handling: 0.04, maxSpeed: -0.012, driftControl: 0.02 },
};

export function getSpoilerTradeoffTags(id: SpoilerId): TradeoffTag[] {
  return formatModifierTags(SPOILER_MODIFIERS[id]);
}

export function getBodyKitTradeoffTags(id: BodyKitId): TradeoffTag[] {
  return formatModifierTags(BODY_KIT_MODIFIERS[id]);
}

function formatModifierTags(mod: PartStatModifiers): TradeoffTag[] {
  const tags: TradeoffTag[] = [];
  const map: [StatKey, string, string][] = [
    ['maxSpeed', '极速', 'SPD'],
    ['acceleration', '加速', 'ACC'],
    ['handling', '操控', 'HDL'],
    ['driftControl', '漂移', 'DRF'],
    ['nitroPower', '氮气', 'NOS'],
  ];
  for (const [k, zh, en] of map) {
    const v = mod[k];
    if (!v) continue;
    const pct = Math.round(v * 1000) / 10;
    const sign = pct > 0 ? '+' : '';
    tags.push({
      labelZh: `${zh} ${sign}${pct}%`,
      labelEn: `${en} ${sign}${pct}%`,
      positive: pct > 0,
    });
  }
  return tags;
}

export function classifyPI(pi: number): PerformanceClass {
  if (pi >= 950) return 'X';
  if (pi >= 900) return 'S2';
  if (pi >= 800) return 'S1';
  if (pi >= 700) return 'A';
  if (pi >= 600) return 'B';
  return 'C';
}

function clamp100(v: number): number {
  return Math.max(10, Math.min(100, Math.round(v * 10) / 10));
}

/**
 * Evaluates a car's effective physical specs, PI score (500..999), class badge, and 5-axis UI ratings.
 * - Stage 0 (`stock` aero + no extra modifiers) produces exact `1.000` multipliers -> zero change to original feel!
 * - Positive gains use `C * tanh(sumPos / C)` soft-cap compression to prevent runaway power creep.
 */
export function evaluateCarPerformance(
  baseSpec: CarSpec,
  loadout: Pick<VehicleVisualLoadout, 'spoiler' | 'bodyKit'> & Partial<Pick<VehicleVisualLoadout, 'stance'>>,
  mechanical: VehicleMechanicalLoadout | readonly PartStatModifiers[] = [],
  tuningBias: PartStatModifiers = {}
): PerformanceEvaluation {
  // Preserve the raw modifier overload used by the dyno and soft-cap tests.
  const extraModifiers: readonly PartStatModifiers[] = 'tuning' in mechanical
    ? MECHANICAL_SLOTS.filter(slot => mechanical[slot] !== 'stock')
        .map(slot => getMechanicalPart(slot, mechanical[slot]).modifiers)
    : mechanical;
  if ('tuning' in mechanical) tuningBias = tuningModifiers(loadout, mechanical);
  const sources: PartStatModifiers[] = [
    SPOILER_MODIFIERS[loadout.spoiler] ?? {},
    BODY_KIT_MODIFIERS[loadout.bodyKit] ?? {},
    ...extraModifiers,
  ];

  const multipliers = {} as Record<StatKey, number>;
  let isStock = loadout.spoiler === 'stock' && loadout.bodyKit === 'stock' && extraModifiers.length === 0;

  for (const key of STAT_KEYS) {
    let sumPos = 0;
    let sumNeg = 0;
    for (const src of sources) {
      const d = src[key] ?? 0;
      if (d > 0) sumPos += d;
      else if (d < 0) sumNeg += d;
    }
    const bias = tuningBias[key] ?? 0;
    if (bias !== 0) isStock = false;

    const cap = POSITIVE_SOFT_CAPS[key];
    const effPos = sumPos > 0 ? cap * Math.tanh(sumPos / cap) : 0;
    const totalDelta = effPos + sumNeg + bias;
    if (Math.abs(totalDelta) > 1e-6) isStock = false;
    multipliers[key] = Math.max(0.75, 1 + totalDelta);
  }

  const effectiveSpec: CarSpec = isStock
    ? baseSpec
    : {
        ...baseSpec,
        maxSpeed: baseSpec.maxSpeed * multipliers.maxSpeed,
        acceleration: baseSpec.acceleration * multipliers.acceleration,
        handling: baseSpec.handling * multipliers.handling,
        driftControl: baseSpec.driftControl * multipliers.driftControl,
        driftChargeRate: baseSpec.driftChargeRate * multipliers.driftChargeRate,
        nitroPower: baseSpec.nitroPower * multipliers.nitroPower,
        nitroCapacity: baseSpec.nitroCapacity * multipliers.nitroCapacity,
      };

  // Scale the car's existing 0..100 display stats transparently by effective multipliers
  const ratings: StatBarRatings = {
    speed: clamp100(baseSpec.stats.speed * (1 + (multipliers.maxSpeed - 1) * 1.45)),
    accel: clamp100(baseSpec.stats.accel * (1 + (multipliers.acceleration - 1) * 1.35)),
    handling: clamp100(
      ((baseSpec.stats.drift * 0.45 + baseSpec.stats.accel * 0.25 + baseSpec.stats.speed * 0.3) * 0.96) *
        (1 + (multipliers.handling - 1) * 1.6)
    ),
    drift: clamp100(
      baseSpec.stats.drift *
        (1 + (multipliers.driftControl - 1) * 1.3 + (multipliers.driftChargeRate - 1) * 0.4)
    ),
    nitro: clamp100(
      baseSpec.stats.nitro *
        (1 + (multipliers.nitroPower - 1) * 1.2 + (multipliers.nitroCapacity - 1) * 0.6)
    ),
  };

  // Deterministic physics-direct PI score (500..999) derived directly from effective physical specs
  // Smooth soft ceiling above 895 preserves meaningful differentiation from A/S1 -> S2 -> X.
  const rawPi =
    275 +
    (effectiveSpec.maxSpeed - 65) * 6.2 +
    (effectiveSpec.acceleration - 30) * 4.2 +
    (effectiveSpec.handling - 0.72) * 195 +
    (effectiveSpec.driftControl - 0.72) * 68 +
    (effectiveSpec.driftChargeRate - 0.75) * 40 +
    (effectiveSpec.nitroPower - 0.85) * 265 +
    (effectiveSpec.nitroCapacity - 0.85) * 135;
  const curvedPi = rawPi <= 895 ? rawPi : 895 + 104 * Math.tanh((rawPi - 895) / 360);
  const pi = Math.max(500, Math.min(999, Math.round(curvedPi)));

  return {
    effectiveSpec,
    pi,
    carClass: classifyPI(pi),
    isStock,
    ratings,
    multipliers,
  };
}
