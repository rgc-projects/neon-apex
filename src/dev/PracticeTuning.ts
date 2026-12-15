import type { CarSpec } from '../types';

export type KitPresetId = 'stock' | 'top-speed' | 'grip' | 'drift';

export interface TuningMulState {
  cruiseMul: number;
  accelMul: number;
  handlingMul: number;
  driftControlMul: number;
  driftChargeMul: number;
  nitroPowerMul: number;
  nitroCapMul: number;
}

export const KIT_PRESETS: Record<KitPresetId, TuningMulState> = {
  stock: {
    cruiseMul: 1.0,
    accelMul: 1.0,
    handlingMul: 1.0,
    driftControlMul: 1.0,
    driftChargeMul: 1.0,
    nitroPowerMul: 1.0,
    nitroCapMul: 1.0,
  },
  'top-speed': {
    cruiseMul: 1.03,
    accelMul: 0.94,
    handlingMul: 0.96,
    driftControlMul: 1.0,
    driftChargeMul: 1.0,
    nitroPowerMul: 1.0,
    nitroCapMul: 1.0,
  },
  grip: {
    cruiseMul: 0.975,
    accelMul: 1.0,
    handlingMul: 1.08,
    driftControlMul: 1.0,
    driftChargeMul: 1.0,
    nitroPowerMul: 1.0,
    nitroCapMul: 1.0,
  },
  drift: {
    cruiseMul: 0.985,
    accelMul: 0.98,
    handlingMul: 0.95,
    driftControlMul: 1.12,
    driftChargeMul: 1.0,
    nitroPowerMul: 1.0,
    nitroCapMul: 1.0,
  },
};

export const TUNING_SLIDERS = [
  ['lblCruiseMul', 'cruiseMul', 0.85, 1.15],
  ['lblAccelMul', 'accelMul', 0.8, 1.25],
  ['lblHandleMul', 'handlingMul', 0.8, 1.25],
  ['lblDriftCtrl', 'driftControlMul', 0.8, 1.3],
  ['lblDriftCharge', 'driftChargeMul', 0.75, 1.4],
  ['lblNitroPow', 'nitroPowerMul', 0.8, 1.3],
  ['lblNitroCap', 'nitroCapMul', 0.75, 1.4],
] as const;

export function tunedSpec(base: CarSpec, mul: TuningMulState): CarSpec {
  return {
    ...base,
    cruiseMaxSpeed: base.maxSpeed * mul.cruiseMul,
    acceleration: base.acceleration * mul.accelMul,
    handling: base.handling * mul.handlingMul,
    driftControl: base.driftControl * mul.driftControlMul,
    driftChargeRate: base.driftChargeRate * mul.driftChargeMul,
    nitroPower: base.nitroPower * mul.nitroPowerMul,
    nitroCapacity: base.nitroCapacity * mul.nitroCapMul,
  };
}
