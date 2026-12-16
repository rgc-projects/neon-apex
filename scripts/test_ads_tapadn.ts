import assert from 'node:assert/strict';
import { CapacitorPlatformAdapter } from '@rgc/game-kit/adapter/capacitor';
import { WebPlatformAdapter } from '@rgc/game-kit/adapter/web';
import { LocalCloudProvider } from '@rgc/game-kit/cloud/local';
import { createGameSdk } from '@rgc/game-kit/sdk';
import { AudioEngine } from '../src/audio/AudioEngine';
import { decodeProfileBackupCode, encodeProfileBackupCode, mergeProfiles } from '../src/core/profile';
import { ProfileRepository } from '../src/progression/ProfileRepository';
import { currencyManager } from '../src/progression/CurrencyManager';
import { RewardedAdService } from '../src/progression/RewardedAdService';
import type { RewardedPlugin } from '../src/platform/NativeBridge';
import config from '../rgc.config';

const data = new Map<string, string>();
let failWrite = '';
const disk = {
  getItem: (key: string) => data.get(key) ?? null,
  setItem: (key: string, value: string) => {
    if (key === failWrite) throw Error('disk full');
    data.set(key, value);
  },
  removeItem: (key: string) => { data.delete(key); },
};
const clock = Date.now;
let now = new Date(2026, 11, 16, 23, 55).getTime();
Date.now = () => now;
let enabled = true, configured = false, preloads = 0, shows = 0, checks = 0;
let mode: 'skip' | 'error' | 'success' | 'stalled' = 'error';
let finish!: (answer: { rewarded: boolean }) => void;
const plugin: RewardedPlugin = {
  async isConfigured() { checks++; return { configured, spaceId: '42' }; },
  async preloadRewarded({ adUnitId }) {
    assert.equal(adUnitId, '42');
    preloads++;
    return { cached: true };
  },
  async showRewarded({ adUnitId }) {
    assert.equal(adUnitId, '42');
    shows++;
    if (mode === 'stalled') return new Promise(resolve => { finish = resolve; });
    if (mode === 'error') throw Object.assign(Error('no fill'), { code: 'NO_FILL' });
    return { rewarded: mode === 'success' };
  },
};
const oldCap = globalThis.Capacitor;
Object.assign(globalThis, { Capacitor: { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { RgcAds: plugin } } });
const cloud = Object.assign(new LocalCloudProvider(), {
  remoteConfig: { fetchAll: async () => ({ adsEnabled: enabled }) },
});
const sdk = createGameSdk({ gameId: 'neon-apex', platform: new CapacitorPlatformAdapter(), cloud,
  defaultRemoteConfig: config.targets.android.defaultRemoteConfig });
const web = createGameSdk({ gameId: 'neon-apex', platform: new WebPlatformAdapter(), cloud,
  defaultRemoteConfig: { adsEnabled: true } });
const audio: boolean[] = [];
const sound = (active: boolean) => { audio.push(active); };
const ads = new RewardedAdService();
const repo = new ProfileRepository(disk, { sdk: sdk.storage });
repo.bind();
const daily = 'daily_supply', race = 'post_race_bonus';
try {
  const oldDocument = globalThis.document;
  try {
    const doc = { hidden: false };
    Object.assign(globalThis, { document: doc });
    const engine = new AudioEngine();
    const ctx = {
      state: 'running', currentTime: 0,
      async suspend() { await Promise.resolve(); this.state = 'suspended'; },
      async resume() { this.state = 'running'; },
    };
    Object.assign(engine, { ctx, initialized: true });
    engine.setAdActive(true);
    engine.setAdActive(false);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(ctx.state, 'running');
    engine.setAdActive(true);
    await new Promise(resolve => setImmediate(resolve));
    engine.resumeIfAllowed();
    engine.unlock();
    assert.equal(ctx.state, 'suspended');
    doc.hidden = true;
    engine.setAdActive(false);
    assert.equal(ctx.state, 'suspended');
    doc.hidden = false;
    engine.resumeIfAllowed();
    assert.equal(ctx.state, 'running');
    console.log('[PASS] delayed AudioContext suspension, foreground during playback and background close');
  } finally {
    if (oldDocument) globalThis.document = oldDocument;
    else Reflect.deleteProperty(globalThis, 'document');
  }
  assert.equal(config.targets.web.defaultRemoteConfig.adsEnabled, false);
  assert.equal(config.targets.taptap.defaultRemoteConfig.adsEnabled, false);
  assert.equal(config.targets.android.defaultRemoteConfig.adsEnabled, false);
  assert.equal(await ads.watch(daily), 'unavailable');
  await ads.startAfterConsent(web, plugin, repo, sound);
  await ads.startAfterConsent(sdk, undefined, repo, sound);
  assert.equal(checks, 0);
  const unconfigured = new RewardedAdService();
  await unconfigured.startAfterConsent(sdk, plugin, repo, sound);
  assert.equal(unconfigured.isAvailable, false);
  unconfigured.dispose();
  configured = true;
  enabled = false;
  await sdk.config.refresh();
  await ads.startAfterConsent(sdk, plugin, repo, sound);
  assert.equal(ads.isAvailable, false);
  assert.equal(preloads, 0);
  enabled = true;
  await sdk.config.refresh();
  assert.ok(ads.isAvailable);
  assert.equal(preloads, 1);
  assert.equal(shows, 0);
  assert.equal(await ads.watch(race, 'unsettled'), 'unavailable');
  assert.deepEqual(audio, []);
  console.log('[PASS] consent, platform, native configuration and remote switch gate preload/playback');

  for (const id of ['a', 'b', 'c', 'd']) repo.settle(id, () => true);
  const sync = repo.createCloudSync(sdk.storage, () => true);
  const before = repo.snapshot();
  assert.equal(await ads.watch(daily), 'failed');
  assert.equal(await ads.watch(daily), 'cooldown');
  now += 14999;
  assert.equal(ads.cooldownSec, 1);
  now++;
  mode = 'skip';
  assert.equal(await ads.watch(race, 'a'), 'skipped');
  assert.ok(repo.canRewardRun('a'));
  assert.equal(repo.adRemaining(race), 3);
  assert.equal(repo.adRemaining(daily), 1);
  assert.deepEqual(repo.snapshot(), before);
  assert.equal(sync.getSnapshot().hasDirtyChanges, false);
  assert.deepEqual(audio, [true, false, true, false]);
  now += 15000;
  mode = 'stalled';
  const pending = ads.watch(daily);
  assert.ok(ads.busy);
  assert.equal(audio.at(-1), true);
  assert.equal(await ads.watch(race, 'a'), 'busy');
  finish({ rewarded: true });
  assert.equal(await pending, 'credited');
  assert.equal(audio.at(-1), false);
  assert.equal(currencyManager.getBalance(), 86000);
  assert.ok(sync.getSnapshot().hasDirtyChanges);
  assert.equal(await ads.watch(daily), 'unavailable');
  assert.equal(await ads.watch(race, 'a'), 'cooldown');
  console.log('[PASS] no-fill, skip, audio, single flight, 15s cooldown and verified cloud-dirty credit');

  mode = 'success';
  for (const id of ['a', 'b', 'c']) {
    now += 15000;
    assert.equal(await ads.watch(race, id), 'credited');
    assert.equal(await ads.watch(race, id), 'unavailable');
    assert.equal(repo.grantAdReward(race, id), false);
  }
  assert.equal(await ads.watch(race, 'd'), 'unavailable');
  assert.equal(shows, 6);
  assert.equal(currencyManager.getBalance(), 104000);
  assert.equal(currencyManager.getLifetimeEarned(), 104000);
  assert.equal(data.get(repo.slots.primary), data.get(repo.slots.backup));
  const reload = new ProfileRepository(disk);
  assert.equal(reload.adRemaining(daily), 0);
  assert.equal(reload.adRemaining(race), 0);
  const credited = reload.snapshot();
  const backup = await decodeProfileBackupCode(await encodeProfileBackupCode(credited));
  assert.ok(backup.ok);
  assert.equal(mergeProfiles(credited, backup.profile).wallet.credits, 104000);
  assert.equal(mergeProfiles(credited, before).wallet.credits, 104000);
  now = new Date(2026, 11, 17, 0, 0).getTime();
  assert.equal(reload.adRemaining(daily), 1);
  assert.equal(reload.adRemaining(race), 3);
  assert.equal(reload.grantAdReward(race, 'a'), false);
  assert.equal(await ads.watch(race, 'a'), 'unavailable');
  assert.equal(await ads.watch(race, 'd'), 'credited');
  assert.equal(currencyManager.getBalance(), 110000);
  console.log('[PASS] 24000 CR/day, race idempotence across midnight, dual slots, backup and cloud merge');

  now += 15000;
  mode = 'stalled';
  const lost = ads.watch(daily);
  sdk.ads.handleAppResume();
  assert.equal(await lost, 'failed');
  finish({ rewarded: true });
  assert.equal(audio.at(-1), false);
  assert.equal(repo.adRemaining(daily), 1);
  now += 15000;
  const stale = ads.watch(daily);
  repo.switchTo(new ProfileRepository(disk, { scope: 'second' }));
  finish({ rewarded: true });
  assert.equal(await stale, 'saveFailed');
  assert.equal(currencyManager.getBalance(), 80000);
  now += 15000;
  mode = 'success';
  failWrite = repo.slots.primary;
  assert.equal(await ads.watch(daily), 'saveFailed');
  assert.equal(repo.adRemaining(daily), 1);
  assert.equal(new ProfileRepository(disk, { scope: 'second' }).snapshot().wallet.credits, 80000);
  console.log('[PASS] resume watchdog, late reward, account change and failed write cannot mint CR');
} finally {
  enabled = false;
  await sdk.config.refresh();
  ads.dispose();
  sdk.dispose();
  web.dispose();
  if (oldCap) globalThis.Capacitor = oldCap;
  else delete globalThis.Capacitor;
  Date.now = clock;
}
