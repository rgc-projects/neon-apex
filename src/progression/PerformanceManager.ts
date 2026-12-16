import type { StorageLike } from '../records/RecordsManager';
import { ALL_CAR_IDS, CarId, isValidCarId, VehicleVisualLoadout } from './VehicleVisualLoadout';
import { sanitizeMechanicalLoadout, VehicleMechanicalLoadout } from './VehicleMechanicalLoadout';

export const PERFORMANCE_STORAGE_KEY = 'neon_apex_perf_v1';

export class PerformanceManagerImpl {
  private byCar = {} as Record<CarId, VehicleMechanicalLoadout>;
  private readonly storage: StorageLike | null;

  constructor(storage?: StorageLike | null) {
    let raw;
    try {
      if (storage === undefined) storage = globalThis.localStorage;
      raw = JSON.parse(storage?.getItem(PERFORMANCE_STORAGE_KEY) ?? 'null');
    } catch { /* Restricted storage or corrupt JSON: start stock. */ }
    this.storage = storage ?? null;
    for (const id of ALL_CAR_IDS) {
      this.byCar[id] = sanitizeMechanicalLoadout(raw?.schemaVersion === 1 ? raw.byCar?.[id] : null);
    }
  }

  public reload() { this.byCar = new PerformanceManagerImpl(this.storage).byCar; }

  public getLoadout(id: string, visual?: VehicleVisualLoadout): VehicleMechanicalLoadout {
    return sanitizeMechanicalLoadout(isValidCarId(id) ? this.byCar[id] : null, visual);
  }

  public prepareLoadout(id: CarId, mech: VehicleMechanicalLoadout, visual?: VehicleVisualLoadout) {
    const next = { ...this.byCar, [id]: sanitizeMechanicalLoadout(mech, visual) };
    return {
      key: PERFORMANCE_STORAGE_KEY,
      value: JSON.stringify({ schemaVersion: 1, byCar: next }),
      commit: () => { this.byCar = next; },
    };
  }

  public updateLoadout(id: string, patch: Partial<VehicleMechanicalLoadout>, visual?: VehicleVisualLoadout): boolean {
    if (!this.storage || !isValidCarId(id)) return false;
    const staged = this.prepareLoadout(id, { ...this.byCar[id], ...patch }, visual);
    try { this.storage.setItem(staged.key, staged.value); } catch { return false; }
    staged.commit();
    return true;
  }
}

// Bind only after the profile has migrated, before any UI subscribes.
export let performanceManager = new PerformanceManagerImpl(null);
export function bindPerformanceManager(storage: StorageLike) {
  performanceManager = new PerformanceManagerImpl(storage);
}
