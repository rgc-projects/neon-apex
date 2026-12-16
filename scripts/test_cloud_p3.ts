import assert from 'node:assert/strict';
import { inflateRawSync } from 'node:zlib';
import { CapacitorPlatformAdapter, type TapSdkPlugin } from '@rgc/game-kit/adapter/capacitor';
import { TapTapCloudProvider } from '@rgc/game-kit/cloud/taptap';
import { createGameSdk } from '@rgc/game-kit/sdk';
import { computeSaveChecksum } from '@rgc/game-kit/core';
import { ProfileRepository } from '../src/progression/ProfileRepository';
import { TapCloudSession } from '../src/progression/TapCloudSession';
import { currencyManager } from '../src/progression/CurrencyManager';
import { masteryManager } from '../src/progression/MasteryManager';
import { buildKey } from '../src/progression/SavedBuilds';
import { recordGuestRace } from '../src/ui/components/TapGuestPrompt';
import { decodeProfileBackupCode, encodeProfileBackupCode, isFreshEmpty, mergeProfiles } from '../src/core/profile';

const data = new Map<string, string>();
const disk = {
  getItem: (key: string) => data.get(key) ?? null,
  setItem: (key: string, value: string) => { data.set(key, value); },
  removeItem: (key: string) => { data.delete(key); },
};
let openId = '';
let loginAs = 'alpha';
let interactions = 0, lists = 0, creates = 0, updates = 0, fail = 0;
const archives = new Map<string, { dataBase64: string; fileId: string }>();
const tapSdk: TapSdkPlugin = {
  isConfigured: async () => ({ configured: true }),
  getCurrentAccount: async () => ({ loggedIn: !!openId, openId, name: '云端车手' }),
  login: async () => {
    interactions++;
    openId = loginAs;
    return tapSdk.getCurrentAccount();
  },
  logout: async () => { openId = ''; return { loggedIn: false }; },
  getArchiveList: async () => {
    lists++;
    const row = archives.get(openId);
    return { archives: row ? [{ uuid: openId, fileId: row.fileId, modifiedTime: 1, name: 'neon_apex_main' }] : [] };
  },
  getArchiveData: async ({ uuid, fileId }) => {
    const row = archives.get(uuid)!;
    assert.equal(row.fileId, fileId);
    return row;
  },
  saveArchive: async ({ uuid, name, dataBase64 }) => {
    assert.equal(name, 'neon_apex_main');
    assert.equal(uuid, archives.has(openId) ? openId : undefined);
    if (fail) throw Object.assign(Error('bridge error'), { code: String(fail) });
    const fileId = String(uuid ? ++updates : ++creates);
    archives.set(openId, { fileId, dataBase64 });
    return { uuid: openId, fileId, modifiedTime: Date.now() };
  },
  deleteArchive: async () => {},
};

const sdk = createGameSdk({ gameId: 'neon-apex', platform: new CapacitorPlatformAdapter({ tapSdk }),
  cloud: new TapTapCloudProvider({ tapSdk }) });
await sdk.init({ installCrashHandlers: false });
const repo = new ProfileRepository(disk, { sdk: sdk.storage });
repo.bind();
const web = new TapCloudSession(sdk, undefined, repo, disk);
assert.equal(await web.start(), false);
web.dispose();
const session = new TapCloudSession(sdk, tapSdk, repo, disk);
const clock = Date.now;
let now = clock();
Date.now = () => now;
const carId = 'apex-v12';
try {
  assert.equal(await session.start(), false);
  assert.equal(interactions, 0);
  assert.equal(await session.syncNow(), false);
  assert.ok(currencyManager.purchasePart(carId, 'rimStyle', 'forged-5').ok);
  const guest = repo.snapshot();
  assert.equal(lists, 0);
  assert.ok(await session.login());
  assert.equal(interactions, 1);
  assert.deepEqual(repo.snapshot(), guest);
  assert.equal(creates, 1);
  const alphaKey = repo.slots.primary;
  assert.ok(!alphaKey.includes(openId));
  const run = () => masteryManager.recordRun({ carId, distanceKm: 10, wonOrGold: true, driftMeters: 250 });
  repo.settle('p3', run);
  const raced = repo.snapshot();
  assert.ok(session.snapshot?.hasDirtyChanges);
  assert.equal(await session.flush(), false);
  assert.equal(session.snapshot?.nextAutoSyncAtMs, now + 6000);
  now += 6000;
  fail = 400001;
  assert.equal(await session.flush(), false);
  assert.equal(session.snapshot?.nextAutoSyncAtMs, now + 65000);
  const count = lists;
  assert.equal(await session.syncNow(), false);
  assert.equal(lists, count);
  now += 65000;
  fail = 0;
  assert.ok(await session.flush());
  assert.equal(updates, 1);
  assert.equal(session.status, 'synced');
  assert.ok(await session.logout());
  assert.deepEqual(repo.snapshot(), guest);
  assert.equal(await session.flush(), false);
  assert.equal(lists, count + 1); // successful retry refreshed the revision

  // Simulate play on another device, then a silent restore on this one.
  const remote = structuredClone(guest);
  remote.unlocked.push('silver-frost');
  const row = archives.get('alpha')!;
  const env = JSON.parse(Buffer.from(row.dataBase64, 'base64').toString());
  env.payload = remote;
  env.checksum = computeSaveChecksum(JSON.stringify(remote));
  row.dataBase64 = Buffer.from(JSON.stringify(env)).toString('base64');
  openId = 'alpha';
  assert.ok(await session.start());
  assert.equal(interactions, 1);
  assert.equal(repo.slots.primary, alphaKey);
  assert.deepEqual(repo.snapshot(), mergeProfiles(raced, remote));
  assert.equal(updates, 2);
  assert.deepEqual(JSON.parse(Buffer.from(archives.get('alpha')!.dataBase64, 'base64').toString()).payload, repo.snapshot());

  now += 65000;
  repo.settle('offline', run);
  const offline = repo.snapshot();
  fail = 300001;
  assert.equal(await session.flush(), false);
  assert.equal(session.status, 'auth-required');
  assert.equal(session.player, undefined);
  assert.deepEqual(repo.snapshot(), guest);
  fail = 0;
  loginAs = 'beta';
  assert.ok(await session.login());
  assert.ok(isFreshEmpty(repo.snapshot()));
  assert.equal(creates, 1);
  assert.ok(await session.logout());
  loginAs = 'alpha';
  assert.ok(await session.login());
  assert.deepEqual(repo.snapshot(), offline);
  console.log('[PASS] P3 guest claim, silent restore, domain merge, create/update, cooldown, auth expiry, account isolation');

  const backup = await encodeProfileBackupCode(offline);
  const payload = Buffer.from(backup.slice(5, -5), 'base64url');
  assert.equal(JSON.parse(inflateRawSync(payload).toString()).v, 2);
  const native = [globalThis.CompressionStream, globalThis.DecompressionStream] as const;
  let fallback: string;
  try {
    Object.assign(globalThis, { CompressionStream: undefined, DecompressionStream: undefined });
    assert.deepEqual(await decodeProfileBackupCode(backup), { ok: true, profile: offline });
    fallback = await encodeProfileBackupCode(offline);
  } finally {
    [globalThis.CompressionStream, globalThis.DecompressionStream] = native;
  }
  assert.deepEqual(await decodeProfileBackupCode(fallback), { ok: true, profile: offline });
  console.log('[PASS] NAP2 raw DEFLATE interoperability and no-stream WebView fallback');

  const legacyCode = 'NAP2:q1YqU7Iy1FHKVbKqVkosSK3QLTM0UrKKNjQ10DHUMdQxNdAxNoit1VEqVbKKVirOzClLLdJNK8ovLlGKrQUA.ddbe';
  const decoded = await decodeProfileBackupCode(legacyCode);
  assert.ok(decoded.ok);
  assert.equal(decoded.profile.schemaVersion, 2);
  assert.deepEqual(decoded.profile.mastery[carId], [150, 1, 1, 50, 30]);
  assert.ok(decoded.profile.unlocked.includes('silver-frost'));
  assert.ok(decoded.profile.shop.veteranGrantV1);

  const nativeTimeout = globalThis.setTimeout, nativeClear = globalThis.clearTimeout;
  const queue = new Map<number, () => void>();
  const fire = async (delay: number) => {
    now += delay;
    const cb = queue.get(now);
    assert.ok(cb, `no sync scheduled after ${delay}ms: ${[...queue.keys()].map(t => t - now)}`);
    queue.delete(now);
    cb();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(session.status, 'synced');
  };
  try {
    globalThis.setTimeout = (cb, ms) => { queue.set(now + ms, cb); return now + ms; };
    globalThis.clearTimeout = id => { queue.delete(id); };
    now += 6000;
    const before = updates;
    repo.settle('debounce', run);
    await fire(800);
    assert.equal(updates, before + 1);
    repo.setFavorite('neo-tokyo:forward', true);
    await fire(6000); // cooldown wins over 5000
    assert.equal(updates, before + 2);
    now += 6000;
    repo.updatePreferences({ language: 'zh' });
    now += 1000;
    repo.updatePreferences({ autoThrottle: false });
    assert.equal(queue.size, 1);
    await fire(5000);
    assert.equal(updates, before + 3);
    for (let i = 0; i < 4; i++) {
      repo.updatePreferences({ buttonOpacity: .5 + .1 * i });
      if (i !== 3) now += 4000;
    }
    await fire(3000); // 15s maxWait
    assert.equal(updates, before + 4);
    now += 6000;
    repo.setItem(buildKey(carId), '[]');
    await fire(1500);
    now += 29999;
    const reads = lists;
    assert.equal(await session.resume(), false);
    now++;
    assert.ok(await session.resume());
    assert.equal(lists, reads + 1);
    repo.setFavorite('neo-tokyo:forward', false);
    assert.ok(await session.flush());
    assert.equal(queue.size, 0);
  } finally {
    globalThis.setTimeout = nativeTimeout;
    globalThis.clearTimeout = nativeClear;
  }
  const pull = tapSdk.getArchiveData;
  let release!: () => void;
  const stalled = new Promise<void>(resolve => { release = resolve; });
  tapSdk.getArchiveData = async args => { await stalled; return pull(args); };
  const stale = session.syncNow();
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(session.working);
  assert.ok(await session.logout());
  loginAs = 'beta';
  assert.ok(await session.login());
  const switched = repo.snapshot();
  release();
  assert.equal(await stale, false);
  assert.equal(session.player?.id, 'beta');
  assert.equal(session.status, 'synced');
  assert.deepEqual(repo.snapshot(), switched);
  console.log('[PASS] native 800/1500/5000ms deadlines, maxWait, cooldown, pause/resume and stale account callback');

  const first = recordGuestRace(disk, 'first');
  assert.ok(first);
  first(false);
  for (let i = 0; i < 9; i++) assert.equal(recordGuestRace(disk, `race${i}`), undefined);
  now += 7 * 86400000 - 1;
  assert.equal(recordGuestRace(disk, 'early'), undefined);
  now++;
  const second = recordGuestRace(disk, 'again');
  assert.ok(second);
  second(false);
  now += 8 * 86400000;
  for (let i = 0; i < 9; i++) assert.equal(recordGuestRace(disk, `race${i}`), undefined);
  recordGuestRace(disk, 'tenth')!(true);
  now += 8 * 86400000;
  for (let i = 0; i < 12; i++) assert.equal(recordGuestRace(disk, `race${i}`), undefined);
  console.log('[PASS] guest prompt 7 days AND 10 new races, permanent dismissal');
} finally {
  Date.now = clock;
  session.dispose();
  sdk.dispose();
}
