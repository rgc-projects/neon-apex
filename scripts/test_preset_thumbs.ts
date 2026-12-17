import assert from 'node:assert/strict';
import { getPresetThumbKey, getCachedPresetThumb, setCachedPresetThumb, prunePresetThumbs, lookVariant } from '../src/progression/PresetThumbnailCache';
import { ownedPresetVisual } from '../src/progression/CurrencyManager';
import { createDefaultLoadout } from '../src/progression/VehicleVisualLoadout';
import { encodeLiveryShareCode } from '../src/progression/ShareCodeCodec';

const id = 'apex-v12';
const stock = createDefaultLoadout();
const key = getPresetThumbKey(id, stock);
assert.equal(key, `${id}:${encodeLiveryShareCode(id, stock)}`);
assert.equal(key, getPresetThumbKey(id, {...stock}));
assert.notEqual(key, getPresetThumbKey(id, {...stock, primaryRgb: 0x336699}));
assert.notEqual(key, lookVariant(id, {...stock, spoiler:'gt-carbon'}));
const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
let saved = '', full = false;
try {
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem() { throw Error('denied'); },
    setItem(k:string, v:string) {
      if (full) throw Error('quota');
      assert.equal(k, 'neon_apex_preset_thumbs_v1');
      saved = v;
    },
  }});
  const url = 'data:image/webp;base64,AAAA';
  for (let i=0; i<24; i++) setCachedPresetThumb(String(i),url);
  assert.equal(getCachedPresetThumb('0'),url);
  setCachedPresetThumb(key,url);
  assert.equal(getCachedPresetThumb('1'),undefined);
  assert.equal(JSON.parse(saved).length,24);
  assert.equal(getCachedPresetThumb('0'),url);
  prunePresetThumbs([key]);
  assert.deepEqual(JSON.parse(saved),[[key,url]]);
  for (let i=0; i<5; i++) setCachedPresetThumb(String(i),url+'a'.repeat(60000));
  assert.ok(saved.length*2 <= 450000);
  assert.equal(getCachedPresetThumb('0'),undefined);
  full = true;
  setCachedPresetThumb(key,url);
  assert.equal(getCachedPresetThumb(key),url);
  prunePresetThumbs([]);
} finally {
  if (original) Object.defineProperty(globalThis,'localStorage',original);
  else Reflect.deleteProperty(globalThis,'localStorage');
}
const requested = {...stock, packId:'locked', primaryRgb:0x556677, spoiler:'gt-carbon',bodyKit:'gt-wide'} as const;
const filtered = ownedPresetVisual(stock,requested,false,p=>p.slot==='bodyKit');
assert.deepEqual(filtered,{partial:true,visual:{...requested,spoiler:stock.spoiler,packId:stock.packId}});
assert.deepEqual(ownedPresetVisual(stock,requested,true,()=>true),{partial:false,visual:requested});
assert.deepEqual(ownedPresetVisual(requested,stock,true,()=>false),{partial:false,visual:stock});
console.log('Preset thumbnails and owned visual filtering passed');
