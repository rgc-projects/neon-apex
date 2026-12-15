import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  COSMETIC_STORAGE_KEY_V1,
  COSMETIC_STORAGE_KEY_V2,
  CosmeticManagerImpl,
} from '../src/progression/CosmeticManager';
import {
  GhostRecorder,
  GhostRecordKey,
  LEGACY_STORE_NAME,
  loadGhostRecordingV2,
  MAX_STORED_GHOSTS,
  saveGhostRecordingV2,
  STORE_NAME_V2,
} from '../src/race/GhostSystem';
import { CURRENT_RULESET, makeRecordKey, StorageLike } from '../src/records/RecordsManager';

class MemoryStorage implements StorageLike {
  public data = new Map<string, string>();
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.data.set(key, value);
  }
}

// Lightweight in-memory IndexedDB v1->v2 mock for headless migration & composite-key verification
function createMockIdbFactory(seedLegacy?: Array<Record<string, unknown>>) {
  const stores = new Map<string, Map<string, unknown>>();
  if (seedLegacy) {
    const leg = new Map<string, unknown>();
    for (const item of seedLegacy) {
      leg.set(String(item.routeId), item);
    }
    stores.set(LEGACY_STORE_NAME, leg);
  }

  const keyToStr = (k: unknown) => (Array.isArray(k) ? k.join('|') : String(k));

  const factory = {
    open(_name: string, _version: number) {
      const req: Record<string, unknown> = {};
      queueMicrotask(() => {
        const db = {
          objectStoreNames: {
            contains: (n: string) => stores.has(n),
          },
          createObjectStore: (n: string) => {
            if (!stores.has(n)) stores.set(n, new Map());
            return { indexNames: { contains: () => false }, createIndex() {} };
          },
          transaction: (storeName: string) => {
            const map = stores.get(storeName)!;
            const tx: Record<string, unknown> = {
              objectStore: () => ({
                get: (k: unknown) => {
                  const r: Record<string, unknown> = {};
                  queueMicrotask(() => {
                    r.result = map.get(keyToStr(k));
                    (r.onsuccess as (() => void) | undefined)?.();
                  });
                  return r;
                },
                put: (val: Record<string, unknown>) => {
                  const k =
                    storeName === STORE_NAME_V2
                      ? [val.trackId, val.routeId, val.direction, val.mode, val.laps, val.rulesetVersion, val.view]
                      : val.routeId;
                  map.set(keyToStr(k), val);
                },
                index: () => ({ openKeyCursor() {
                  const rows = [...map.entries()].sort(([, a], [, b]) => a.updatedAt - b.updatedAt);
                  const request = {};
                  const advance = () => {
                    const [key] = rows.shift()!;
                    const pk = key.split('|');
                    pk[4] = Number(pk[4]);
                    request.result = { primaryKey: pk, continue: advance };
                    request.onsuccess();
                  };
                  queueMicrotask(advance);
                  return request;
                } }),
                count: () => {
                  const r: Record<string, unknown> = {};
                  queueMicrotask(() => {
                    r.result = map.size;
                    (r.onsuccess as (() => void) | undefined)?.();
                    queueMicrotask(() => (tx.oncomplete as (() => void) | undefined)?.());
                  });
                  return r;
                },
                delete: (k: unknown) => {
                  map.delete(keyToStr(k));
                },
              }),
            };
            return tx;
          },
          close: () => {},
        };
        req.result = db;
        if (!stores.has(STORE_NAME_V2)) (req.onupgradeneeded as (() => void) | undefined)?.();
        (req.onsuccess as (() => void) | undefined)?.();
      });
      return req;
    },
  };
  return { factory: factory as unknown as IDBFactory, stores };
}

function makePackedSample(): number[] {
  const rec = new GhostRecorder();
  rec.capture(0, new THREE.Vector3(0, 0, 0), new THREE.Quaternion(), true);
  rec.capture(1.5, new THREE.Vector3(10, 0, -40), new THREE.Quaternion(), true);
  const built = rec.buildRecordingV2(
    {
      trackId: 'neo-tokyo',
      routeId: 'neo-tokyo:forward',
      direction: 'forward',
      mode: 'race',
      laps: 1,
      rulesetVersion: CURRENT_RULESET,
      view: 'overall',
    },
    { runId: 'tmp', totalTime: 45, carId: 'apex-v12' }
  )!;
  return built.packed;
}

async function run() {
  const packed = makePackedSample();
  const { factory, stores } = createMockIdbFactory([
    {
      routeId: 'neo-tokyo:forward',
      totalTime: 98.4,
      carId: 'apex-v12',
      updatedAt: 1000,
      packed,
    },
  ]);

  const key1Lap: GhostRecordKey = {
    trackId: 'neo-tokyo',
    routeId: 'neo-tokyo:forward',
    direction: 'forward',
    mode: 'race',
    laps: 1,
    rulesetVersion: CURRENT_RULESET,
    view: 'overall',
  };
  const key3Lap: GhostRecordKey = { ...key1Lap, laps: 3 };
  const key3Stock: GhostRecordKey = { ...key3Lap, view: 'stock' };

  // 1. Legacy v1 fallback matches ONLY when time matches within 50ms
  const wrongLegacy = await loadGhostRecordingV2(key1Lap, {
    expectedRunId: `legacy_race_${makeRecordKey(key1Lap)}`,
    legacyExpectedTimeSec: 34.0,
    idbFactory: factory,
  });
  assert.equal(wrongLegacy, null, 'Mismatched lap count legacy ghost must NOT play');

  const okLegacy = await loadGhostRecordingV2(key3Lap, {
    expectedRunId: `legacy_race_${makeRecordKey(key3Lap)}`,
    legacyExpectedTimeSec: 98.41,
    idbFactory: factory,
  });
  assert.ok(okLegacy, 'Provably matching legacy ghost should play');

  // 2. Composite keys isolate laps and views cleanly + enforce runId match
  assert.equal(
    await saveGhostRecordingV2(
      { ...key1Lap, runId: 'run-1L', totalTime: 34.2, carId: 'apex-v12', tuningId: 'stock', updatedAt: 2000, packed },
      factory
    ),
    true
  );
  assert.equal(
    await saveGhostRecordingV2(
      { ...key3Lap, runId: 'run-3L-over', totalTime: 96.1, carId: 'drift-k', tuningId: 'drift', updatedAt: 2001, packed },
      factory
    ),
    true
  );
  assert.equal(
    await saveGhostRecordingV2(
      { ...key3Stock, runId: 'run-3L-stock', totalTime: 97.5, carId: 'apex-v12', tuningId: 'stock', updatedAt: 2002, packed },
      factory
    ),
    true
  );

  const loaded1L = await loadGhostRecordingV2(key1Lap, { expectedRunId: 'run-1L', idbFactory: factory });
  assert.equal(loaded1L?.totalTime, 34.2);
  const mismatchRun = await loadGhostRecordingV2(key1Lap, { expectedRunId: 'run-OTHER', idbFactory: factory });
  assert.equal(mismatchRun, null, 'Mismatched runId must be rejected');
  for (const expectedRunId of [undefined, null, 'new-run', `legacy_race_${makeRecordKey(key3Lap)}`]) {
    assert.equal(await loadGhostRecordingV2(key1Lap, { expectedRunId, legacyExpectedTimeSec: 98.4, idbFactory: factory }), null);
  }

  const loaded3Over = await loadGhostRecordingV2(key3Lap, { expectedRunId: 'run-3L-over', idbFactory: factory });
  const loaded3Stock = await loadGhostRecordingV2(key3Stock, { expectedRunId: 'run-3L-stock', idbFactory: factory });
  assert.equal(loaded3Over?.tuningId, 'drift');
  assert.equal(loaded3Stock?.tuningId, 'stock');

  // 3. Enforce 20-ghost LRU budget without evicting newly saved ghost
  for (let i = 0; i < 24; i++) {
    await saveGhostRecordingV2(
      {
        trackId: `t-${i}`,
        routeId: `t-${i}:forward`,
        direction: 'forward',
        mode: 'race',
        laps: 1,
        rulesetVersion: CURRENT_RULESET,
        view: 'overall',
        runId: `r-${i}`,
        totalTime: 50 + i,
        carId: 'apex-v12',
        tuningId: 'stock',
        updatedAt: i >= 17 ? 100 - i : 3000 + i,
        packed,
      },
      factory
    );
  }
  assert.equal(stores.get(STORE_NAME_V2)!.size, MAX_STORED_GHOSTS, 'Must enforce 20-ghost cap');
  assert.ok(await loadGhostRecordingV2({ ...key1Lap, trackId: 't-23', routeId: 't-23:forward' }, { expectedRunId: 'r-23', idbFactory: factory }));
  const recorder = new GhostRecorder();
  const pos = new THREE.Vector3(), q = new THREE.Quaternion();
  recorder.capture(0, pos, q);
  recorder.capture(1.001, pos, q);
  recorder.freeze(1, pos.setX(100), q);
  recorder.capture(3.75, pos.setX(177), q, true);
  recorder.freeze(3.75, pos, q);
  const finish = recorder.buildRecordingV2(key1Lap, { runId: 'finish', totalTime: 1, carId: 'apex-v12' })!;
  assert.equal(finish.packed.length, 16);
  assert.deepEqual(finish.packed.slice(-8, -6), [1, 100]);

  // 4. Verify CosmeticStoreV2 migration from v1
  const mem = new MemoryStorage();
  mem.setItem(
    COSMETIC_STORAGE_KEY_V1,
    JSON.stringify({ unlocked: ['stock', 'silver-frost'], equippedId: 'silver-frost' })
  );
  const cm = new CosmeticManagerImpl(mem);
  assert.ok(mem.getItem(COSMETIC_STORAGE_KEY_V2), 'v2 cosmetic store created');
  assert.ok(mem.getItem(COSMETIC_STORAGE_KEY_V1), 'v1 cosmetic store preserved');
  assert.equal(cm.getLoadout('apex-v12').packId, 'silver-frost');
  assert.equal(cm.getLoadout('drift-k').packId, 'silver-frost');
  cm.updateLoadout('drift-k', { spoiler: 'gt-carbon', underglowRgb: 0xff2a9d });
  assert.equal(cm.getLoadout('drift-k').spoiler, 'gt-carbon');
  assert.equal(cm.getLoadout('apex-v12').spoiler, 'stock', 'Per-car loadouts must stay isolated');
  mem.setItem = () => { throw new Error('quota'); };
  assert.equal(cm.resetLoadout('drift-k'), false);
  assert.equal(cm.updateLoadout('drift-k', { spoiler: 'aero-fin' }), false);
  assert.equal(cm.equip('stock', 'drift-k'), false);
  assert.equal(cm.getLoadout('drift-k').spoiler, 'gt-carbon');

  console.log('[PASS] Ghost v2 composite key / runId / LRU + CosmeticStoreV2 migration verified');
}

await run();
