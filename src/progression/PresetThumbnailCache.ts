import { encodeLiveryShareCode } from './ShareCodeCodec';
import type { VehicleVisualLoadout } from './VehicleVisualLoadout';

const STORAGE = 'neon_apex_preset_thumbs_v1';
const cache = new Map<string, string>();
const valid = (url: unknown): url is string => typeof url === 'string' && /^data:image\/(webp|png);base64,[\w+/]+=*$/.test(url);
let loaded = false;

export function getPresetThumbKey(carId: string, visual: VehicleVisualLoadout) {
  return `${carId}:${encodeLiveryShareCode(carId, visual)}`;
}

// NA-L excludes the three aero fields. Keep variants separate without changing public codes.
export function lookVariant(carId: string, visual: VehicleVisualLoadout) {
  const base = getPresetThumbKey(carId, visual);
  const aero = `${visual.spoiler}:${visual.bodyKit}:${visual.stance}`;
  return aero === 'stock:stock:stock' ? base : `${base}:${aero}`;
}

function load() {
  if (loaded) return;
  loaded = true;
  try {
    const raw = localStorage.getItem(STORAGE);
    if (!raw || raw.length > 225000) return;
    const rows = JSON.parse(raw);
    if (Array.isArray(rows)) for (const row of rows.slice(-24)) {
      if (Array.isArray(row) && typeof row[0] === 'string' && valid(row[1])) cache.set(row[0], row[1]);
    }
  } catch { /* Private storage or invalid old cache. */ }
}

function persist() {
  let json = JSON.stringify([...cache]);
  while (cache.size > 24 || json.length * 2 > 450000) {
    cache.delete(cache.keys().next().value!);
    json = JSON.stringify([...cache]);
  }
  try { localStorage.setItem(STORAGE, json); } catch { /* Memory only. */ }
}

export function getCachedPresetThumb(key: string) {
  load();
  const url = cache.get(key);
  if (url) {
    cache.delete(key);
    cache.set(key, url);
  }
  return url;
}

export function setCachedPresetThumb(key: string, url: string) {
  if (url.length + key.length > 224980 || !valid(url)) return;
  load();
  cache.delete(key);
  cache.set(key, url);
  persist();
}

export function prunePresetThumbs(validKeys: Iterable<string>) {
  load();
  const keep = new Set(validKeys);
  for (const key of cache.keys()) if (!keep.has(key)) cache.delete(key);
  persist();
}
