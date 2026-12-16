import { normalizeProfile } from './profile';
import type { NeonApexProfileV1 } from './schema';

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
export function encodeProfileBackupCode(profile: NeonApexProfileV1) {
  const bytes = new TextEncoder().encode(JSON.stringify(normalizeProfile(profile)));
  const code = 'NAP1:' + base64url(bytes) + '.' + crc16(bytes);
  if (code.length > MAX_CODE_LENGTH) throw Error('format');
  return code;
}
export type BackupError = 'format' | 'checksum' | 'version' | 'corrupt';
export function decodeProfileBackupCode(
  code: string
): { ok: true; profile: NeonApexProfileV1 } | { ok: false; reason: BackupError } {
  if (typeof code !== 'string' || code.length > MAX_CODE_LENGTH) return { ok: false, reason: 'format' };
  const match = /^NAP([0-9]+):([a-zA-Z0-9_-]+)\.([0-9a-fA-F]{4})$/.exec(code.trim());
  if (!match || match[2].length % 4 === 1) return { ok: false, reason: 'format' };
  if (match[1] !== '1') return { ok: false, reason: 'version' };
  try {
    const bytes = Uint8Array.from(atob(match[2].replaceAll('-', '+').replaceAll('_', '/')), (c) =>
      c.charCodeAt(0)
    );
    if (crc16(bytes) !== match[3].toLowerCase() || base64url(bytes) !== match[2])
      return { ok: false, reason: 'checksum' };
    const raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    if (raw?.schemaVersion != null && raw.schemaVersion !== 1) return { ok: false, reason: 'version' };
    return { ok: true, profile: normalizeProfile(raw) };
  } catch {
    return { ok: false, reason: 'corrupt' };
  }
}
