import { normalizeProfile } from './profile';
import { createWallet, reconcile, reconcileV1 } from './wallet';
import { check, type NeonApexProfileV1, type NeonApexProfileV2 as Profile } from './schema';
import { emptyShop } from './portable';

export const MAX_CODE_LENGTH = 4 * 1024 * 1024;
// CRC-16/CCITT-FALSE over the exact UTF-8 payload. Integrity, not authentication.
function crc16(bytes: Uint8Array) {
  let crc = 0xffff;
  for (const b of bytes) {
    crc ^= b << 8;
    for (let i = 0; i < 8; i++) crc = ((crc << 1) ^ (crc & 0x8000 ? 0x1021 : 0)) & 0xffff;
  }
  return crc.toString(16).padStart(4, '0');
}
function base64url(bytes: Uint8Array) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}
export function encodeLegacyBackupCode(profile: NeonApexProfileV1 | Profile) {
  const normalized = normalizeProfile(profile);
  const bytes = new TextEncoder().encode(JSON.stringify(profile.schemaVersion === 1 ? profile : normalized));
  const code = 'NAP1:' + base64url(bytes) + '.' + crc16(bytes);
  if (code.length > MAX_CODE_LENGTH) throw Error('format');
  return code;
}
// Only store independent wallet inputs. Recompute balances, debt and ledger sequence on read.
function compact(p: Profile) {
  const w = p.wallet;
  const delta = {
    v: 2, b: w.base.id === 'starter-v2' ? undefined : [w.base.credits, w.base.lifetimeEarned],
    w: 2 as const,
    x: w.walletEpoch === 1 ? undefined : w.walletEpoch, e: w.earned, f: w.first, p: w.paid,
    o: p.ownedByCar, u: p.unlocked.filter(id => id !== 'stock'), s: p.setups, a: p.builds,
    d: p.deleted, r: p.entries, t: p.trophies, h: p.routeTrophies, m: p.mastery,
    c: p.prefs, g: p.favorites, j: p.masteryDelta,
    k: p.shop.veteranGrantV1 || p.shop.freeCars.length || Object.keys(p.shop.paidCars).length ? p.shop : undefined,
    l: p.hudLayouts && (p.hudLayouts.active || p.hudLayouts.slots) ? p.hudLayouts : undefined,
    q: p.achievements?.unlocked.length ? p.achievements : undefined,
  };
  return delta;
}

function expand(delta: Partial<ReturnType<typeof compact>>): Profile {
  check(delta && typeof delta === 'object' && !Array.isArray(delta));
  check(delta.v === 1 || delta.v === 2, 'version');
  const allowed = 'vbxefpousadrthm' + (delta.v === 2 ? 'cgjklwq' : '');
  check(Object.entries(delta).every(([k, value]) => k.length === 1 && allowed.includes(k) && value != null));
  const scale: 1 | 2 = delta.w === 2 ? 2 : 1;
  const defaultBase: [number, number] = scale === 2 ? [80000, 80000] : [8000, 8000];
  const { b = defaultBase, x = 1, e = {}, f = [], p = {}, o = {}, u = [], s = {},
    a = {}, d = {}, r = {}, t = {}, h = {}, m = {} } = delta;
  check(Array.isArray(b) && b.length === 2 && Array.isArray(u));
  const shop = delta.k ?? emptyShop();
  const achievements = delta.q;
  const wallet = scale === 2
    ? reconcile({ ...createWallet(b[0], b[1], 2), walletEpoch: x, earned: e, first: f, paid: p }, o, shop, achievements)
    : reconcileV1({ ...createWallet(b[0], b[1], 1), walletEpoch: x, earned: e, first: f, paid: p }, o);
  return normalizeProfile({ schemaVersion: delta.v, prefs: delta.c ?? {}, favorites: delta.g ?? {},
    masteryDelta: delta.j ?? {}, shop,
    ...(delta.l ? { hudLayouts: delta.l } : {}),
    ...(achievements ? { achievements } : {}),
    wallet, ownedByCar: o, unlocked: ['stock', ...u], setups: s, builds: a,
    deleted: d, entries: r, trophies: t, routeTrophies: h, mastery: m });
}

async function deflate(bytes: Uint8Array<ArrayBuffer>, decode: boolean) {
  let codec: CompressionStream | DecompressionStream;
  try {
    codec = decode ? new DecompressionStream('deflate-raw') : new CompressionStream('deflate-raw');
  } catch {
    // Older WebViews: use Three's existing raw codec, not a different backup format.
    const { deflateSync, inflateSync } = await import('three/examples/jsm/libs/fflate.module.js');
    const result = decode ? inflateSync(bytes, { out: new Uint8Array(MAX_CODE_LENGTH + 1) }) : deflateSync(bytes);
    check(result.length <= MAX_CODE_LENGTH);
    return result;
  }
  const reader = new Blob([bytes]).stream().pipeThrough(codec).getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > MAX_CODE_LENGTH) {
      await reader.cancel();
      throw Error('size');
    }
    chunks.push(value);
  }
  const result = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.length;
  }
  return result;
}

export async function encodeProfileBackupCode(profile: Profile) {
  const fields = Object.entries(compact(normalizeProfile(profile))).filter(([, value]) =>
    typeof value !== 'object' || Object.keys(value).length > 0);
  const payload = new TextEncoder().encode(JSON.stringify(Object.fromEntries(fields)));
  check(payload.length <= MAX_CODE_LENGTH);
  const bytes = await deflate(payload, false);
  const code = `NAP2:${base64url(bytes)}.${crc16(bytes)}`;
  check(code.length <= MAX_CODE_LENGTH, 'format');
  return code;
}

export type BackupError = 'format' | 'checksum' | 'version' | 'corrupt';
export async function decodeProfileBackupCode(
  code: string
): Promise<{ ok: true; profile: Profile } | { ok: false; reason: BackupError }> {
  if (typeof code !== 'string' || code.length > MAX_CODE_LENGTH) return { ok: false, reason: 'format' };
  const match = /^NAP([0-9]+):([a-zA-Z0-9_-]+)\.([0-9a-fA-F]{4})$/.exec(code.trim());
  if (!match || match[2].length % 4 === 1) return { ok: false, reason: 'format' };
  if (match[1] !== '1' && match[1] !== '2') return { ok: false, reason: 'version' };
  try {
    const bytes = Uint8Array.from(atob(match[2].replaceAll('-', '+').replaceAll('_', '/')), (c) =>
      c.charCodeAt(0)
    );
    if (crc16(bytes) !== match[3].toLowerCase() || base64url(bytes) !== match[2])
      return { ok: false, reason: 'checksum' };
    const payload = match[1] === '2' ? await deflate(bytes, true) : bytes;
    const raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(payload));
    if (match[1] === '2') return { ok: true, profile: expand(raw) };
    return { ok: true, profile: normalizeProfile(raw) };
  } catch (error) {
    return { ok: false, reason: error instanceof Error && error.message === 'version' ? 'version' : 'corrupt' };
  }
}
