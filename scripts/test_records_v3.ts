import assert from 'node:assert/strict';
import {
  computeAssistMask,
  CURRENT_RULESET,
  makeRecordKey,
  RecordsManagerImpl,
  STORAGE_KEY_V1,
  STORAGE_KEY_V2,
  STORAGE_KEY_V3,
  StorageLike,
} from '../src/records/RecordsManager';

class MemoryStorage implements StorageLike {
  public data = new Map<string, string>();
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.data.set(key, value);
  }
}

// 1. Verify P0 fix: bestRace and bestLap snapshots NEVER cross-contaminate metadata
{
  const mem = new MemoryStorage();
  const mgr = new RecordsManagerImpl(mem);

  const r1 = mgr.submitRouteResult({
    trackId: 'neo-tokyo',
    routeId: 'neo-tokyo:forward',
    direction: 'forward',
    mode: 'race',
    laps: 3,
    rank: 1,
    totalTime: 100.0,
    bestLapTime: 32.0,
    topSpeedKmh: 365,
    carId: 'apex-v12',
    assistProfile: 'standard',
    assistMask: computeAssistMask({ speedAssist: false }),
    tuningId: 'stock',
  });

  const r2 = mgr.submitRouteResult({
    trackId: 'neo-tokyo',
    routeId: 'neo-tokyo:forward',
    direction: 'forward',
    mode: 'race',
    laps: 3,
    rank: 2,
    totalTime: 103.0,
    bestLapTime: 31.0,
    topSpeedKmh: 358,
    carId: 'drift-k',
    assistProfile: 'hardcore',
    assistMask: computeAssistMask({ allowDriftNitro: true }),
    tuningId: 'drift',
  });

  assert.equal(r1.isNewBestRaceOverall, true);
  assert.equal(r1.isNewBestRaceStock, true);
  assert.equal(r2.isNewBestRaceOverall, false);
  assert.equal(r2.isNewBestLapOverall, true);
  assert.equal(r2.isNewBestLapStock, false);

  const rec = mgr.getRouteRecord({
    trackId: 'neo-tokyo',
    routeId: 'neo-tokyo:forward',
    direction: 'forward',
    mode: 'race',
    laps: 3,
    rulesetVersion: CURRENT_RULESET,
  })!;

  assert.equal(rec.overall.bestRace?.timeSec, 100.0);
  assert.equal(rec.overall.bestRace?.carId, 'apex-v12', 'bestRace carId must NOT be overwritten by faster lap!');
  assert.equal(rec.overall.bestRace?.tuningId, 'stock');
  assert.equal(rec.overall.bestLap?.timeSec, 31.0);
  assert.equal(rec.overall.bestLap?.carId, 'drift-k');
  assert.equal(rec.overall.bestLap?.tuningId, 'drift');
  assert.equal(rec.stock.bestRace?.timeSec, 100.0);
  assert.equal(rec.stock.bestLap?.timeSec, 32.0);
  assert.equal(rec.racesCompleted, 2);
}

// 2. Verify sector / license only write bestRace (never pollute bestLap or race trophies)
{
  const mem = new MemoryStorage();
  const mgr = new RecordsManagerImpl(mem);
  mgr.submitRouteResult({
    trackId: 'neo-tokyo',
    routeId: 'sector:neo-tokyo-sprint',
    direction: 'forward',
    mode: 'time-trial',
    laps: 1,
    rank: 1,
    totalTime: 48.25,
    bestLapTime: 48.25,
    topSpeedKmh: 372,
    medal: 'gold',
    checkpointTimes: [16.1, 32.4],
    carId: 'apex-v12',
    tuningId: 'stock',
  });
  const rec = mgr.getBestForRoute('sector:neo-tokyo-sprint', 'time-trial')!;
  assert.equal(rec.overall.bestRace?.timeSec, 48.25);
  assert.equal(rec.overall.bestLap, null, 'Sector mode must only record bestRace');
  assert.equal(mgr.getTrophy('neo-tokyo'), null, 'Solo sector must not award multi-car podium trophy');
}

// 3. Verify lossless idempotent v1 -> v2 -> v3 migration without forging unproven metadata
{
  const mem = new MemoryStorage();
  mem.setItem(
    STORAGE_KEY_V1,
    JSON.stringify({
      'hyperion-bay': {
        bestLapTime: 41.2,
        bestRaceTime: 125.6,
        bestRank: 1,
        topSpeedKmh: 380,
        racesCompleted: 4,
        bestLapsCount: 3,
      },
    })
  );
  const v2Key = makeRecordKey({
    trackId: 'neo-tokyo',
    routeId: 'neo-tokyo:forward',
    direction: 'forward',
    mode: 'race',
    laps: 2,
    rulesetVersion: CURRENT_RULESET,
  });
  mem.setItem(
    STORAGE_KEY_V2,
    JSON.stringify({
      schemaVersion: 2,
      migratedFromV1: false,
      entries: {
        [v2Key]: {
          schemaVersion: 2,
          rulesetVersion: CURRENT_RULESET,
          trackId: 'neo-tokyo',
          routeId: 'neo-tokyo:forward',
          direction: 'forward',
          mode: 'race',
          laps: 2,
          bestLapTime: 33.1,
          bestRaceTime: 68.5,
          bestRank: 2,
          medal: null,
          topSpeedKmh: 360,
          racesCompleted: 3,
          bestCheckpointTimes: [],
          carId: 'apex-v12',
          assistProfile: 'standard',
          speedAssist: false,
          tuningId: 'stock',
          updatedAt: 1700000000,
        },
      },
      trophies: {},
      routeTrophies: {},
    })
  );

  const mgr = new RecordsManagerImpl(mem);
  assert.ok(mem.getItem(STORAGE_KEY_V3), 'v3 store persisted');
  assert.ok(mem.getItem(STORAGE_KEY_V1), 'v1 preserved read-only');
  assert.ok(mem.getItem(STORAGE_KEY_V2), 'v2 preserved read-only');

  const v1Migrated = mgr.getTrackRecord('hyperion-bay', 3);
  assert.equal(v1Migrated?.bestRaceTime, 125.6);
  assert.equal(mgr.getTrophy('hyperion-bay'), 'gold');

  const v2Migrated = mgr.getRouteRecord({
    trackId: 'neo-tokyo',
    routeId: 'neo-tokyo:forward',
    direction: 'forward',
    mode: 'race',
    laps: 2,
    rulesetVersion: CURRENT_RULESET,
  })!;
  assert.equal(v2Migrated.overall.bestRace?.timeSec, 68.5);
  assert.equal(v2Migrated.stock.bestRace?.timeSec, 68.5);
  // Multi-run v2 entry cannot prove car attribution per snapshot -> marked 'legacy' rather than forged
  assert.equal(v2Migrated.overall.bestRace?.carId, 'legacy');
}

console.log('[PASS] Records v3 snapshot separation, dual views & lossless v1/v2->v3 migration verified');
