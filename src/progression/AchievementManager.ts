import { TRACK_CONFIGS } from '../config/tracks';
import type { NeonApexProfileV2 as Profile } from '../core/profile/schema';
import { totalMastery } from '../core/profile/portable';
import { unpackPair } from '../core/profile/profile';
import { LICENSE_ROUTE, SECTOR_ROUTE_IDS } from '../race/RaceRoute';
import type { AIDifficulty, SteeringAssistMode } from '../settings/SettingsManager';
import { ALL_CAR_IDS, type CarId } from './VehicleVisualLoadout';
import { MECHANICAL_SLOTS } from './VehicleMechanicalLoadout';
import { ACHIEVEMENTS, type AchievementDef } from './AchievementCatalog';

export * from './AchievementCatalog';

const FORWARD_TRACK_IDS = TRACK_CONFIGS.map((t) => t.id);

export interface AchievementRunContext {
  trackId: string;
  routeId: string;
  direction: 'forward' | 'reverse';
  mode: 'race' | 'time-trial' | 'license';
  carId: CarId;
  rank: number;
  topSpeedKmh: number;
  longestDriftMeters: number;
  completedDrifts: number;
  medal: 'gold' | 'silver' | 'bronze' | null;
  licensePassed: boolean;
  difficulty: AIDifficulty;
  steeringAssist: SteeringAssistMode;
  assistMask: number;
  isStock: boolean;
}

function hasRouteEntry(
  p: Profile,
  predicate: (key: string, entry: Profile['entries'][string]) => boolean
): boolean {
  for (const [key, entry] of Object.entries(p.entries)) {
    if (predicate(key, entry)) return true;
  }
  return false;
}

function hasFullSixSlotBuild(p: Profile): boolean {
  for (const carId of ALL_CAR_IDS) {
    const setup = p.setups[carId];
    if (!setup) continue;
    try {
      const { mech } = unpackPair(carId, setup);
      if (MECHANICAL_SLOTS.every((slot) => mech[slot] !== 'stock')) return true;
    } catch {
      // ignore invalid setup
    }
  }
  return false;
}

/** Deterministically computes all achievement IDs earned given profile state and optional just-finished run context. */
export function computeNewlyEarnedAchievements(
  p: Profile,
  ctx?: AchievementRunContext
): AchievementDef[] {
  const already = new Set(p.achievements?.unlocked ?? []);
  const earned = new Set<string>();

  const entries = Object.entries(p.entries);
  const anyRaceEntry = entries.length > 0;
  const licensePassed =
    Boolean(ctx?.mode === 'license' && ctx.licensePassed) ||
    hasRouteEntry(p, (k, e) => k.includes(`:${LICENSE_ROUTE.id}:forward:license:`) && Boolean(e[1]));

  const anyPodium =
    Boolean(ctx?.mode === 'race' && ctx.rank <= 3) ||
    hasRouteEntry(p, (k, e) => k.includes(':race:') && e[0] !== null && e[0] <= 3);

  const anyWin =
    Boolean(ctx?.mode === 'race' && ctx.rank === 1) ||
    hasRouteEntry(p, (k, e) => k.includes(':race:') && e[0] === 1);

  const anyReverseWin =
    Boolean(ctx?.mode === 'race' && ctx.direction === 'reverse' && ctx.rank === 1) ||
    hasRouteEntry(p, (k, e) => k.includes(':reverse:race:') && e[0] === 1);

  const hit300 =
    Boolean(ctx && ctx.topSpeedKmh >= 300) ||
    entries.some(([, e]) => e[2] >= 300);

  const nujiangWin =
    Boolean(ctx?.mode === 'race' && ctx.trackId === 'nujiang-72' && ctx.rank === 1) ||
    hasRouteEntry(p, (k, e) => k.startsWith('nujiang-72:') && k.includes(':race:') && e[0] === 1);

  const superAkinaWin =
    Boolean(ctx?.mode === 'race' && ctx.trackId === 'super-akina' && ctx.rank === 1) ||
    hasRouteEntry(p, (k, e) => k.startsWith('super-akina:') && k.includes(':race:') && e[0] === 1);

  const isleFinish =
    Boolean(ctx && ctx.trackId === 'isle-of-man') ||
    hasRouteEntry(p, (k, e) => k.startsWith('isle-of-man:') && e[3] >= 1);

  const goldSectors = SECTOR_ROUTE_IDS.filter(
    (routeId) =>
      (ctx?.mode === 'time-trial' && ctx.routeId === routeId && ctx.medal === 'gold') ||
      hasRouteEntry(p, (k, e) => k.includes(`:${routeId}:forward:time-trial:`) && e[1] === 'gold')
  ).length;

  const maxMasteryXp = Math.max(0, ...ALL_CAR_IDS.map((id) => totalMastery(p, id)?.[0] ?? 0));

  const allForwardCompleted = FORWARD_TRACK_IDS.every(
    (trackId) =>
      (ctx?.mode === 'race' && ctx.direction === 'forward' && ctx.trackId === trackId) ||
      hasRouteEntry(p, (k, e) => k.startsWith(`${trackId}:${trackId}:forward:forward:race:`) && e[3] >= 1)
  );

  const allFiveCarsWon = ALL_CAR_IDS.every(
    (id) => (totalMastery(p, id)?.[2] ?? 0) >= 1
  );

  if (ctx || anyRaceEntry) earned.add('NA001');
  if (licensePassed) earned.add('NA002');
  if (anyPodium) earned.add('NA003');
  if (anyWin) earned.add('NA004');
  if (anyReverseWin) earned.add('NA005');
  if (hit300) earned.add('NA006');
  if (ctx && ctx.longestDriftMeters >= 150) earned.add('NA007');
  if (ctx && ctx.completedDrifts >= 10) earned.add('NA008');
  if (nujiangWin) earned.add('NA009');
  if (superAkinaWin) earned.add('NA010');
  if (isleFinish) earned.add('NA011');
  if (goldSectors >= 1) earned.add('NA012');
  if (goldSectors >= SECTOR_ROUTE_IDS.length) earned.add('NA013');
  if (hasFullSixSlotBuild(p)) earned.add('NA014');
  if (maxMasteryXp >= 3000) earned.add('NA015');
  if (allForwardCompleted) earned.add('NA016');
  if (
    ctx &&
    ctx.mode === 'race' &&
    ctx.rank === 1 &&
    ctx.isStock &&
    ctx.difficulty === 'apex' &&
    ctx.steeringAssist === 'manual' &&
    ctx.assistMask === 0
  ) {
    earned.add('NA017');
  }
  if (allFiveCarsWon) earned.add('NA018');

  const newly: AchievementDef[] = [];
  for (const def of ACHIEVEMENTS) {
    if (earned.has(def.id) && !already.has(def.id)) {
      newly.push(def);
    }
  }
  return newly;
}
