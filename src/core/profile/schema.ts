import type { CarId } from '../../progression/VehicleVisualLoadout';
import type { TrophyTier } from '../../records/RecordsManager';
import type { ControlSettings } from '../../settings/SettingsManager';
import type { HudCustomSlotId, HudLayoutId, HudLayoutProfile } from '../../settings/TouchHudLayout';
import type { Language } from '../../i18n/i18n';

export type ByCar<T> = Partial<Record<CarId, T>>;
export type Stamp = { updatedAtMs: number; writer: string; seq: number };
export type Pair = { livery: string; tune: string };
export type Setup = Pair & Stamp;
export type NamedBuild = Setup & { name: string };
export type Best = [
  sec: number,
  runId: string,
  car: CarId | 'legacy',
  tuning: string,
  steering: string,
  assistMask: number | null,
  atMs: number | null,
];
export type RaceBest = [...Best, checkpoints: number[]];
export type View = [race: RaceBest | null, lap: Best | null];
export type Result = [
  rank: number | null,
  medal: TrophyTier,
  kmh: number,
  races: number,
  overall: View,
  stock: View,
];
export type Trophy = [rank: number, races: number, lapSec: number | null, kmh: number];
export type Mastery = [xp: number, races: number, wins: number, tenthsKm: number, driftM: number];
export type Baseline = { id: string; credits: number; lifetimeEarned: number; starterGrantClaimed: true };
export interface WalletV1 {
  scaleVersion?: 1 | 2;
  base: Baseline;
  walletEpoch: number;
  ledgerSeq: number;
  earned: Record<string, [seq: number, totalCr: number]>;
  first: string[];
  paid: ByCar<Record<string, [catalog: 1 | 2, cost: number]>>;
  credits: number;
  lifetimeEarned: number;
  debtCr: number;
}
export interface NeonApexProfileV1 {
  schemaVersion: 1;
  wallet: WalletV1;
  ownedByCar: ByCar<string[]>;
  unlocked: string[];
  setups: ByCar<Setup>;
  builds: ByCar<NamedBuild[]>;
  deleted: ByCar<Record<string, Stamp>>;
  entries: Record<string, Result>;
  trophies: Record<string, Trophy>;
  routeTrophies: Record<string, NonNullable<TrophyTier>>;
  mastery: ByCar<Mastery>;
}

export type Register<T> = { value: T; clock: number; writer: string };
export type Portable = Pick<ControlSettings, 'steerMode' | 'steeringAssist' | 'speedAssist' | 'autoThrottle' |
  'steerSensitivity' | 'defaultCamera' | 'aiDifficulty' | 'buttonScale' | 'buttonOpacity' | 'showGhost'> & { language: Language };
export interface HudLayoutsProfileV2 {
  active?: Register<HudLayoutId>;
  slots?: Partial<Record<HudCustomSlotId, Register<HudLayoutProfile>>>;
}
export interface AchievementsProfileV2 {
  unlocked: string[];
  unlockedAt?: Record<string, number>;
}
export interface NeonApexProfileV2 extends Omit<NeonApexProfileV1, 'schemaVersion'> {
  schemaVersion: 2;
  prefs: { [K in keyof Portable]?: Register<Portable[K]> };
  favorites: Record<string, Register<boolean>>;
  masteryDelta: ByCar<Record<string, Mastery>>;
  shop: { freeCars: CarId[]; paidCars: ByCar<[number, number]>; veteranGrantV1: boolean };
  hudLayouts?: HudLayoutsProfileV2;
  achievements?: AchievementsProfileV2;
}

export function check(condition: unknown, reason = 'corrupt'): asserts condition {
  if (!condition) throw new Error(reason);
}
export function uint(n: number, max = Number.MAX_SAFE_INTEGER) {
  check(Number.isSafeInteger(n) && n >= 0 && n <= max);
  return n;
}
export function tuple(a: unknown, size: number) {
  check(Array.isArray(a) && a.length === size);
}
export function keys(o: object) {
  check(o && typeof o === 'object' && !Array.isArray(o));
  return Object.keys(o).sort();
}
export function unique(list: string[]) {
  check(Array.isArray(list) && list.every((s) => typeof s === 'string'));
  return [...new Set(list)].sort();
}
export const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
export const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
export const legacyStamp: Stamp = { updatedAtMs: 0, writer: 'legacy', seq: 0 };
export const maxTime = 4102444800000; // 2100; relative clock skew is checked at the boundary.
export function writerId(s: string) {
  check(typeof s === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(s) && !(s in Object.prototype));
  return s;
}
