import { ALL_CAR_IDS, isValidCarId, type CarId } from '../../progression/VehicleVisualLoadout';
import { getCarPrice, getCarShopEntry } from '../../progression/CarShop';
import { isValidAchievementId } from '../../progression/AchievementCatalog';
import {
  HUD_CUSTOM_SLOT_IDS,
  isCustomSlotId,
  isValidHudLayoutId,
  normalizeHudLayoutConfig,
  normalizeLayoutProfile,
  type HudCustomSlotId,
  type HudLayoutId,
  type HudLayoutProfile,
} from '../../settings/TouchHudLayout';
import { check, compare, keys, maxTime, tuple, uint, unique, writerId, type AchievementsProfileV2, type HudLayoutsProfileV2, type Mastery, type NeonApexProfileV2 as Profile,
  type Portable, type Register } from './schema';
import { carKeys } from './wallet';

const range = (min: number, max: number) => (n: unknown) => typeof n === 'number' && n >= min && n <= max;
const oneOf = (...options: string[]) => (value: unknown) => typeof value === 'string' && options.includes(value);
const bool = (value: unknown) => typeof value === 'boolean';
const validators: Record<keyof Portable, (v: unknown) => boolean> = {
  steerMode: oneOf('joystick', 'buttons', 'tilt'), steeringAssist: oneOf('standard', 'sport', 'manual'),
  speedAssist: bool, autoThrottle: bool, steerSensitivity: range(.7, 1.4), defaultCamera: oneOf('CHASE', 'HOOD'),
  aiDifficulty: oneOf('rookie', 'pro', 'expert', 'apex'), buttonScale: range(.8, 1.25), buttonOpacity: range(.45, 1),
  showGhost: bool, language: oneOf('zh', 'en'),
};
export const portableKeys = Object.keys(validators) as (keyof Portable)[];
export const validFavorite = (key: string) => /^[a-zA-Z0-9][a-zA-Z0-9_:-]{0,127}$/.test(key) && !(key in Object.prototype);

function registers<T>(maps: Record<string, Register<T>>[], valid: (key: string, value: T) => boolean) {
  const out: Record<string, Register<T>> = {};
  for (const key of [...new Set(maps.flatMap(keys))].sort()) {
    for (const map of maps) {
      if (!Object.hasOwn(map, key)) continue;
      const { value, clock, writer } = map[key];
      check(valid(key, value));
      uint(clock);
      writerId(writer);
      const old = out[key];
      if (!old || (clock - old.clock || compare(writer, old.writer) ||
          compare(JSON.stringify(value), JSON.stringify(old.value))) > 0) out[key] = { value, clock, writer };
    }
  }
  return out;
}

export function emptyShop(veteranGrantV1 = false): Profile['shop'] {
  return { freeCars: veteranGrantV1 ? [...ALL_CAR_IDS] : [], paidCars: {}, veteranGrantV1 };
}

function joinHudLayouts(sources: Profile[]): HudLayoutsProfileV2 | undefined {
  let active: Register<HudLayoutId> | undefined;
  const slots: Partial<Record<HudCustomSlotId, Register<HudLayoutProfile>>> = {};
  for (const s of sources) {
    const hl = s.hudLayouts;
    if (hl === undefined) continue;
    check(hl && typeof hl === 'object' && !Array.isArray(hl));
    for (const k of keys(hl)) check(k === 'active' || k === 'slots');
    if (hl.active !== undefined) {
      const { value, clock, writer } = hl.active;
      check(isValidHudLayoutId(value));
      uint(clock);
      writerId(writer);
      if (
        !active ||
        (clock - active.clock || compare(writer, active.writer) || compare(value, active.value)) > 0
      ) {
        active = { value, clock, writer };
      }
    }
    if (hl.slots !== undefined) {
      check(hl.slots && typeof hl.slots === 'object' && !Array.isArray(hl.slots));
      for (const slotKey of keys(hl.slots)) {
        check(isCustomSlotId(slotKey));
        const reg = hl.slots[slotKey];
        if (!reg) continue;
        const { value, clock, writer } = reg;
        uint(clock);
        writerId(writer);
        check(value && typeof value === 'object' && !Array.isArray(value));
        const clean = normalizeLayoutProfile(slotKey, value);
        check(clean.updatedAtMs <= maxTime);
        const old = slots[slotKey];
        if (
          !old ||
          (clock - old.clock ||
            compare(writer, old.writer) ||
            compare(JSON.stringify(clean), JSON.stringify(old.value))) > 0
        ) {
          slots[slotKey] = { value: clean, clock, writer };
        }
      }
    }
  }
  const hasSlots = HUD_CUSTOM_SLOT_IDS.some((id) => slots[id] !== undefined);
  if (!active && !hasSlots) return undefined;
  return {
    ...(active ? { active } : {}),
    ...(hasSlots ? { slots } : {}),
  };
}

function joinAchievements(sources: Profile[]): AchievementsProfileV2 | undefined {
  const unlockedSet = new Set<string>();
  const unlockedAt: Record<string, number> = {};
  for (const s of sources) {
    const a = s.achievements;
    if (a === undefined) continue;
    check(a && typeof a === 'object' && !Array.isArray(a));
    for (const k of keys(a)) check(k === 'unlocked' || k === 'unlockedAt');
    const list = unique(a.unlocked);
    for (const id of list) {
      check(isValidAchievementId(id));
      unlockedSet.add(id);
    }
    if (a.unlockedAt !== undefined) {
      check(a.unlockedAt && typeof a.unlockedAt === 'object' && !Array.isArray(a.unlockedAt));
      for (const id of keys(a.unlockedAt)) {
        check(unlockedSet.has(id));
        const ts = uint(a.unlockedAt[id], maxTime);
        unlockedAt[id] = unlockedAt[id] === undefined ? ts : Math.min(unlockedAt[id], ts);
      }
    }
  }
  if (!unlockedSet.size) return undefined;
  const unlocked = [...unlockedSet].sort();
  const cleanAt: Record<string, number> = {};
  for (const id of unlocked) {
    if (unlockedAt[id] !== undefined) cleanAt[id] = unlockedAt[id];
  }
  return Object.keys(cleanAt).length ? { unlocked, unlockedAt: cleanAt } : { unlocked };
}

export function joinPortable(sources: Profile[]) {
  const prefs = registers<Portable[keyof Portable]>(sources.map(s => s.prefs),
    (k, v) => Object.hasOwn(validators, k) && validators[k as keyof Portable](v)) as Profile['prefs'];
  const favorites = registers(sources.map(s => s.favorites), (k, v) => validFavorite(k) && bool(v));
  const hudLayouts = joinHudLayouts(sources);
  const achievements = joinAchievements(sources);
  const shop = emptyShop(sources.some(s => s.shop.veteranGrantV1));
  const free = new Set(shop.freeCars);
  const masteryDelta: Profile['masteryDelta'] = {};
  for (const s of sources) {
    carKeys(s.masteryDelta);
    carKeys(s.shop.paidCars);
    check(bool(s.shop.veteranGrantV1) && Array.isArray(s.shop.freeCars) && s.shop.freeCars.every(isValidCarId));
    s.shop.freeCars.forEach(id => free.add(id));
  }
  shop.freeCars = ALL_CAR_IDS.filter(id => free.has(id));
  for (const id of ALL_CAR_IDS) {
    for (const { shop: { paidCars } } of sources) {
      if (!Object.hasOwn(paidCars, id)) continue;
      const pair = paidCars[id]!;
      tuple(pair, 2);
      const [version, cost] = pair;
      const expected = getCarPrice(id);
      check(version === 2 && expected > 0 && cost === expected);
      if (shop.veteranGrantV1 || free.has(id) || getCarShopEntry(id).freeStarter) continue;
      const old = shop.paidCars[id];
      if (!old || (version - old[0] || cost - old[1]) > 0) shop.paidCars[id] = [uint(version), uint(cost)];
    }
    const maps = sources.map(s => s.masteryDelta[id] ?? {});
    for (const writer of [...new Set(maps.flatMap(keys))].sort()) {
      writerId(writer);
      const counts: Mastery = [0, 0, 0, 0, 0];
      for (const map of maps) {
        if (!Object.hasOwn(map, writer)) continue;
        const m = map[writer];
        tuple(m, 5);
        check(m[2] <= m[1]);
        m.forEach((n, i) => counts[i] = Math.max(counts[i], uint(n)));
      }
      (masteryDelta[id] ??= {})[writer] = counts;
    }
  }
  return {
    prefs,
    favorites,
    masteryDelta,
    shop,
    ...(hudLayouts ? { hudLayouts } : {}),
    ...(achievements ? { achievements } : {}),
  };
}

export function totalMastery(p: Profile, id: CarId): Mastery | undefined {
  if (!p.mastery[id] && !p.masteryDelta[id]) return;
  const total: Mastery = [...(p.mastery[id] ?? [0, 0, 0, 0, 0])];
  for (const counts of Object.values(p.masteryDelta[id] ?? {})) {
    counts.forEach((n, i) => total[i] = uint(total[i] + n));
  }
  return total;
}

/** Only read unscoped device keys during the initial guest migration, never on account changes. */
export function importPortable(p: Profile, get: (key: string) => string | null) {
  function read(key: string) {
    try { return JSON.parse(get(key) ?? 'null'); } catch { return null; }
  }
  const ids = read('neon_apex_favorite_tracks');
  if (Array.isArray(ids)) for (const id of ids) {
    if (typeof id !== 'string') continue;
    const route = id.includes(':') ? id : `${id}:forward`;
    if (validFavorite(route)) p.favorites[route] = { value: true, clock: 0, writer: 'legacy' };
  }
  const controls = (read('neon_apex_settings_v3') ?? read('neon_apex_settings_v2'))?.controls;
  for (const key of portableKeys) {
    const value = key === 'language' ? get('neon_apex_lang') : controls?.[key];
    if (validators[key](value)) Object.assign(p.prefs, { [key]: { value, clock: 0, writer: 'legacy' } });
  }
  if (controls?.hudLayout) {
    const cfg = normalizeHudLayoutConfig(controls.hudLayout);
    const hasCustom = HUD_CUSTOM_SLOT_IDS.some((id) => cfg.customSlots[id] !== undefined);
    if (cfg.activeId !== 'classic' || hasCustom) {
      const slots: Partial<Record<HudCustomSlotId, Register<HudLayoutProfile>>> = {};
      for (const id of HUD_CUSTOM_SLOT_IDS) {
        if (cfg.customSlots[id]) slots[id] = { value: cfg.customSlots[id]!, clock: 0, writer: 'legacy' };
      }
      p.hudLayouts = {
        active: { value: cfg.activeId, clock: 0, writer: 'legacy' },
        ...(hasCustom ? { slots } : {}),
      };
    }
  }
}
