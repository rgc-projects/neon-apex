import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { computeSaveChecksum } from '@rgc/game-kit/core';
import { createGameSdk } from '@rgc/game-kit/sdk';
import {
  legacyKeys,
  migrateLegacyToProfile,
  mergeProfiles,
  normalizeProfile,
  encodeProfileBackupCode,
  encodeLegacyBackupCode,
  decodeProfileBackupCode,
  unpackPair,
} from '../src/core/profile';
import { ProfileRepository } from '../src/progression/ProfileRepository';
import { currencyManager, ECONOMY_STORAGE_KEY } from '../src/progression/CurrencyManager';
import {
  cosmeticManager,
  COSMETIC_STORAGE_KEY_V1,
  COSMETIC_STORAGE_KEY_V2,
} from '../src/progression/CosmeticManager';
import { performanceManager, PERFORMANCE_STORAGE_KEY } from '../src/progression/PerformanceManager';
import { masteryManager, MASTERY_STORAGE_KEY } from '../src/progression/MasteryManager';
import { writeBuilds, readBuilds } from '../src/progression/SavedBuilds';
import { ALL_CAR_IDS, createDefaultLoadout } from '../src/progression/VehicleVisualLoadout';
import { createDefaultMechanicalLoadout } from '../src/progression/VehicleMechanicalLoadout';
import { getAllRoutes } from '../src/race/RaceRoute';
import {
  makeRecordKey,
  recordsManager,
  RecordsManagerImpl,
  STORAGE_KEY_V1,
  STORAGE_KEY_V2,
  STORAGE_KEY_V3,
} from '../src/records/RecordsManager';

class Memory {
  values = new Map<string, string>();
  reads = new Set<string>();
  fail = 0;
  getItem(k: string) {
    this.reads.add(k);
    return this.values.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    if (this.fail && --this.fail === 0) throw Error('quota');
    this.values.set(k, v);
  }
  put(k: string, o: unknown) {
    this.setItem(k, JSON.stringify(o));
  }
  removeItem(k: string) {
    this.values.delete(k);
  }
}
const id = 'apex-v12';
const visual = { ...createDefaultLoadout('silver-frost'), primaryRgb: 0, spoiler: 'gt-carbon' as const };
const mech = createDefaultMechanicalLoadout();
mech.tuning.downforce = 6;
const key = {
  trackId: 'neo-tokyo',
  routeId: 'neo-tokyo:forward',
  direction: 'forward',
  mode: 'race',
  laps: 3,
} as const;
const input = {
  ...key,
  carId: id,
  rank: 1,
  totalTime: 90,
  topSpeedKmh: 369,
  bestLapTime: 29,
  assistMask: 9,
  checkpointTimes: [10, 52],
};
const mem = new Memory();
mem.put(COSMETIC_STORAGE_KEY_V1, { unlocked: ['silver-frost'], equippedId: 'silver-frost' });
mem.put(COSMETIC_STORAGE_KEY_V2, { schemaVersion: 2, unlocked: ['solar-gold'], byCar: { [id]: visual } });
mem.put(PERFORMANCE_STORAGE_KEY, { schemaVersion: 1, byCar: { [id]: mech } });
mem.put(ECONOMY_STORAGE_KEY, {
  schemaVersion: 1,
  credits: 12345,
  lifetimeEarned: 33333,
  starterGrantClaimed: true,
  ownedByCar: { [id]: ['engine:street-ecu'] },
});
mem.put(MASTERY_STORAGE_KEY, {
  [id]: { xp: 1900, wins: 1, racesCompleted: 3, totalKm: 123.4, totalDriftMeters: 180 },
});
for (const carId of ALL_CAR_IDS)
  assert.ok(
    writeBuilds(
      carId,
      Array.from({ length: 6 }, (_, i) => ({ name: '极速' + i, carId, visual, mech })),
      mem
    )
  );
mem.put('neon_apex_settings_v2', { private: 'never-export' });
mem.put('neon_apex_privacy_consent_v1', 'accepted');
mem.put(STORAGE_KEY_V1, { 'hyperion-bay': { bestRank: 1, bestRaceTime: 99, bestLapTime: 31, bestLapsCount: 3 } });
const v2 = { ...key, laps: 2 };
mem.put(STORAGE_KEY_V2, {
  schemaVersion: 2,
  migratedFromV1: false,
  entries: {
    [makeRecordKey(v2)]: {
      ...v2,
      schemaVersion: 2,
      bestRaceTime: 66,
      bestLapTime: 32,
      carId: id,
      tuningId: 'stock',
      racesCompleted: 2,
    },
  },
});
const v3 = new RecordsManagerImpl(null);
v3.submitRouteResult(input);
mem.put(STORAGE_KEY_V3, { ...v3.getStoreSnapshot(), migratedFromV1: false, migratedFromV2: false });
const original = new Map(mem.values);
const migrated = migrateLegacyToProfile(mem);
assert.deepEqual(mem.reads, new Set(legacyKeys));
assert.equal(mem.reads.size, 14);
assert.deepEqual(migrated, migrateLegacyToProfile(mem));
assert.deepEqual(original, mem.values);
assert.equal(migrated.wallet.credits, 12345);
assert.equal(migrated.wallet.lifetimeEarned, 33333);
assert.deepEqual(migrated.ownedByCar[id], ['engine:street-ecu', 'spoiler:gt-carbon']);
assert.ok(migrated.unlocked.includes('solar-gold') && migrated.unlocked.includes('silver-frost'));
assert.deepEqual(migrated.mastery[id], [1900, 3, 1, 1234, 180]);
assert.deepEqual(unpackPair(id, migrated.setups[id]!), { visual, mech });
assert.equal(Object.keys(migrated.entries).length, 3);
assert.equal(migrated.trophies['hyperion-bay'][0], 1);
assert.equal(migrated.entries[makeRecordKey(v2)][5][0]?.[0], 66);
assert.equal(migrated.entries[makeRecordKey(key)][4][0]?.[5], 9);
for (const car of ALL_CAR_IDS) assert.equal(migrated.builds[car]?.length, 6);
assert.ok(!JSON.stringify(migrated).includes('never-export'));
const repository = new ProfileRepository(mem);
assert.ok(repository.healthy);
repository.bind();
assert.equal(masteryManager.getCarLevelInfo(id).level, 4);
assert.equal(readBuilds(id).length, 6);
assert.equal(performanceManager.getLoadout(id, visual).tuning.downforce, 6);
assert.equal(currencyManager.getBalance(), 12345);
assert.ok(currencyManager.purchasePart(id, 'rimStyle', 'mesh-bbs').ok);
assert.ok(writeBuilds(id, readBuilds(id).slice(1)));
const current = repository.snapshot();
assert.equal(mergeProfiles(current, migrated).builds[id]?.length, 5);
for (const [k, v] of original) assert.equal(mem.getItem(k), v);
mem.setItem(repository.slots.primary, '{"broken":');
const healed = new ProfileRepository(mem);
assert.deepEqual(healed.snapshot(), current);
assert.equal(mem.getItem(healed.slots.primary), mem.getItem(healed.slots.backup));
assert.equal(new ProfileRepository(mem, { scope: 'account1' }).snapshot().wallet.credits, 8000);
console.log(
  '[PASS] 14-key read-only migration, five full garages, tombstones, isolation, current backup recovery'
);

const stress = new RecordsManagerImpl(null);
for (const route of getAllRoutes())
  for (const laps of route.mode === 'race' ? [1, 2, 3] : [1]) {
    stress.submitRouteResult({
      ...input,
      trackId: route.trackId,
      routeId: route.id,
      direction: route.direction,
      mode: route.mode,
      laps,
      medal: route.mode === 'race' ? null : 'gold',
    });
  }
mem.put(STORAGE_KEY_V3, stress.getStoreSnapshot());
const full = migrateLegacyToProfile(mem);
assert.equal(Object.keys(full.entries).length, 63);
const code = encodeLegacyBackupCode(full);
assert.match(code, /^NAP1:[a-zA-Z0-9_-]+\.[a-f0-9]{4}$/);
assert.deepEqual(await decodeProfileBackupCode(code), { ok: true, profile: full });
assert.deepEqual(await decodeProfileBackupCode(code.replace('NAP1:', 'NAP3:')), { ok: false, reason: 'version' });
assert.deepEqual(await decodeProfileBackupCode('NAP1:ab'), { ok: false, reason: 'format' });
assert.deepEqual(await decodeProfileBackupCode(code.slice(0, 5) + 'x' + code.slice(6)), {
  ok: false,
  reason: 'checksum',
});
assert.throws(() => normalizeProfile({ ...full, wallet: { ...full.wallet, credits: -1 } }));
assert.throws(() => normalizeProfile({ ...full, ownedByCar: { [id]: ['engine:fake'] } }));
assert.throws(() => normalizeProfile({ ...full, schemaVersion: 2 }));
console.log(
  '[PASS] 63 PB combinations, NAP1 CRC, version, validation and Unicode round trip:',
  Buffer.byteLength(JSON.stringify(full)),
  'B'
);

function race(repo: ProfileRepository, runId: string, lap: number, rank: number) {
  return repo.settle(runId, () => {
    const run = recordsManager.submitRouteResult({
      ...input,
      runId,
      bestLapTime: lap,
      rank,
      medal: rank === 1 ? 'gold' : 'bronze',
    });
    masteryManager.recordRun({ carId: id, distanceKm: 10, wonOrGold: rank === 1, driftMeters: 200 });
    cosmeticManager.syncFromRecords();
    return currencyManager.awardRacePayout({
      distanceKm: 10,
      rank,
      difficulty: 'apex',
      raceMode: 'race',
      driftMeters: 200,
      completedDrifts: 2,
      isNewBest: true,
      isFirstConquer: run.previousBestRace === null,
    });
  });
}
const disk = new Memory(),
  a = new ProfileRepository(disk);
a.bind();
let notifications = 0;
currencyManager.subscribe(() => notifications++);
for (const fail of [1, 2]) {
  const original = new Map(disk.values);
  disk.fail = fail;
  assert.equal(currencyManager.checkout(id, { ...visual, packId: 'stock' }, mech).reason, 'storage');
  assert.equal(currencyManager.getBalance(), 8000);
  assert.equal(cosmeticManager.getLoadout(id).spoiler, 'stock');
  assert.deepEqual(disk.values, original);
  disk.fail = fail;
  assert.equal(race(a, 'failed', 23, 1), null);
  assert.equal(masteryManager.getCarRecord(id).xp, 0);
  assert.equal(recordsManager.getRouteRecord(key), null);
  assert.deepEqual(disk.values, original);
  assert.equal(notifications, 0);
}
assert.ok(currencyManager.checkout(id, { ...visual, packId: 'stock' }, mech).ok);
const wing = a.snapshot();
const payA = race(a, 'race_a', 30, 3)!;
assert.equal(race(a, 'race_a', 30, 3), null);
const b = new ProfileRepository(new Memory());
b.bind();
assert.ok(currencyManager.purchasePart(id, 'rimStyle', 'forged-5').ok);
const payB = race(b, 'race_b', 24, 1)!;
const A = a.snapshot(),
  B = b.snapshot(),
  merged = mergeProfiles(A, B);
assert.deepEqual(merged.ownedByCar[id], ['rimStyle:forged-5', 'spoiler:gt-carbon']);
assert.equal(merged.entries[makeRecordKey(key)][4][1]?.[0], 24);
assert.equal(merged.entries[makeRecordKey(key)][1], 'gold');
assert.equal(merged.mastery[id]?.[2], 1);
assert.equal(merged.wallet.credits, 8000 + payA.totalCr + payB.totalCr - 1500 - 4200 - 2600);
assert.deepEqual(mergeProfiles(A, merged), merged);
assert.deepEqual(mergeProfiles(B, A), merged);
for (const [label, profile] of Object.entries({ fresh: new ProfileRepository(new Memory()).snapshot(), early: A, mid: merged, full })) {
  const old = encodeLegacyBackupCode(profile);
  const next = await encodeProfileBackupCode(profile);
  assert.match(next, /^NAP2:[a-zA-Z0-9_-]+\.[a-f0-9]{4}$/);
  assert.deepEqual(await decodeProfileBackupCode(next), { ok: true, profile });
  assert.deepEqual(await decodeProfileBackupCode(next.slice(0, -1) + (next.endsWith('0') ? '1' : '0')),
    { ok: false, reason: 'checksum' });
  console.log(`[NAP2] ${label}: ${old.length} -> ${next.length} bytes/chars, ${((1 - next.length / old.length) * 100).toFixed(1)}% smaller`);
  assert.ok(next.length <= old.length * 0.35);
}
const duplicate = new ProfileRepository(new Memory());
duplicate.bind();
assert.ok(currencyManager.checkout(id, { ...visual, packId: 'stock' }, mech).ok);
assert.equal(mergeProfiles(wing, duplicate.snapshot()).wallet.credits, 3800);
assert.ok(currencyManager.checkout(id, createDefaultLoadout(), createDefaultMechanicalLoadout()).ok);
const newer = duplicate.snapshot();
newer.setups[id]!.updatedAtMs = wing.setups[id]!.updatedAtMs + 1;
assert.deepEqual(mergeProfiles(newer, wing).setups, newer.setups);
const backupBeforeRestore = new Map(disk.values);
a.bind();
disk.fail = 2;
assert.equal(a.restore(B, a.version), false);
assert.deepEqual(a.snapshot(), A);
assert.deepEqual(disk.values, backupBeforeRestore);
assert.equal(currencyManager.getBalance(), A.wallet.credits);
assert.equal(a.restore(A, a.version), true);
const more = structuredClone(migrated);
more.builds[id]!.forEach((b, i) => {
  b.name = 'B' + i;
  b.updatedAtMs = i + 1;
});
const capped = mergeProfiles(migrated, more);
assert.equal(capped.builds[id]!.length, 6);
assert.equal(Object.keys(capped.deleted[id]!).length, 6);
assert.deepEqual(mergeProfiles(capped, migrated), capped);
const unknown = new Memory();
unknown.setItem(a.slots.primary, 'broken');
unknown.setItem(a.slots.backup, 'broken');
const quarantined = new ProfileRepository(unknown);
assert.equal(quarantined.healthy, false);
assert.equal(quarantined.restore(A, 0), false);
assert.equal(unknown.getItem(a.slots.primary), 'broken');
const c = new ProfileRepository(new Memory());
c.bind();
assert.ok(currencyManager.purchasePart(id, 'engine', 'race-forged').ok);
const overspent = mergeProfiles(wing, c.snapshot());
assert.equal(overspent.wallet.debtCr, 2400);
assert.equal(overspent.wallet.credits, 0);
assert.ok(c.restore(wing, c.version));
assert.equal(currencyManager.getBalance(), 0);
const payC = race(c, 'race_c', 32, 1)!;
assert.equal(currencyManager.getBalance(), payC.totalCr - 2400);
assert.equal(c.restore(wing, 0), false);
console.log(
  '[PASS] two-slot rollback, atomic settlements, duplicate races, first clears, concurrent purchases, debt recovery'
);

for (let i = 1; i <= 1000; i++) {
  const left = { ...A, mastery: { [id]: [i * 31, i, i % 2, i * 17, i * 5] } };
  const right = { ...B, mastery: { [id]: [i * 7, i * 2, i, i * 2, i * 16] } };
  const union = mergeProfiles(left, right);
  assert.deepEqual(mergeProfiles(right, left), union);
  assert.deepEqual(mergeProfiles(union, union), union);
  assert.deepEqual(union.ownedByCar[id], merged.ownedByCar[id]);
}
console.log('[PASS] 1000 deterministic, commutative and idempotent merge cases');

// P0 supports the released offline SDK. Exercise the rebuilt workspace SDK until its next tag ships.
const kit = existsSync('../rgc-game-kit/dist/sdk/index.js')
  ? await import('../../rgc-game-kit/dist/sdk/index.js')
  : { createGameSdk };
let pushed: unknown;
const cloud = {
  id: 'local',
  save: {
    isSupported: () => true,
    pull: async () => ({
      revision: 'r4',
      envelope: {
        gameId: 'neon-apex',
        slot: 'main',
        schemaVersion: 1,
        payload: B,
        checksum: computeSaveChecksum(JSON.stringify(B)),
        progressScore: 0,
        updatedAtMs: 1,
      },
    }),
    push: async (_slot: string, env: unknown) => {
      pushed = env;
      return { ok: true };
    },
  },
};
const sdk = kit.createGameSdk({ gameId: 'neon-apex', cloud, platform: { id: 'web' } });
if ('supportsMerge' in sdk.storage.createCloudSync({})) {
  const coordinator = a.createCloudSync(sdk.storage);
  assert.ok(await coordinator.pullAndMerge());
  assert.deepEqual(a.snapshot(), merged);
  assert.deepEqual(pushed.payload, merged);
  assert.equal(pushed.revision, 'r4');
  console.log('[PASS] SyncCoordinator uploads the canonical merged profile with the pulled revision');
} else {
  assert.throws(() => a.createCloudSync(sdk.storage), /upgrade SDK/);
  console.log('[PASS] legacy offline SDK rejects unsafe cloud activation');
}
