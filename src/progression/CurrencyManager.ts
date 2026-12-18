import { cosmeticManager } from './CosmeticManager';
import { performanceManager } from './PerformanceManager';
import { getMechanicalPart, MECHANICAL_SLOTS, MechanicalSlot, sanitizeMechanicalLoadout, VehicleMechanicalLoadout } from './VehicleMechanicalLoadout';
import type { AIDifficulty, SteeringAssistMode } from '../settings/SettingsManager';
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

export interface AssistBonusInput {
  steeringAssist: SteeringAssistMode;
  speedAssist: boolean;
  autoThrottle: boolean;
  isTouchActive: boolean;
  arcadeModsActive: boolean;
  assistTainted?: boolean;
}

export interface AssistBonusResult {
  bonusPct: number;
  multiplier: number;
  isPurist: boolean;
}

/** Forza-style mobile-friendly assist incentive: never force-bans touch assists; rewards turning them off (+15% max + Purist). */
export function calculateAssistBonus(input: AssistBonusInput): AssistBonusResult {
  if (input.arcadeModsActive || input.assistTainted) {
    return { bonusPct: 0, multiplier: 1.0, isPurist: false };
  }
  let bonusPct = 0;
  if (!input.speedAssist) bonusPct += 8;
  if (input.steeringAssist === 'manual') bonusPct += 5;
  else if (input.steeringAssist === 'sport') bonusPct += 2;
  if (!input.isTouchActive || !input.autoThrottle) bonusPct += 2;
  bonusPct = Math.min(15, bonusPct);
  return {
    bonusPct,
    multiplier: 1 + bonusPct / 100,
    isPurist: bonusPct === 15,
  };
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
  isFirstGold?: boolean;
  isFirstLicense?: boolean;
  assistMul?: number;
  assistBonusPct?: number;
  isPurist?: boolean;
}

export interface RacePayoutBreakdown {
  baseCr: number;
  rankMul: number;
  diffMul: number;
  assistMul: number;
  assistBonusPct: number;
  assistBonusCr: number;
  isPurist: boolean;
  raceCr: number;
  driftBonus: number;
  recordBonus: number;
  milestoneBonus: number;
  totalCr: number;
  newBalance: number;
}

export const ECONOMY_STORAGE_KEY = 'neon_apex_economy_v1';
export const ECONOMY_SCALE_VERSION = 2;
export const STARTER_GRANT_CR = 80000;
export const FIRST_CONQUER_BONUS_CR = 15000;
export const FIRST_GOLD_BONUS_CR = 18000;
export const FIRST_LICENSE_BONUS_CR = 15000;
export const PB_RECORD_BONUS_CR = 5000;

const SPOILER_PRICES: Record<SpoilerId, number> = {
  stock: 0,
  'aero-fin': 12000,
  'gt-carbon': 21000,
  'cyber-blade': 28000,
  'time-attack': 36000,
  'swan-neck': 32000,
  'ducktail-carbon': 16000,
  'chassis-gt': 39000,
};

const EXHAUST_PRICES: Record<ExhaustStyleId, number> = {
  stock: 0,
  'quad-titanium': 15000,
  'center-cannon': 19000,
  'dual-side-exit': 22000,
  'twin-center-dtm': 12000,
  'pagani-quad-center': 29000,
};

const BODY_KIT_PRICES: Record<BodyKitId, number> = {
  stock: 0,
  'carbon-street': 18000,
  'gt-wide': 34000,
};

const RIM_STYLE_PRICES: Record<RimStyleId, number> = {
  stock: 0,
  'forged-5': 13000,
  'mesh-bbs': 16000,
  turbofan: 19000,
  'cyber-blade': 22500,
  'te37-6spoke': 21000,
  'gt3-yspoke': 27000,
  'deep-dish-star': 24500,
};

const TIRE_STYLE_PRICES: Record<TireStyleId, number> = {
  stock: 0,
  'racing-white': 6000,
  'neon-red': 8000,
  'neon-cyan': 9000,
  'gold-stripe': 10000,
};

const FINISH_PRICES: Record<PaintFinish, number> = {
  stock: 0,
  metallic: 9000,
  satin: 11000,
  matte: 12000,
  iridescent: 32000,
  chrome: 31000,
  'forged-carbon': 34000,
  'candy-flake': 23000,
  'brushed-titanium': 27000,
};

const STANCE_PRICES: Record<StancePresetId, number> = {
  stock: 0,
  sport: 10000,
  slammed: 17000,
};

const CAMBER_PRICES: Record<CamberPreset, number> = {
  0: 0,
  2: 7000,
  4: 11000,
};

const WINDOW_TINT_PRICES: Record<WindowTintId, number> = {
  stock: 0,
  'dark-smoke': 4500,
  'limo-black': 6000,
  'cyber-blue': 7500,
};

const HEADLIGHT_TINT_PRICES: Record<HeadlightTintId, number> = {
  stock: 0,
  'le-mans-yellow': 6000,
  'ice-cyan': 7000,
  'crimson-devil': 8000,
};

export function makePartKey(slot: PurchasableSlot, value: string | number | null): string {
  return `${slot}:${value === null ? 'null' : String(value)}`;
}

const VISUAL_SLOTS = ['exhaustStyle', 'spoiler', 'bodyKit', 'rimStyle', 'tireStyle', 'finish',
  'stance', 'camberDeg', 'windowTint', 'headlightTint', 'rimRgb', 'caliperRgb', 'underglowRgb',
  'flameRgb', 'smokeRgb'] as const satisfies readonly PurchasableSlot[];

export interface PricedPart {
  slot: PurchasableSlot;
  value: string | number | null;
  price: number;
}

export function pricedParts(visual: Partial<VehicleVisualLoadout>, mech?: Partial<VehicleMechanicalLoadout>) {
  const parts: PricedPart[] = [];
  function add(slot: PurchasableSlot, value: PricedPart['value'] | undefined) {
    if (value !== undefined) parts.push({ slot, value, price: getPartPrice(slot, value) });
  }
  for (const slot of VISUAL_SLOTS) add(slot, visual[slot]);
  if (mech) for (const slot of MECHANICAL_SLOTS) add(slot, mech[slot]);
  return parts;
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
      return 5000;
    case 'caliperRgb':
      return 4000;
    case 'underglowRgb':
      return 12000;
    case 'flameRgb':
      return 9000;
    case 'smokeRgb':
      return 7500;
    default:
      return getMechanicalPart(slot, value).price;
  }
}

export function calculateRacePayout(input: RacePayoutInput): Omit<RacePayoutBreakdown, 'newBalance'> {
  const safeKm = Math.max(1.5, Math.min(180, Number.isFinite(input.distanceKm) ? input.distanceKm : 5));
  const baseCr = Math.round((600 + safeKm * 110) * 10);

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
        : input.difficulty === 'expert'
          ? 1.18
          : input.difficulty === 'rookie'
            ? 0.85
            : 1.0
      : 1.0;

  const rawAssistMul = Math.min(1.15, Math.max(1.0, Number.isFinite(input.assistMul) ? input.assistMul! : 1.0));
  const combinedMul = Math.min(1.65, diffMul * rawAssistMul);
  const effectiveAssistMul = diffMul > 0 ? combinedMul / diffMul : 1.0;
  const raceCrBeforeAssist = Math.round(baseCr * rankMul * diffMul);
  let raceCr = Math.round(baseCr * rankMul * combinedMul);
  let assistBonusCr = Math.max(0, raceCr - raceCrBeforeAssist);
  const driftRaw = Math.round((input.driftMeters * 0.45 + input.completedDrifts * 35) * 10);
  let driftBonus = Math.min(6500, Math.max(0, driftRaw));

  // Anti-inflation cap for short repeat sector/license runs (keeps max/median CR/h <= 1.05x)
  if (input.raceMode !== 'race') {
    const repeatCap = Math.round((450 + 170 * safeKm) * 10 * effectiveAssistMul);
    if (raceCr + driftBonus > repeatCap) {
      const over = raceCr + driftBonus - repeatCap;
      const cutDrift = Math.min(driftBonus, over);
      driftBonus -= cutDrift;
      raceCr = Math.max(0, raceCr - (over - cutDrift));
      assistBonusCr = Math.max(0, raceCr - Math.min(raceCr, raceCrBeforeAssist));
    }
  }

  const recordBonus = input.isNewBest ? PB_RECORD_BONUS_CR : 0;

  let milestoneBonus = 0;
  if (input.isFirstConquer) milestoneBonus += FIRST_CONQUER_BONUS_CR;
  if (input.raceMode === 'time-trial' && input.medal === 'gold' && input.isFirstGold) {
    milestoneBonus += FIRST_GOLD_BONUS_CR;
  }
  if (input.raceMode === 'license' && input.licensePassed && input.isFirstLicense) {
    milestoneBonus += FIRST_LICENSE_BONUS_CR;
  }

  return {
    baseCr,
    rankMul,
    diffMul,
    assistMul: Number(effectiveAssistMul.toFixed(3)),
    assistBonusPct: input.assistBonusPct ?? Math.round((effectiveAssistMul - 1) * 100),
    assistBonusCr,
    isPurist: Boolean(input.isPurist),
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
    const grant = Math.min(500000, Math.max(STARTER_GRANT_CR, Math.round((8000 + veteranKm * 120 + conqueredCount * 1500) * 10)));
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

  public reload() { this.load(); }
  public notify() { this.emit(); }
  private emit(): void {
    for (const cb of this.listeners) {
      if (this.storage?.defer) this.storage.defer(cb); else cb();
    }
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

  public getOwnedParts(id: CarId): ReadonlySet<string> {
    return new Set(this.ownedByCar[id]);
  }

  /** Seeds any already-equipped custom items from an existing save as owned so legacy players never pay twice */
  public grantEquippedLoadoutAsOwned(carId: string, loadout: VehicleVisualLoadout): void {
    const cid = this.resolveCarId(carId);
    let changed = false;
    for (const {slot, value, price} of pricedParts(loadout)) {
      if (price > 0) {
        const key = makePartKey(slot, value);
        if (!this.ownedByCar[cid].has(key)) {
          this.ownedByCar[cid].add(key);
          changed = true;
        }
      }
    }
    if (changed && !this.save()) this.load();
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
    const missing = pricedParts(loadout, mech).filter(p => !this.isOwned(cid,p.slot,p.value));
    const totalCost = missing.reduce((sum,p) => sum+p.price,0);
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
      if (storage.setMany) storage.setMany(writes);
      else for (const { key, value } of writes) {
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
    if (!this.save()) this.load();
    this.emit();
    return { ...calc, newBalance: this.credits };
  }

  public grantCredits(amount: number): void {
    const clean = Math.max(0, Math.round(amount));
    if (clean <= 0) return;
    this.credits += clean;
    this.lifetimeEarned += clean;
    if (!this.save()) this.load();
    this.emit();
  }
}

// Bind only after the profile has migrated, before any UI subscribes.
export let currencyManager = new CurrencyManagerImpl(null);
export function bindCurrencyManager(storage: StorageLike) {
  currencyManager = new CurrencyManagerImpl(storage);
}

export function formatCredits(cr: number): string {
  return `${Math.max(0, Math.round(cr)).toLocaleString()} CR`;
}

export function formatCreditsCompact(cr: number, isZh = true): string {
  const n = Math.max(0, Math.round(cr));
  if (n >= 1_000_000) {
    if (isZh) {
      const wan = n / 10_000;
      const text = Number.isInteger(wan) ? String(wan) : wan.toFixed(1).replace(/\.0$/, '');
      return `${text}万 CR`;
    }
    const m = n / 1_000_000;
    const text = m.toFixed(2).replace(/\.?0+$/, '');
    return `${text}M CR`;
  }
  return `${n.toLocaleString()} CR`;
}

/** Preserve equipped items in locked slots. Quick switching never invokes checkout. */
export function ownedPresetVisual(current: VehicleVisualLoadout, requested: VehicleVisualLoadout,
  unlocked: boolean, owns: (part: PricedPart) => boolean) {
  const visual = { ...requested };
  let partial = !unlocked;
  if (!unlocked) visual.packId = current.packId;
  for (const part of pricedParts(requested)) {
    if (part.price && !owns(part)) {
      const slot = part.slot as keyof VehicleVisualLoadout;
      Object.assign(visual, { [slot]: current[slot] });
      partial = true;
    }
  }
  return { visual, partial };
}

/**
 * Applies a full saved build (visual + mechanical + tuning) while strictly preserving
 * current items in any locked/unowned slot. Quick switching never invokes checkout.
 */
export function ownedPresetBuild(
  curVisual: VehicleVisualLoadout,
  curMech: VehicleMechanicalLoadout,
  reqVisual: VehicleVisualLoadout,
  reqMech: VehicleMechanicalLoadout,
  unlockedPack: boolean,
  owns: (part: PricedPart) => boolean
): { visual: VehicleVisualLoadout; mech: VehicleMechanicalLoadout; partial: boolean } {
  const visRes = ownedPresetVisual(curVisual, reqVisual, unlockedPack, owns);
  let partial = visRes.partial;
  const mech: VehicleMechanicalLoadout = { ...reqMech, tuning: { ...reqMech.tuning } };
  for (const part of pricedParts(reqVisual, reqMech)) {
    if (part.price && !owns(part) && MECHANICAL_SLOTS.includes(part.slot as MechanicalSlot)) {
      const slot = part.slot as MechanicalSlot;
      Object.assign(mech, { [slot]: curMech[slot] });
      partial = true;
    }
  }
  const cleanMech = sanitizeMechanicalLoadout(mech, visRes.visual);
  return { visual: visRes.visual, mech: cleanMech, partial };
}
