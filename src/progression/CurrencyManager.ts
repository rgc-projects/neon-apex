import { cosmeticManager } from './CosmeticManager';
import { performanceManager } from './PerformanceManager';
import { getMechanicalPart, MECHANICAL_SLOTS, MechanicalSlot, VehicleMechanicalLoadout } from './VehicleMechanicalLoadout';
import type { AIDifficulty } from '../settings/SettingsManager';
import { recordsManager, StorageLike } from '../records/RecordsManager';
import { masteryManager } from './MasteryManager';
import {
  ALL_CAR_IDS,
  BodyKitId,
  CamberPreset,
  CarId,
  ExhaustStyleId,
  HeadlightTintId,
  isValidCarId,
  PaintFinish,
  RimStyleId,
  SpoilerId,
  StancePresetId,
  TireStyleId,
  VehicleVisualLoadout,
  WindowTintId,
} from './VehicleVisualLoadout';

export type PurchasableSlot =
  | MechanicalSlot
  | 'spoiler'
  | 'exhaustStyle'
  | 'bodyKit'
  | 'rimStyle'
  | 'tireStyle'
  | 'finish'
  | 'stance'
  | 'camberDeg'
  | 'windowTint'
  | 'headlightTint'
  | 'rimRgb'
  | 'caliperRgb'
  | 'underglowRgb'
  | 'flameRgb'
  | 'smokeRgb';

export interface EconomyStoreV1 {
  schemaVersion: 1;
  credits: number;
  lifetimeEarned: number;
  starterGrantClaimed: boolean;
  ownedByCar: Partial<Record<CarId, string[]>>;
}

export interface RacePayoutInput {
  distanceKm: number;
  rank: number;
  difficulty: AIDifficulty;
  raceMode: 'race' | 'time-trial' | 'license';
  driftMeters: number;
  completedDrifts: number;
  isNewBest: boolean;
  isFirstConquer: boolean;
  medal?: 'gold' | 'silver' | 'bronze' | 'none' | null;
  licensePassed?: boolean;
}

export interface RacePayoutBreakdown {
  baseCr: number;
  rankMul: number;
  diffMul: number;
  raceCr: number;
  driftBonus: number;
  recordBonus: number;
  milestoneBonus: number;
  totalCr: number;
  newBalance: number;
}

export const ECONOMY_STORAGE_KEY = 'neon_apex_economy_v1';

const SPOILER_PRICES: Record<SpoilerId, number> = {
  stock: 0,
  'aero-fin': 2400,
  'gt-carbon': 4200,
  'cyber-blade': 5600,
  'time-attack': 7200,
  'swan-neck': 6400,
  'ducktail-carbon': 3200,
  'chassis-gt': 7800,
};

const EXHAUST_PRICES: Record<ExhaustStyleId, number> = {
  stock: 0,
  'quad-titanium': 3000,
  'center-cannon': 3800,
  'dual-side-exit': 4400,
  'twin-center-dtm': 2400,
};

const BODY_KIT_PRICES: Record<BodyKitId, number> = {
  stock: 0,
  'carbon-street': 3600,
  'gt-wide': 6800,
};

const RIM_STYLE_PRICES: Record<RimStyleId, number> = {
  stock: 0,
  'forged-5': 2600,
  'mesh-bbs': 3200,
  turbofan: 3800,
  'cyber-blade': 4500,
};

const TIRE_STYLE_PRICES: Record<TireStyleId, number> = {
  stock: 0,
  'racing-white': 1200,
  'neon-red': 1600,
  'neon-cyan': 1800,
  'gold-stripe': 2000,
};

const FINISH_PRICES: Record<PaintFinish, number> = {
  stock: 0,
  metallic: 1800,
  satin: 2200,
  matte: 2400,
  iridescent: 6400,
  chrome: 6200,
  'forged-carbon': 6800,
  'candy-flake': 4600,
  'brushed-titanium': 5400,
};

const STANCE_PRICES: Record<StancePresetId, number> = {
  stock: 0,
  sport: 2000,
  slammed: 3400,
};

const CAMBER_PRICES: Record<CamberPreset, number> = {
  0: 0,
  2: 1400,
  4: 2200,
};

const WINDOW_TINT_PRICES: Record<WindowTintId, number> = {
  stock: 0,
  'dark-smoke': 900,
  'limo-black': 1200,
  'cyber-blue': 1500,
};

const HEADLIGHT_TINT_PRICES: Record<HeadlightTintId, number> = {
  stock: 0,
  'le-mans-yellow': 1200,
  'ice-cyan': 1400,
  'crimson-devil': 1600,
};

export function makePartKey(slot: PurchasableSlot, value: string | number | null): string {
  return `${slot}:${value === null ? 'null' : String(value)}`;
}

export function getPartPrice(slot: PurchasableSlot, value: string | number | null): number {
  if (value === null || value === 'stock' || value === 'off' || value === 0) return 0;
  switch (slot) {
    case 'exhaustStyle':
      return EXHAUST_PRICES[value as ExhaustStyleId] ?? 0;
    case 'spoiler':
      return SPOILER_PRICES[value as SpoilerId] ?? 0;
    case 'bodyKit':
      return BODY_KIT_PRICES[value as BodyKitId] ?? 0;
    case 'rimStyle':
      return RIM_STYLE_PRICES[value as RimStyleId] ?? 0;
    case 'tireStyle':
      return TIRE_STYLE_PRICES[value as TireStyleId] ?? 0;
    case 'finish':
      return FINISH_PRICES[value as PaintFinish] ?? 0;
    case 'stance':
      return STANCE_PRICES[value as StancePresetId] ?? 0;
    case 'camberDeg':
      return CAMBER_PRICES[value as CamberPreset] ?? 0;
    case 'windowTint':
      return WINDOW_TINT_PRICES[value as WindowTintId] ?? 0;
    case 'headlightTint':
      return HEADLIGHT_TINT_PRICES[value as HeadlightTintId] ?? 0;
    case 'rimRgb':
      return 1000;
    case 'caliperRgb':
      return 800;
    case 'underglowRgb':
      return 2400;
    case 'flameRgb':
      return 1800;
    case 'smokeRgb':
      return 1500;
    default:
      return getMechanicalPart(slot, value).price;
  }
}

export function calculateRacePayout(input: RacePayoutInput): Omit<RacePayoutBreakdown, 'newBalance'> {
  const safeKm = Math.max(1.5, Math.min(180, Number.isFinite(input.distanceKm) ? input.distanceKm : 5));
  const baseCr = Math.round(600 + safeKm * 110);

  let rankMul = 1.0;
  if (input.raceMode === 'race') {
    rankMul = input.rank === 1 ? 1.5 : input.rank === 2 ? 1.25 : input.rank === 3 ? 1.1 : 1.0;
  } else if (input.raceMode === 'time-trial') {
    rankMul =
      input.medal === 'gold' ? 1.45 : input.medal === 'silver' ? 1.2 : input.medal === 'bronze' ? 1.05 : 0.85;
  } else if (input.raceMode === 'license') {
    rankMul = input.licensePassed ? 1.35 : 0.7;
  }

  const diffMul =
    input.raceMode === 'race'
      ? input.difficulty === 'apex'
        ? 1.35
        : input.difficulty === 'rookie'
          ? 0.85
          : 1.0
      : 1.0;

  const raceCr = Math.round(baseCr * rankMul * diffMul);
  const driftRaw = Math.round(input.driftMeters * 0.45 + input.completedDrifts * 35);
  const driftBonus = Math.min(650, Math.max(0, driftRaw));
  const recordBonus = input.isNewBest ? 500 : 0;

  let milestoneBonus = 0;
  if (input.isFirstConquer) milestoneBonus += 1500;
  if (input.raceMode === 'time-trial' && input.medal === 'gold') milestoneBonus += 1800;
  if (input.raceMode === 'license' && input.licensePassed) milestoneBonus += 1500;

  return {
    baseCr,
    rankMul,
    diffMul,
    raceCr,
    driftBonus,
    recordBonus,
    milestoneBonus,
    totalCr: raceCr + driftBonus + recordBonus + milestoneBonus,
  };
}

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch {
    // Restricted storage environment
  }
  return null;
}

export class CurrencyManagerImpl {
  private credits = 0;
  private lifetimeEarned = 0;
  private starterGrantClaimed = false;
  private ownedByCar: Record<CarId, Set<string>> = {
    'apex-v12': new Set(),
    'phantom-x': new Set(),
    'drift-k': new Set(),
    'valkyrie-gt': new Set(),
    'eclipse-evo': new Set(),
  };
  private readonly listeners = new Set<() => void>();
  private readonly storage: StorageLike | null;

  constructor(storage?: StorageLike | null) {
    this.storage = storage === undefined ? getDefaultStorage() : storage;
    this.load();
    this.ensureVeteranStarterGrant();
  }

  private resetState(): void {
    this.credits = 0;
    this.lifetimeEarned = 0;
    this.starterGrantClaimed = false;
    for (const id of ALL_CAR_IDS) {
      this.ownedByCar[id] = new Set();
    }
  }

  private load(): void {
    this.resetState();
    if (!this.storage) return;
    try {
      const raw = this.storage.getItem(ECONOMY_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<EconomyStoreV1>;
      if (typeof parsed.credits === 'number' && Number.isFinite(parsed.credits) && parsed.credits >= 0) {
        this.credits = Math.round(parsed.credits);
      }
      if (
        typeof parsed.lifetimeEarned === 'number' &&
        Number.isFinite(parsed.lifetimeEarned) &&
        parsed.lifetimeEarned >= 0
      ) {
        this.lifetimeEarned = Math.round(parsed.lifetimeEarned);
      }
      this.starterGrantClaimed = Boolean(parsed.starterGrantClaimed);
      if (parsed.ownedByCar && typeof parsed.ownedByCar === 'object') {
        for (const [k, list] of Object.entries(parsed.ownedByCar)) {
          if (!isValidCarId(k) || !Array.isArray(list)) continue;
          for (const key of list) {
            if (typeof key === 'string' && key.includes(':')) {
              this.ownedByCar[k].add(key);
            }
          }
        }
      }
    } catch {
      this.resetState();
    }
  }

  /** Grants veteran startup credits based on prior mileage & records so returning players can customize right away */
  private ensureVeteranStarterGrant(): void {
    if (this.starterGrantClaimed) return;
    let veteranKm = 0;
    try {
      for (const carId of ALL_CAR_IDS) {
        veteranKm += masteryManager.getCarRecord(carId).totalKm;
      }
    } catch {
      // ignore in headless isolated tests
    }
    let conqueredCount = 0;
    try {
      const snap = recordsManager.getStoreSnapshot();
      for (const r of Object.values(snap.entries)) {
        if (r.bestRank === 1 || r.medal === 'gold') conqueredCount++;
      }
    } catch {
      // ignore
    }
    const grant = Math.min(50000, Math.max(8000, Math.round(8000 + veteranKm * 120 + conqueredCount * 1500)));
    this.credits += grant;
    this.lifetimeEarned += grant;
    this.starterGrantClaimed = true;
    this.save();
  }

  private resolveCarId(carId: string): CarId {
    return isValidCarId(carId) ? carId : 'apex-v12';
  }

  private serialize(credits = this.credits, extra?: { id: CarId; keys: string[] }): string {
    const ownedByCar: EconomyStoreV1['ownedByCar'] = {};
    for (const id of ALL_CAR_IDS) ownedByCar[id] = [...this.ownedByCar[id]];
    if (extra) ownedByCar[extra.id]!.push(...extra.keys);
    const payload: EconomyStoreV1 = {
      schemaVersion: 1, credits, ownedByCar,
      lifetimeEarned: this.lifetimeEarned,
      starterGrantClaimed: this.starterGrantClaimed,
    };
    return JSON.stringify(payload);
  }

  private save(): boolean {
    if (!this.storage) return true;
    try {
      this.storage.setItem(ECONOMY_STORAGE_KEY, this.serialize());
      return true;
    } catch {
      return false;
    }
  }

  private emit(): void {
    this.listeners.forEach((cb) => cb());
  }

  public subscribe(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  public getBalance(): number {
    return this.credits;
  }

  public getLifetimeEarned(): number {
    return this.lifetimeEarned;
  }

  public isOwned(carId: string, slot: PurchasableSlot, value: string | number | null): boolean {
    if (getPartPrice(slot, value) <= 0) return true;
    return this.ownedByCar[this.resolveCarId(carId)]?.has(makePartKey(slot, value)) ?? false;
  }

  /** Seeds any already-equipped custom items from an existing save as owned so legacy players never pay twice */
  public grantEquippedLoadoutAsOwned(carId: string, loadout: VehicleVisualLoadout): void {
    const cid = this.resolveCarId(carId);
    const slots: [PurchasableSlot, string | number | null][] = [
      ['exhaustStyle', loadout.exhaustStyle],
      ['spoiler', loadout.spoiler],
      ['bodyKit', loadout.bodyKit],
      ['rimStyle', loadout.rimStyle],
      ['tireStyle', loadout.tireStyle],
      ['finish', loadout.finish],
      ['stance', loadout.stance],
      ['camberDeg', loadout.camberDeg],
      ['windowTint', loadout.windowTint],
      ['headlightTint', loadout.headlightTint],
      ['rimRgb', loadout.rimRgb],
      ['caliperRgb', loadout.caliperRgb],
      ['underglowRgb', loadout.underglowRgb],
      ['flameRgb', loadout.flameRgb],
      ['smokeRgb', loadout.smokeRgb],
    ];
    let changed = false;
    for (const [slot, val] of slots) {
      if (getPartPrice(slot, val) > 0) {
        const key = makePartKey(slot, val);
        if (!this.ownedByCar[cid].has(key)) {
          this.ownedByCar[cid].add(key);
          changed = true;
        }
      }
    }
    if (changed) this.save();
  }

  /** Atomically buys a single part on a car (rolls back cleanly if storage write fails) */
  public purchasePart(
    carId: string,
    slot: PurchasableSlot,
    value: string | number | null
  ): { ok: boolean; reason?: 'insufficient' | 'storage'; cost: number } {
    const cid = this.resolveCarId(carId);
    const cost = this.isOwned(cid, slot, value) ? 0 : getPartPrice(slot, value);
    if (cost === 0) return { ok: true, cost: 0 };
    if (this.credits < cost) return { ok: false, reason: 'insufficient', cost };

    const key = makePartKey(slot, value);
    const prevCredits = this.credits;
    this.credits -= cost;
    this.ownedByCar[cid].add(key);

    if (!this.save()) {
      this.credits = prevCredits;
      this.ownedByCar[cid].delete(key);
      return { ok: false, reason: 'storage', cost };
    }
    this.emit();
    return { ok: true, cost };
  }

  /** Calculates total missing-parts price diff for any candidate loadout (also powers M4 Share Codes!) */
  public calculateMissingPartsCost(
    carId: string,
    loadout: Partial<VehicleVisualLoadout>,
    mech?: Partial<VehicleMechanicalLoadout>
  ): { totalCost: number; missing: { slot: PurchasableSlot; value: string | number | null; price: number }[] } {
    const cid = this.resolveCarId(carId);
    const entries: [PurchasableSlot, string | number | null | undefined][] = [
      ['exhaustStyle', loadout.exhaustStyle],
      ['spoiler', loadout.spoiler],
      ['bodyKit', loadout.bodyKit],
      ['rimStyle', loadout.rimStyle],
      ['tireStyle', loadout.tireStyle],
      ['finish', loadout.finish],
      ['stance', loadout.stance],
      ['camberDeg', loadout.camberDeg],
      ['windowTint', loadout.windowTint],
      ['headlightTint', loadout.headlightTint],
      ['rimRgb', loadout.rimRgb],
      ['caliperRgb', loadout.caliperRgb],
      ['underglowRgb', loadout.underglowRgb],
      ['flameRgb', loadout.flameRgb],
      ['smokeRgb', loadout.smokeRgb],
    ];
    if (mech) for (const slot of MECHANICAL_SLOTS) entries.push([slot, mech[slot]]);
    const missing: { slot: PurchasableSlot; value: string | number | null; price: number }[] = [];
    let totalCost = 0;
    for (const [slot, val] of entries) {
      if (val === undefined) continue;
      if (!this.isOwned(cid, slot, val)) {
        const price = getPartPrice(slot, val);
        if (price > 0) {
          missing.push({ slot, value: val, price });
          totalCost += price;
        }
      }
    }
    return { totalCost, missing };
  }

  /** Atomically buys all missing parts in a candidate loadout (used by both Garage preview checkout & M4 Share Codes) */
  public purchaseMissingParts(
    carId: string,
    loadout: Partial<VehicleVisualLoadout>,
    mech?: Partial<VehicleMechanicalLoadout>
  ): { ok: boolean; reason?: 'insufficient' | 'storage'; totalCost: number } {
    const cid = this.resolveCarId(carId);
    const { totalCost, missing } = this.calculateMissingPartsCost(cid, loadout, mech);
    if (totalCost === 0) return { ok: true, totalCost: 0 };
    if (this.credits < totalCost) return { ok: false, reason: 'insufficient', totalCost };

    const prevCredits = this.credits;
    const addedKeys: string[] = [];
    this.credits -= totalCost;
    for (const item of missing) {
      const k = makePartKey(item.slot, item.value);
      this.ownedByCar[cid].add(k);
      addedKeys.push(k);
    }

    if (!this.save()) {
      this.credits = prevCredits;
      for (const k of addedKeys) this.ownedByCar[cid].delete(k);
      return { ok: false, reason: 'storage', totalCost };
    }
    this.emit();
    return { ok: true, totalCost };
  }

  /** Commit all three stores together. No listener can observe a half-equipped build. */
  public checkout(
    id: string, visual: VehicleVisualLoadout, mech: VehicleMechanicalLoadout,
    cosmetics = cosmeticManager, performance = performanceManager
  ): { ok: boolean; reason?: 'insufficient' | 'storage'; totalCost: number } {
    const { totalCost, missing } = this.calculateMissingPartsCost(id, visual, mech);
    if (this.credits < totalCost) return { ok: false, reason: 'insufficient', totalCost };
    const storage: (StorageLike & { removeItem?(key: string): void }) | null = this.storage;
    const failure = { ok: false, reason: 'storage', totalCost } as const;
    if (!storage || !isValidCarId(id)) return failure;
    const appearance = cosmetics.prepareLoadout(id, visual);
    if (!appearance) return failure;
    const setup = performance.prepareLoadout(id, mech, visual);
    const keys = missing.map(item => makePartKey(item.slot, item.value));
    const writes = [appearance, setup, {
      key: ECONOMY_STORAGE_KEY,
      value: this.serialize(this.credits - totalCost, { id, keys }),
    }];
    const undo: { key: string; previous: string | null }[] = [];
    try {
      for (const { key, value } of writes) {
        const previous = storage.getItem(key);
        if (previous === value) continue;
        storage.setItem(key, value);
        undo.push({ key, previous });
      }
    } catch {
      for (const { key, previous } of undo.reverse()) {
        if (previous === null) storage.removeItem?.(key);
        else storage.setItem(key, previous);
      }
      return failure;
    }
    this.credits -= totalCost;
    for (const key of keys) this.ownedByCar[id].add(key);
    setup.commit();
    appearance.commit();
    this.emit();
    return { ok: true, totalCost };
  }

  public awardRacePayout(input: RacePayoutInput): RacePayoutBreakdown {
    const calc = calculateRacePayout(input);
    this.credits += calc.totalCr;
    this.lifetimeEarned += calc.totalCr;
    this.save();
    this.emit();
    return { ...calc, newBalance: this.credits };
  }

  public grantCredits(amount: number): void {
    const clean = Math.max(0, Math.round(amount));
    if (clean <= 0) return;
    this.credits += clean;
    this.lifetimeEarned += clean;
    this.save();
    this.emit();
  }
}

export const currencyManager = new CurrencyManagerImpl();

export function formatCredits(cr: number): string {
  return `${Math.max(0, Math.round(cr)).toLocaleString()} CR`;
}
