import assert from 'node:assert/strict';
import { GameEngine } from '../src/game/GameEngine';
import { ResultsUI } from '../src/ui/ResultsUI';
import { masteryManager } from '../src/progression/MasteryManager';
import { cosmeticManager } from '../src/progression/CosmeticManager';
import { recordsManager } from '../src/records/RecordsManager';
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
    checkpointTimes: [12, 34],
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
  assert.equal(rec.overall.bestRace?.runId, r1.runId);
  assert.deepEqual(rec.overall.bestRace?.checkpointTimes, []);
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
  const partial = mgr.getStoreSnapshot();
  partial.migratedFromV1 = false;
  for (const [key, entry] of Object.entries(partial.entries)) {
    if (entry.trackId === 'hyperion-bay') delete partial.entries[key];
  }
  mem.setItem(STORAGE_KEY_V3, JSON.stringify(partial));
  const restored = new RecordsManagerImpl(mem);
  assert.equal(restored.getTrackRecord('hyperion-bay', 3)?.bestRaceTime, 125.6);
  assert.ok(restored.getStoreSnapshot().migratedFromV1);
}

// Exercise the actual settlement and restart methods without creating a WebGL context.
{
  const record = recordsManager.submitRouteResult;
  const progression = masteryManager.recordRun;
  const unlock = cosmeticManager.syncFromRecords;
  const writes: string[] = [];
  const player = { spec: { id: 'apex-v12' }, rank: 1, totalLaps: 1, finishTime: 55 };
  const engine = Object.assign(Object.create(GameEngine.prototype), {
    selectedRoute: { id: 'test', kind: 'circuit', mode: 'race' }, playerRacer: player, racers: [player],
    spline: { totalLength: 1000 }, hud: { setVisible() {} }, audio: { setEngineActive() {} },
    ghostRecorder: { buildRecordingV2() { writes.push('ghost'); return null; } },
    resultsUI: { show(res) { engine.result = res; } }, startRace(policy) { engine.restarted = policy; },
  });
  try {
    recordsManager.submitRouteResult = () => { writes.push('record'); return { runId: 'current', isNewBestRaceOverall: true }; };
    masteryManager.recordRun = () => { writes.push('mastery'); return { info: {} }; };
    cosmeticManager.syncFromRecords = () => { writes.push('unlock'); return []; };
    for (const [mode, recordEligible, progressionEligible, ghostWriteEligible, expected] of [
      ['lab-test', false, false, false, []], ['lab-test', true, true, true, []],
      ['official', false, false, true, []], ['official', true, false, false, ['record']],
      ['official', true, true, true, ['record', 'mastery', 'ghost', 'unlock']],
    ]) {
      engine.session = { mode, recordEligible, progressionEligible, ghostWriteEligible };
      engine.restartRace();
      assert.equal(engine.restarted, engine.session);
      writes.length = 0;
      engine.showResults([player]);
      assert.deepEqual(writes, expected);
      assert.equal(engine.result.unofficial, mode !== 'official' || !recordEligible);
    }
    const ui = Object.assign(Object.create(ResultsUI.prototype), {
      lastResults: engine.result, root: { classList: { contains: () => true } }, render() {},
    });
    ui.markGhostSaved('previous');
    assert.equal(ui.lastResults.ghostSaved, false);
    ui.markGhostSaved('current');
    assert.equal(ui.lastResults.ghostSaved, true);
    console.log('[PASS] GameEngine: policy matrix, restart, result badge and stale ghost callback');
  } finally {
    recordsManager.submitRouteResult = record;
    masteryManager.recordRun = progression;
    cosmeticManager.syncFromRecords = unlock;
  }
}

console.log('[PASS] Records v3 snapshot separation, dual views & lossless v1/v2->v3 migration verified');
