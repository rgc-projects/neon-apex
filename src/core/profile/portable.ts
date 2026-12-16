import { ALL_CAR_IDS, isValidCarId, type CarId } from '../../progression/VehicleVisualLoadout';
import { check, compare, keys, tuple, uint, writerId, type Mastery, type NeonApexProfileV2 as Profile,
  type Portable, type Register } from './schema';
import { carKeys } from './wallet';

const range = (min: number, max: number) => (n: unknown) => typeof n === 'number' && n >= min && n <= max;
const oneOf = (...options: string[]) => (value: unknown) => typeof value === 'string' && options.includes(value);
const bool = (value: unknown) => typeof value === 'boolean';
const validators: Record<keyof Portable, (v: unknown) => boolean> = {
  steerMode: oneOf('joystick', 'buttons', 'tilt'), steeringAssist: oneOf('standard', 'sport', 'manual'),
  speedAssist: bool, autoThrottle: bool, steerSensitivity: range(.7, 1.4), defaultCamera: oneOf('CHASE', 'HOOD'),
  aiDifficulty: oneOf('rookie', 'pro', 'apex'), buttonScale: range(.8, 1.25), buttonOpacity: range(.45, 1),
  language: oneOf('zh', 'en'),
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

export function joinPortable(sources: Profile[]) {
  const prefs = registers<Portable[keyof Portable]>(sources.map(s => s.prefs),
    (k, v) => Object.hasOwn(validators, k) && validators[k as keyof Portable](v)) as Profile['prefs'];
  const favorites = registers(sources.map(s => s.favorites), (k, v) => validFavorite(k) && bool(v));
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
  return { prefs, favorites, masteryDelta, shop };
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
}
