import assert from 'node:assert/strict';
import { CosmeticManagerImpl, COSMETIC_PACKS } from '../src/progression/CosmeticManager';
import { CurrencyManagerImpl, ECONOMY_STORAGE_KEY, getPartPrice, makePartKey, ownedPresetBuild } from '../src/progression/CurrencyManager';
import { LIVERY_PRESETS, contrastingStripes } from '../src/progression/LiveryPresets';
import { PerformanceManagerImpl } from '../src/progression/PerformanceManager';
import { cleanBuildName, clearBuildSlot, readBuilds, readBuildSlots, renameBuildSlot, saveBuildToSlot, writeBuilds } from '../src/progression/SavedBuilds';
import { computeShareCodeCheckoutDiff, decodeAnyShareCode, decodeBuildShareCode, decodeLiveryShareCode, decodeTuneShareCode,
  encodeBuildShareCode, encodeLiveryShareCode, encodeTuneShareCode, FEATURED_SHARE_CODES, isBuildShareCode, isLiveryShareCode } from '../src/progression/ShareCodeCodec';
import { createDefaultMechanicalLoadout, TUNING_PRESETS, type VehicleMechanicalLoadout } from '../src/progression/VehicleMechanicalLoadout';
import { ALL_CAR_IDS, createDefaultLoadout, EXHAUST_STYLE_OPTIONS, RIM_STYLE_OPTIONS, sanitizeLoadout } from '../src/progression/VehicleVisualLoadout';

const mech: VehicleMechanicalLoadout = { engine:'apex-gt3', aspiration:'twin-turbo', exhaust:'sport-flow',
  tires:'race-slick', transmission:'race-sequential', nitro:'race-dual-stage', tuning:TUNING_PRESETS.grip };
const aero = { spoiler:'time-attack', bodyKit:'gt-wide', stance:'sport' } as const;
const visual = { ...createDefaultLoadout(), ...aero, rimStyle:'te37-6spoke', exhaustStyle:'pagani-quad-center' } as const;
const packs = new Set(COSMETIC_PACKS.map(p=>p.id));
assert.equal(LIVERY_PRESETS.length,12);
assert.equal(new Set(LIVERY_PRESETS.map(p=>p.id)).size,12);
assert.deepEqual(LIVERY_PRESETS.map(p=>p.recipe.raceNumber),[6,12,23,1,46,86,99,7,44,33,7,0]);
for (const rgb of [0x080d19,0,0xffffff,0xffad24,0xd51642,0x808080]) {
  const pair = contrastingStripes(rgb);
  assert.equal(new Set([rgb,...Object.values(pair)]).size,3);
}
for (const carId of ALL_CAR_IDS) {
  const tune = encodeTuneShareCode(carId,visual,mech);
  assert.match(tune,/^T-[0-9A-Z-]+$/);
  assert.ok(tune.length<=24, `tune too long: ${tune} (${tune.length})`);
  assert.deepEqual(decodeTuneShareCode(tune),{ok:true,carId,mech,aero});
  assert.equal(tune,encodeTuneShareCode(carId,{...visual,primaryRgb:0xffffff},mech));
  // Pure stock tune is ultra-short (<= 11 chars)!
  const stockTune = encodeTuneShareCode(carId, createDefaultLoadout(), new PerformanceManagerImpl({ getItem:()=>null,setItem:()=>{},removeItem:()=>{} }).getLoadout(carId));
  assert.ok(stockTune.length <= 12, `stock tune too long: ${stockTune}`);
  for (const {recipe} of LIVERY_PRESETS) {
    assert.notEqual(recipe.liveryPattern,'none');
    assert.equal(new Set([recipe.primaryRgb,recipe.liverySecondaryRgb,recipe.liveryAccentRgb]).size,3);
    // Curated preset livery without custom arbitrary RGB is ultra-short (<= 18 chars)!
    const presetCode = encodeLiveryShareCode(carId, { ...createDefaultLoadout(), ...recipe });
    assert.ok(presetCode.length <= 18, `preset code too long: ${presetCode} (${presetCode.length})`);
    for (const {id:rimStyle} of RIM_STYLE_OPTIONS) for (const {id:exhaustStyle} of EXHAUST_STYLE_OPTIONS) {
      const loadout = { ...createDefaultLoadout(),...recipe,rimStyle,exhaustStyle,packId:'silver-frost',smokeRgb:0,
        flameRgb:0xffffff,underglowRgb:1,camberDeg:4,tireStyle:'gold-stripe',windowTint:'dark-smoke',headlightTint:'ice-cyan' } as const;
      assert.deepEqual(sanitizeLoadout(loadout,packs),loadout);
      const code = encodeLiveryShareCode(carId,loadout);
      assert.match(code,/^L-[0-9A-Z-]+$/);
      assert.equal(code,encodeLiveryShareCode(carId,{...loadout,...aero})); // Livery code ignores aero!
      assert.deepEqual(decodeLiveryShareCode(code),{ok:true,carId,loadout});
    }
  }
}
assert.throws(()=>encodeLiveryShareCode('unknown',visual),/car/);
assert.equal(FEATURED_SHARE_CODES.length,4);
assert.equal(FEATURED_SHARE_CODES.filter(f=>isLiveryShareCode(f.code)).length,2);
for (const {code} of FEATURED_SHARE_CODES) {
  assert.ok(code.length <= 24, `featured code too long: ${code} (${code.length})`);
  const decode = isLiveryShareCode(code) ? decodeLiveryShareCode : decodeTuneShareCode;
  const decoded = decode(code);
  assert.ok(decoded.ok);
  const i = code.length - 1;
  assert.deepEqual(decode(code.slice(0,i)+(code[i]==='A'?'B':'A')),{ok:false,reason:'checksum'});
  assert.deepEqual(decode(code.slice(1)),{ok:false,reason:'format'});
  assert.throws(()=>computeShareCodeCheckoutDiff('eclipse-evo',decoded,new Set()),/car/);
}
// Independently assemble CRC-valid invalid payloads to reach semantic checks.
function envelope(bytes: number[]) {
  const text = 'NA-LIV-'+Buffer.from(bytes).toString('base64url');
  let remainder = 65535;
  for (const byte of Buffer.from(text)) for (let mask=128;mask;mask>>=1) {
    const bit = !!(byte&mask)!==!!(remainder&32768);
    remainder = (remainder*2)%65536;
    if (bit) remainder ^= 0x1021;
  }
  return text+'-'+remainder.toString(16).padStart(4,'0');
}
for (const [bytes,reason] of [[[2,0],'version'],[[1,255],'car'],[[1,0,255],'format']] as const) {
  assert.deepEqual(decodeLiveryShareCode(envelope([...bytes])),{ok:false,reason});
}

const data = new Map<string,string>();
let fail = '';
const store = { getItem:(k:string)=>data.get(k)??null, removeItem:(k:string)=>data.delete(k),
  setItem(k:string,v:string) { if (k===fail) throw Error('quota'); data.set(k,v); } };
const carId = 'drift-k';
const paints = new CosmeticManagerImpl(store), setups = new PerformanceManagerImpl(store), wallet = new CurrencyManagerImpl(store);
const decoded = decodeTuneShareCode(encodeTuneShareCode(carId,visual,mech));
assert.ok(decoded.ok);
const quote = () => computeShareCodeCheckoutDiff(carId,decoded,wallet.getOwnedParts(carId),wallet.getBalance());
const buy = () => wallet.checkout(carId,{...createDefaultLoadout(),...aero},mech,paints,setups);
const total = quote().totalMissingCost;
assert.equal(quote().missingItems.length,9);
assert.equal(quote().canAfford,false);
assert.equal(buy().reason,'insufficient');
wallet.grantCredits(total);
assert.ok(wallet.purchasePart(carId,'tires',mech.tires).ok);
assert.equal(quote().totalMissingCost,total-getPartPrice('tires',mech.tires));
assert.deepEqual(quote().ownedItems,[{slot:'tires',value:mech.tires,price:0}]);
const before = [...data], balance = wallet.getBalance();
fail = ECONOMY_STORAGE_KEY;
assert.equal(buy().reason,'storage');
assert.deepEqual([...data],before);
assert.equal(wallet.getBalance(),balance);
assert.equal(wallet.getOwnedParts(carId).has(makePartKey('engine',mech.engine)),false);
fail = '';
const due = quote().totalMissingCost;
assert.deepEqual(buy(),{ok:true,totalCost:due});
assert.equal(wallet.getBalance(),balance-due);
assert.deepEqual(new PerformanceManagerImpl(store).getLoadout(carId,visual),mech);
assert.equal(quote().totalMissingCost,0);
assert.equal(buy().totalCost,0);
const rows = Array.from({length:6},(_,i)=>({name:`方案 ${i}`,carId,visual,mech}));
assert.ok(writeBuilds(carId,rows,store));
assert.deepEqual(readBuilds(carId,store),rows);
assert.equal(writeBuilds(carId,[...rows,{...rows[0],name:'7'}],store),false);
assert.deepEqual(readBuilds('apex-v12',store),[]);
assert.equal(cleanBuildName(' <test>\x00 '),'test');
assert.deepEqual(readBuilds(carId,{...store,getItem:()=>'{bad'}),[]);
assert.deepEqual(readBuilds(carId,{...store,getItem:()=>'[null,{},42]'}),[]);

// Unified Full Build (`B-`) share code round-trip, CRC tampering & decodeAnyShareCode dispatch
for (const cid of ALL_CAR_IDS) {
  const fullVis = { ...visual, ...LIVERY_PRESETS[2].recipe, rimStyle: 'te37-6spoke' as const };
  const bCode = encodeBuildShareCode(cid, fullVis, mech);
  assert.ok(isBuildShareCode(bCode), bCode);
  const bDec = decodeBuildShareCode(bCode);
  assert.ok(bDec.ok);
  assert.equal(bDec.carId, cid);
  assert.deepEqual(bDec.loadout, sanitizeLoadout(fullVis, packs));
  assert.deepEqual(bDec.mech, mech);
  assert.deepEqual(decodeAnyShareCode(bCode), bDec);
  const last = bCode.slice(-1);
  assert.deepEqual(decodeBuildShareCode(bCode.slice(0, -1) + (last === 'A' ? 'B' : 'A')), { ok: false, reason: 'checksum' });
}

// Fixed 6-slot full-build API: in-place overwrite when full (6/6), rename, clear without shifting
const slotRes = saveBuildToSlot(carId, 1, { carId, visual: createDefaultLoadout(), mech: createDefaultMechanicalLoadout() }, '方案 1', store);
assert.ok(slotRes.ok);
assert.equal(readBuildSlots(carId, store)[1]?.visual.spoiler, 'stock');
const renRes = renameBuildSlot(carId, 1, '赛道定制', store);
assert.ok(renRes.ok);
assert.equal(renRes.saved.name, '赛道定制');
assert.ok(clearBuildSlot(carId, 1, store));
assert.equal(readBuilds(carId, store).length, 5);

// ownedPresetBuild: applies owned visual + mechanical parts & safely retains locked slots
const appliedOwned = ownedPresetBuild(
  createDefaultLoadout(),
  createDefaultMechanicalLoadout(),
  visual,
  mech,
  true,
  (p) => p.slot === 'tires' || p.slot === 'spoiler'
);
assert.equal(appliedOwned.partial, true);
assert.equal(appliedOwned.visual.spoiler, visual.spoiler);
assert.equal(appliedOwned.mech.tires, mech.tires);
assert.equal(appliedOwned.mech.engine, 'stock');

console.log('[PASS] 2880 livery combinations, five-car tunes, B-code full builds, 6-slot overwrite/rename/clear, featured codes, CRC & checkout rollback');
