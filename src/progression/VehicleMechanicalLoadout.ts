import type { PartStatModifiers } from './PerformanceCalculator';
import type { VehicleVisualLoadout } from './VehicleVisualLoadout';

// Single source of truth for price, upgrade tags, validation and physics.
function part(price: number, modifiers: PartStatModifiers = {}) {
  return { price, modifiers };
}

export const MECHANICAL_PARTS = {
  engine: {
    stock: part(0),
    'street-ecu': part(14000, { acceleration: .04, maxSpeed: .02 }),
    'race-forged': part(31000, { acceleration: .09, maxSpeed: .05 }),
    'apex-gt3': part(57500, { acceleration: .14, maxSpeed: .08, nitroPower: .04 }),
    'swap-v8tt': part(70000, { acceleration: .11, maxSpeed: .07, driftControl: .03 }),
    'swap-v12': part(82500, { maxSpeed: .10, acceleration: .12 }),
    // Drift charging is the existing physics input for nitro regeneration.
    'swap-ev': part(77500, { acceleration: .16, maxSpeed: .05, driftChargeRate: .08 }),
  },
  aspiration: {
    stock: part(0),
    supercharger: part(24000, { acceleration: .06, driftControl: .02 }),
    'twin-turbo': part(32500, { maxSpeed: .04, acceleration: .05, nitroPower: .04 }),
  },
  exhaust: {
    stock: part(0),
    'sport-flow': part(11000, { acceleration: .02, nitroPower: .02 }),
    'titanium-straight': part(24000, { acceleration: .04, maxSpeed: .015, nitroPower: .03 }),
    'anti-lag-race': part(39000, { acceleration: .06, nitroPower: .05, driftChargeRate: .04 }),
  },
  tires: {
    stock: part(0),
    'semi-slick': part(16000, { handling: .06, acceleration: .02, driftControl: -.02 }),
    'drift-compound': part(17000, { driftControl: .09, driftChargeRate: .10, handling: -.02 }),
    'race-slick': part(36000, { handling: .08, acceleration: .04, driftControl: .04 }),
  },
  transmission: {
    stock: part(0),
    'close-ratio': part(15000, { acceleration: .06, maxSpeed: -.025 }),
    'long-gear': part(15000, { maxSpeed: .045, acceleration: -.03 }),
    'race-sequential': part(34000, { acceleration: .05, maxSpeed: .02 }),
  },
  nitro: {
    stock: part(0),
    'burst-jet': part(14000, { nitroPower: .09, nitroCapacity: -.06 }),
    'endurance-tank': part(14000, { nitroCapacity: .14, nitroPower: -.04 }),
    'race-dual-stage': part(32000, { nitroPower: .07, nitroCapacity: .10 }),
  },
};

export type MechanicalSlot = keyof typeof MECHANICAL_PARTS;
export const MECHANICAL_SLOTS = Object.keys(MECHANICAL_PARTS) as MechanicalSlot[];
export const TUNING_KEYS = ['finalDrive', 'downforce', 'driftBias', 'nitroMix', 'suspensionStiffness'] as const;
export type TuningKey = typeof TUNING_KEYS[number];
export type Tuning = Record<TuningKey, number>;
export type VehicleMechanicalLoadout = {
  [K in MechanicalSlot]: keyof typeof MECHANICAL_PARTS[K];
} & { tuning: Tuning };

export const TUNING_PRESETS = {
  balanced: { finalDrive: 0, downforce: 0, driftBias: 0, nitroMix: 0, suspensionStiffness: 0 },
  speed: { finalDrive: -10, downforce: -7, driftBias: 0, nitroMix: 7, suspensionStiffness: 2 },
  grip: { finalDrive: 5, downforce: 10, driftBias: -6, nitroMix: -4, suspensionStiffness: 8 },
  drift: { finalDrive: 8, downforce: 2, driftBias: 10, nitroMix: 4, suspensionStiffness: -8 },
} satisfies Record<string, Tuning>;

export function createDefaultMechanicalLoadout(): VehicleMechanicalLoadout {
  return { engine: 'stock', aspiration: 'stock', exhaust: 'stock', tires: 'stock',
    transmission: 'stock', nitro: 'stock', tuning: { ...TUNING_PRESETS.balanced } };
}

export function getMechanicalPart(slot: MechanicalSlot, id: unknown) {
  const parts: Record<string, ReturnType<typeof part>> = MECHANICAL_PARTS[slot];
  return typeof id === 'string' && Object.prototype.hasOwnProperty.call(parts, id) ? parts[id] : parts.stock;
}

type Hardware = Partial<Pick<VehicleVisualLoadout, 'spoiler' | 'stance'>>;
export function tuningUnlocked(key: TuningKey, visual: Hardware, mech: VehicleMechanicalLoadout): boolean {
  switch (key) {
    case 'finalDrive': return mech.transmission === 'race-sequential';
    case 'downforce': return ['gt-carbon', 'cyber-blade', 'time-attack'].includes(visual.spoiler ?? '');
    case 'driftBias': return mech.tires !== 'stock';
    case 'nitroMix': return mech.nitro === 'race-dual-stage';
    case 'suspensionStiffness': return visual.stance === 'sport' || visual.stance === 'slammed';
  }
}

export function sanitizeMechanicalLoadout(raw: unknown, visual?: Hardware): VehicleMechanicalLoadout {
  const clean = createDefaultMechanicalLoadout();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return clean;
  const input = raw as Record<string, unknown>;
  for (const slot of MECHANICAL_SLOTS) {
    const id = input[slot];
    if (typeof id === 'string' && Object.prototype.hasOwnProperty.call(MECHANICAL_PARTS[slot], id)) {
      Object.assign(clean, { [slot]: id });
    }
  }
  const tuning = input.tuning as Partial<Tuning> | undefined;
  for (const key of TUNING_KEYS) {
    const v = tuning?.[key];
    if (typeof v !== 'number' || !Number.isFinite(v)) continue;
    const needsVisual = key === 'downforce' || key === 'suspensionStiffness';
    if ((!visual && needsVisual) || tuningUnlocked(key, visual ?? {}, clean)) {
      clean.tuning[key] = Math.max(-10, Math.min(10, Math.round(v)));
    }
  }
  return clean;
}

export function tuningModifiers(visual: Hardware, mech: VehicleMechanicalLoadout): PartStatModifiers {
  const { finalDrive, downforce, driftBias, nitroMix, suspensionStiffness } = sanitizeMechanicalLoadout(mech, visual).tuning;
  const aero = downforce / 10 * (visual.spoiler === 'time-attack' ? 1.4 : 1);
  return {
    maxSpeed: -.04 * finalDrive / 10 - .025 * aero,
    acceleration: .055 * finalDrive / 10,
    handling: .04 * aero - .045 * driftBias / 10 + .03 * suspensionStiffness / 10,
    driftControl: .06 * driftBias / 10 - .025 * suspensionStiffness / 10,
    driftChargeRate: .07 * driftBias / 10,
    nitroPower: .08 * nitroMix / 10,
    nitroCapacity: -.10 * nitroMix / 10,
  };
}
