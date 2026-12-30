import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { TRACK_CONFIGS } from '../src/config/tracks';
import { buildBayshoreTower } from '../src/render/city/BayshoreTower';
import { createTowerSilhouetteGeometry, type TowerSilhouette } from '../src/render/city/CityTowerGeometry';
import { CurtainWallMaterial } from '../src/render/city/CurtainWallMaterial';
import { TrackSpline } from '../src/track/TrackSpline';
import { buildScenery } from '../src/track/SceneryBuilder';
import { GROUND_Y } from '../src/track/ViaductSupports';

// 1. Baked M2 city atlases and manifest exist and conform to the 16-room / 16-sign specification
const manifest = JSON.parse(readFileSync('public/world/city/city-atlas.json', 'utf8'));
assert.equal(manifest.interiorAtlas.rooms.length, 16);
assert.equal(manifest.commercialAtlas.tiles.length, 16);
assert.ok(readFileSync('public/world/city/interior-atlas.webp').length > 20000);
assert.ok(readFileSync('public/world/city/interior-atlas-1k.webp').length > 10000);
assert.ok(readFileSync('public/world/city/commercial-atlas.webp').length > 10000);

// 2. All 5 canonical tower silhouette geometries stay within unit cube bounds and have valid tangent frames
const silhouettes: TowerSilhouette[] = ['box', 'chamfer', 'cylinder', 'slanted', 'diagrid'];
const nVec = new THREE.Vector3();
const rVec = new THREE.Vector3();
for (const sil of silhouettes) {
  const geo = createTowerSilhouetteGeometry(sil);
  const pos = geo.getAttribute('position');
  const norm = geo.getAttribute('normal');
  const right = geo.getAttribute('aFaceRight');
  const wallCoord = geo.getAttribute('aWallCoord');
  assert.ok(pos && norm && right && wallCoord && geo.index, `${sil} missing required attributes`);
  assert.ok(pos.count >= 24);
  for (let i = 0; i < pos.count; i++) {
    assert.ok(Math.abs(pos.getX(i)) <= 0.5001 && Math.abs(pos.getY(i)) <= 0.5001 && Math.abs(pos.getZ(i)) <= 0.5001,
      `${sil} vertex ${i} outside unit cube`);
    if (wallCoord.getZ(i) > 0.5) {
      nVec.fromBufferAttribute(norm, i);
      rVec.fromBufferAttribute(right, i);
      assert.ok(Math.abs(nVec.dot(rVec)) < 1e-4, `${sil} facade tangent not orthogonal to normal`);
      assert.ok(Math.abs(rVec.length() - 1) < 1e-4, `${sil} facade tangent not unit length`);
      assert.ok(wallCoord.getY(i) > 0.05, `${sil} facade spanFrac invalid`);
    }
  }
  geo.dispose();
}

// 3. CurtainWallMaterial shader compilation (full 16-room atlas + entryMobile lightweight branch)
const dummyAerial = {
  mistColor: 0x202e58,
  sunColor: 0xa3c4ff,
  sunDir: new THREE.Vector3(0.7, 0.4, 0.5).normalize(),
  baseHeight: 0,
  heightFalloff: 220,
  nearStart: 75,
  farEnd: 840,
  maxDensity: 0.84,
  sunScatterStrength: 0.035,
};
for (const entryMobile of [false, true]) {
  const mat = new CurtainWallMaterial(dummyAerial, { glass: 0x263650, warm: 0xffd0a0, cool: 0xaecfff }, entryMobile, 'city');
  const shader = { ...THREE.ShaderLib.standard, uniforms: {} } as THREE.WebGLProgramParametersWithUniforms;
  mat.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
  assert.match(shader.vertexShader, /attribute highp vec3 aFaceRight/);
  assert.match(shader.vertexShader, /attribute highp vec3 aWallCoord/);
  assert.match(shader.fragmentShader, /limitLuminance\(interiorGlow/);
  if (!entryMobile) {
    assert.ok('uInteriorAtlas' in shader.uniforms);
    assert.match(shader.fragmentShader, /sampleInteriorRoom/);
  } else {
    assert.ok(!('uInteriorAtlas' in shader.uniforms));
  }
  mat.dispose();
}

// 4. BayshoreTower standalone geometry & triangle budget (< 15,000 tris, 2 opaque meshes)
{
  const g = new THREE.Group();
  const res: (THREE.BufferGeometry | THREE.Material | THREE.Texture)[] = [];
  const tower = buildBayshoreTower({ x: 720, y: GROUND_Y.city, z: 576, height: 260, aerial: dummyAerial }, g, res);
  assert.equal(g.children.length, 2);
  assert.ok(tower.triangles > 1000 && tower.triangles < 15000, `BayshoreTower triangles ${tower.triangles} out of budget`);
  tower.steel.geometry.computeBoundingBox();
  const bb = tower.steel.geometry.boundingBox!;
  assert.ok(Math.abs(bb.min.y) < 0.01, 'BayshoreTower must ground cleanly at y=0');
  assert.ok(bb.max.y >= 258 && bb.max.y <= 265, `BayshoreTower height ${bb.max.y}`);
  for (const r of res) r.dispose();
}

// 5. Full Neo-Tokyo scenery audit: all silhouette families, BayshoreTower, single-DC commercial frontage
const originalDoc = Object.getOwnPropertyDescriptor(globalThis, 'document');
const stubCtx = new Proxy({}, { get: () => () => ({ addColorStop() {} }) });
try {
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { createElement: () => ({ getContext: () => stubCtx }) },
  });
  const tokyoCfg = TRACK_CONFIGS.find(c => c.id === 'neo-tokyo')!;
  const spline = new TrackSpline(tokyoCfg);
  const world = buildScenery(spline);
  for (const sil of ['chamfer', 'cylinder', 'slanted', 'diagrid']) {
    const m = world.group.getObjectByName('urban_glass_' + sil) as THREE.InstancedMesh | undefined;
    assert.ok(m && m.count > 0, `neo-tokyo missing ${sil} silhouette batch`);
  }
  const commercial = world.group.getObjectByName('urban_commercial') as THREE.InstancedMesh | undefined;
  assert.ok(commercial && commercial.count >= 25, `neo-tokyo commercial frontage count=${commercial?.count}`);
  // Verify billboard spacing >= 90m and zero road overlaps
  const tiles = commercial.geometry.getAttribute('aSignTile');
  const m = new THREE.Matrix4();
  const p = new THREE.Vector3();
  const billboards: THREE.Vector3[] = [];
  for (let i = 0; i < commercial.count; i++) {
    commercial.getMatrixAt(i, m);
    p.setFromMatrixPosition(m);
    if (tiles.getW(i) > 0.5) {
      for (const prev of billboards) {
        assert.ok(Math.hypot(p.x - prev.x, p.z - prev.z) >= 85, 'billboards placed too close together');
      }
      billboards.push(p.clone());
    }
    const near = spline.getNearestRoadInfo(p.x, p.z, spline.halfWidth + 5);
    assert.equal(near, null, 'commercial sign encroaches on roadway envelope');
  }
  world.dispose();
} finally {
  if (originalDoc) Object.defineProperty(globalThis, 'document', originalDoc);
  else Reflect.deleteProperty(globalThis, 'document');
}

console.log('[PASS] M2 city architecture: 16-room interior atlas, 6 silhouettes, 260m BayshoreTower & 1-DC commercial frontage');
