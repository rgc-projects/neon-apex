import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolveObjectURL } from 'node:buffer';
import { Worker } from 'node:worker_threads';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { CAR_SPECS } from '../src/config/cars';
import { getModelMountProfile } from '../src/vehicle/ModelMountProfiles';
import { CarModel } from '../src/vehicle/CarModel';
import { sharedPartPool } from '../src/vehicle/SharedPartPool';
import { supercarAssets } from '../src/vehicle/SupercarLoader';
import { auditMounts } from '../src/dev/MountAudit';
import { faces, hits } from '../src/dev/MeshIntersections';
import { BODY_KIT_OPTIONS, EXHAUST_STYLE_OPTIONS, RIM_STYLE_OPTIONS, SPOILER_OPTIONS,
  PAINT_FINISH_OPTIONS, LIVERY_PATTERN_OPTIONS, createDefaultLoadout } from '../src/progression/VehicleVisualLoadout';
import { COSMETIC_PACKS } from '../src/progression/CosmeticManager';

function meshes(node: THREE.Object3D, material?: THREE.Material) {
  const list: THREE.Mesh[] = [];
  node.traverseVisible(o => {
    if (o instanceof THREE.Mesh && (!material || o.material === material)) list.push(o);
  });
  return list;
}
function bounds(list: THREE.Mesh[]) {
  const box = new THREE.Box3();
  for (const mesh of list) box.expandByObject(mesh, true);
  return box;
}
const mm = (m: number) => Number((1000 * m).toFixed(2));
function checkTailLights(car: CarModel, body: THREE.Object3D) {
  const { brakeLight } = car.inspection.materials;
  const { tailHaloL: left, tailHaloR: right, tailHaloMat: halo, rearBounceMat: bounce } = car;
  assert.equal(halo.depthTest, true);
  assert.equal(halo.depthWrite, false);
  assert.equal(right.material.depthTest, true);
  assert.equal(right.material.depthWrite, false);
  assert.equal(right.material.map, halo.map);
  assert.equal(right.material.customProgramCacheKey(), halo.customProgramCacheKey());
  assert.equal(left.parent, car.chassis);
  assert.equal(right.parent, car.chassis);
  assert.ok(right.position.x > .35 && left.position.clone().setX(-left.position.x).distanceTo(right.position) < 1e-6);
  const { x, y, z } = car.inspection.profile.taillights;
  assert.ok(right.position.distanceTo(new THREE.Vector3(x, y, z)) <= .0001, 'fallback drift');

  const triangles = faces(meshes(body, brakeLight)).map(({ vertices: [a,b,c] }) => new THREE.Triangle(a,b,c));
  const closest = new THREE.Vector3(), rear = new THREE.Vector3(0, 0, 1);
  const gaps = [left, right].map(sprite => {
    const anchor = sprite.getWorldPosition(new THREE.Vector3());
    let gap = Infinity;
    for (const triangle of triangles) {
      triangle.closestPointToPoint(anchor, closest);
      gap = Math.min(gap, anchor.distanceTo(closest));
    }
    assert.ok(gap >= .015 && gap <= .040, `${car.spec.id}: LED gap ${mm(gap)} mm`);
    const ray = new THREE.Raycaster(anchor, rear);
    assert.ok(!ray.intersectObjects(meshes(body), false).some(h => h.object.material.depthWrite),
      `${car.spec.id}: halo inside body`);
    return mm(gap);
  });

  // Rotate the entire chassis to exercise the world-space camera test. Render
  // both sprites in alternating order without a physics tick between views.
  const camera = new THREE.PerspectiveCamera();
  car.root.rotation.y = 1.3;
  car.root.updateMatrixWorld(true);
  const view = (dx: number, dz: number, sprite = right) => {
    camera.position.copy(right.position).setX(dx).addScaledVector(rear, dz).applyMatrix4(car.chassis.matrixWorld);
    camera.updateMatrixWorld();
    sprite.onBeforeRender(null, null, camera);
    return sprite.material.opacity;
  };
  const daylight = ['manx', 'canyon', 'sakura', 'nujiang', 'dune'];
  for (const theme of [...daylight, 'city','bridge','tunnel','mountain','island','fjord','akina','coaster',null]) {
    car.setTrackPaintProfile(theme);
    const day = daylight.includes(theme);
    for (const isBraking of [false, true]) {
      car.updateVisuals({ dt: 0, speed: 50, steerVisual: 0, bodyRoll: 0, bodyPitch: 0, suspensionY: 0,
        visualSlipAngle: 0, isBraking, isDrifting: false, boostIntensity: 0, isSuperNitro: false });
      const strength = isBraking ? .72 : day ? .10 : .28;
      assert.equal(view(0, 5), strength);
      assert.equal(view(5, 5, right), strength);
      assert.ok(view(5, 5, left) < .3 * strength);
      assert.equal(view(-5, 5, left), strength);
      assert.ok(view(-5, 5, right) < .3 * strength);
      const oblique = view(5, 2);
      assert.ok(oblique > 0 && oblique < strength);
      assert.equal(view(-5, 0, left), 0);
      assert.equal(view(0, -5), 0);
      assert.equal(view(0, 5, left), strength);
      assert.equal(bounce.opacity, isBraking ? .28 : day ? .025 : .09);
      assert.deepEqual(left.scale.toArray(), isBraking ? [1.38,.92,1] : day ? [.62,.38,1] : [.84,.56,1]);
      assert.ok(left.scale.equals(right.scale));
      assert.equal(brakeLight.emissiveIntensity, isBraking ? 3.2 : 1);
    }
  }
  car.root.rotation.y = 0;
  car.root.updateMatrixWorld(true);
  return { leftMm: gaps[0], rightMm: gaps[1] };
}

let combinations = 0;
const failures: string[] = [];

// Bridge Three's actual generated Draco worker to Node. Only texture pixels are stubbed.
class DecoderWorker {
  onmessage?: (event: { data: unknown }) => void;
  thread: Promise<Worker>;
  constructor(url: string) {
    this.thread = resolveObjectURL(url)!.text().then(source => {
      const worker = new Worker(`
        const { parentPort } = require('node:worker_threads');
        globalThis.self = globalThis;
        globalThis.postMessage = (data, transfer) => parentPort.postMessage(data, transfer);
        parentPort.on('message', data => onmessage({ data }));
        ${source}`, { eval: true });
      worker.on('message', data => this.onmessage?.({ data }));
      return worker;
    });
  }
  async postMessage(data: unknown) { (await this.thread).postMessage(data); }
  async terminate() { await (await this.thread).terminate(); }
}

const stubs = {
  Worker: DecoderWorker, self: globalThis,
  createImageBitmap: async () => ({ width: 1, height: 1, close() {} }),
};
const texture = new THREE.Texture();
const draco = new DRACOLoader().setWorkerLimit(2);
draco._loadLibrary = async (file: string, type: string) => {
  const data = await readFile(`public/draco/${file}`);
  return type === 'arraybuffer' ? Uint8Array.from(data).buffer : data.toString();
};
const loader = new GLTFLoader().setDRACOLoader(draco);
const results = [];
const original = supercarAssets.getCachedSync;
const globals = Object.getOwnPropertyDescriptors(globalThis);
try {
  Object.assign(globalThis, stubs);
  for (const name of ['getContactShadowTexture', 'getGlowTexture', 'getHeadlightBeamTexture', 'getUnderglowTexture']) {
    sharedPartPool[name] = () => texture;
  }
  for (const spec of CAR_SPECS) {
    const bytes = await readFile(`public/models/${spec.modelFile}`);
    const gltf = await loader.parseAsync(Uint8Array.from(bytes).buffer, '');
    assert.ok(gltf.parser.json.extensionsUsed.includes('KHR_draco_mesh_compression'));
    supercarAssets.getCachedSync = () => gltf.scene;
    // Deliberately invalidate the fallback during mount to catch a static-only implementation.
    const profile = getModelMountProfile(spec.modelFile);
    const fallback = profile.taillights;
    let car: CarModel;
    try {
      profile.taillights = { x: 0, y: 0, z: 0 };
      car = new CarModel(spec, undefined, undefined, true);
    } finally {
      profile.taillights = fallback;
    }
    const { wheels, wheelMounts, materials, solids, spoiler } = car.inspection;
    const [body, fixed, kit] = solids;
    const check = (ok: boolean, label: string) => { if (!ok) failures.push(`${spec.id}: ${label}`); };
    const pose = (steerVisual: number, bodyPitch = 0, bodyRoll = 0, suspensionY = 0, overdriveStage: 0|1|2 = 0) => {
      car.updateVisuals({ dt: 0.12, speed: 50, steerVisual, visualSlipAngle: 0, bodyRoll, bodyPitch,
        suspensionY, isBraking: bodyPitch < 0, isDrifting: false, boostIntensity: 0, isSuperNitro: false, overdriveStage });
      car.root.updateMatrixWorld(true);
    };
    pose(0);
    const { exhaust, flames, nozzles } = car.inspection;
    const gaps = checkTailLights(car, body);
    pose(0);
    const paintBox = bounds(meshes(body, materials.paint));
    // Sample the actual shader's roundel projection on both door skins. A separate
    // factory decal or trim material in front of the paint would obscure the digits.
    const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader,
      fragmentShader: THREE.ShaderLib.standard.fragmentShader };
    materials.paint.onBeforeCompile(shader);
    const {x: centerZ, y: centerY, z: radius} = shader.uniforms.apexDoor.value;
    for (const side of [-1,1]) for (const dz of [-.47,0,.47]) for (const dy of [-.55,0,.55]) {
      const ray = new THREE.Raycaster(new THREE.Vector3(side*2,centerY+radius*dy,centerZ+radius*dz),new THREE.Vector3(-side,0,0));
      const front = ray.intersectObjects(meshes(body),false)[0];
      assert.ok(front && front.object.material === materials.paint, `${spec.id} obscured door digits: ${side}, ${dz}, ${dy}`);
    }
    assert.ok(paintBox.min.z < -2.2 && paintBox.max.z > 2.2 && paintBox.min.x < -.9 && paintBox.max.x > .9);
    assert.ok(wheelMounts.every(m => m.isFront === (m.center[2] < 0)));
    for (const { fit } of car.wheelRigs) {
      assert.ok(Number.isFinite(fit.bead) && fit.bead > fit.brakeRadius && fit.sidewallX > fit.brakeX + 0.008,
        `${spec.id} invalid wheel envelope: ${JSON.stringify(fit)}`);
    }
    assert.ok(auditMounts(car, gltf.scene).pass, spec.id);
    const originalFaces = wheels.children.map(p => meshes(p.getObjectByName('stock_wheel_face')!));
    const stockDC = meshes(car.root).length;
    const version = materials.paint.version;
    for (const {id: finish} of PAINT_FINISH_OPTIONS) for (const {id: liveryPattern} of LIVERY_PATTERN_OPTIONS) {
      car.applyVisualLoadout({ ...createDefaultLoadout(), finish, liveryPattern, primaryRgb: 0x0156ff },COSMETIC_PACKS[0]);
      assert.equal(materials.paint.version, version, `${finish}: recompiled paint`);
      assert.equal(materials.paint.color.getHex(), 0x0156ff);
      assert.equal(meshes(car.root).length, stockDC);
    }
    // Body and tips share chassis space. Check each invariant pair once, including
    // the raw GLB valance, not just the procedural aero. Tires move independently.
    const ports: { pos: THREE.Vector3; dir: THREE.Vector3 }[] = [];
    for (const {id} of EXHAUST_STYLE_OPTIONS) {
      car.setExhaustStyle(id);
      pose(0);
      const expected = { stock: car.inspection.profile.exhaust.offsets.length, 'quad-titanium':4,
        'center-cannon':1, 'dual-side-exit':2, 'twin-center-dtm':2, 'pagani-quad-center':4 }[id];
      assert.equal(car.getExhaustNozzlesWorld(ports), expected);
      if (id === 'pagani-quad-center') {
        const jets = nozzles().map(p => p.pos);
        const axes = [0,1,2].map(k => [...new Set(jets.map(p => p[k]))].sort((a,b)=>a-b));
        assert.deepEqual(axes.map(a => a.length),[2,2,1]);
        assert.equal(new Set(jets.map(p => p.join(','))).size,4);
        assert.equal(axes[0][0],-axes[0][1]);
        for (const [a,b] of axes.slice(0,2)) assert.ok(b-a>=.125 && b-a<=.15);
      }
      assert.equal(meshes(exhaust).length, id === 'stock' ? 0 : 1);
      assert.equal(flames.children.length, 2);
      const l = new THREE.Vector3(), r = new THREE.Vector3();
      car.getExhaustWorldPositions(l,r);
      assert.ok(l.equals(ports[0].pos) && r.equals(ports[expected-1].pos));
      for (const batch of flames.children as THREE.InstancedMesh[]) {
        assert.equal(batch.count,expected);
        for (let i=0;i<expected;i++) {
          const m = new THREE.Matrix4();
          batch.getMatrixAt(i,m);
          m.premultiply(batch.matrixWorld);
          assert.ok(new THREE.Vector3().setFromMatrixPosition(m).distanceTo(ports[i].pos)<1e-5);
          assert.ok(new THREE.Vector3(0,0,1).transformDirection(m).distanceTo(ports[i].dir)<1e-5);
          const port = nozzles()[i];
          if (id === 'dual-side-exit') {
            assert.ok(port.pos[0]*port.yawRad>0 && Math.abs(port.yawRad)>=38*Math.PI/180 && Math.abs(port.yawRad)<=Math.PI/4);
            assert.ok(wheelMounts.filter(w=>!w.isFront).every(w => port.pos[2] < w.center[2]-w.radius));
          } else assert.equal(port.yawRad,0);
        }
      }
      if (id === 'stock') continue;
      const region = bounds(meshes(exhaust));
      const n = hits(faces(meshes(exhaust)), faces(meshes(body),region));
      check(!n, `${id} intersects GLB: ${n}`);
      for (const camber of [0,2,4] as const) {
        car.setStance(camber===0?'stock':camber===2?'sport':'slammed',camber);
        for (const steer of [-1,1]) for (const [pitch,roll,compression] of [[0,0,0],[-.055,.055,-.04],[.04,-.05,-.035],[.04,.19,.14]]) {
          pose(steer,pitch,steer*roll,compression);
          check(!hits(faces(meshes(exhaust)), faces(meshes(wheels,materials.tire))), `${id} intersects tire`);
          check(bounds(meshes(exhaust)).min.y>=.005, `${id} ground clearance`);
        }
      }
    }
    car.setExhaustStyle('stock');
    car.setStance('stock',0);
    pose(0);
    const finite = () => {
      for (const mesh of meshes(car.root)) {
        const p = mesh.geometry.getAttribute('position');
        check(p.array.every(Number.isFinite), `non-finite ${mesh.name} ${mesh.parent?.name} vertices=${p.count}`);
      }
    };
    finite();
    const head = bounds(meshes(body, car.headlightMat));
    check(!head.isEmpty() && head.max.z < 0, `headlight bleeds to rear ${head.max.z}`);
    if (spec.id === 'phantom-x') assert.ok(bounds(meshes(body, materials.brakeLight)).min.z > 0);
    if (spec.id === 'valkyrie-gt') assert.ok(bounds(meshes(body, materials.glass)).max.z < 1.5);
    if (spec.id === 'apex-v12' || spec.id === 'eclipse-evo') assert.ok(meshes(body, materials.turnSignal).length);

    car.setPaintFinish('iridescent');
    car.setWindowTint('cyber-blue');
    car.setHeadlightTint('le-mans-yellow');
    car.setTireStyle('neon-red');
    car.setUnderglow(0x00ffff);
    let tireError = 0;
    for (const camber of [0, 2, 4] as const) {
      car.setStance(camber === 0 ? 'stock' : camber === 2 ? 'sport' : 'slammed', camber);
      const left = new THREE.Vector3(), right = new THREE.Vector3();
      car.getRearWheelWorldPositions(left, right);
      for (const steer of [-1, 1]) {
        pose(steer);
        wheels.children.forEach((pivot, i) => {
          const mount = wheelMounts[i];
          assert.equal(pivot.rotation.y, mount.isFront ? -steer * 0.44 : 0);
          if (!mount.isFront) assert.equal((mount.side < 0 ? left : right).x, pivot.position.x);
          const cam = pivot.children[0];
          assert.ok(Math.abs(cam.rotation.z - mount.side * THREE.MathUtils.degToRad(camber)) < 1e-6);
          const [spin, brakes] = cam.children;
          assert.equal(meshes(spin, materials.caliper).length, 0);
          assert.equal(meshes(brakes, materials.caliper).length, 1);
          const gap = bounds(meshes(spin, materials.tire)).min.y;
          tireError = Math.max(tireError, Math.abs(gap));
          check(Math.abs(gap) < 0.003, `tire ${i} ${camber}° gap ${mm(gap)} mm`);
        });
      }
    }
    let delta = 0, lowDelta = 0, lip = Infinity, strip = Infinity;
    const yawLights = ['headlightBeamL','headlightBeamR','rearBounce'].map(name => car.root.getObjectByName(name)!);
    const led = car.root.getObjectByName('underglowStrip')!;
    for (const light of yawLights) assert.equal(light.parent, car.driftYawPivot);
    const bodyTriangles = faces(meshes(body), new THREE.Box3(new THREE.Vector3(-2, 0.65, 1.5), new THREE.Vector3(2, 2, 3)));
    for (const { id: wing } of SPOILER_OPTIONS) {
      car.setSpoiler(wing);
      pose(0);
      const factory = spec.id === 'phantom-x' && wing === 'stock';
      if (factory) {
        const factoryWing = meshes(body).filter(m => m.name.includes('WING_REAR'));
        const deck = meshes(body).filter(m => !factoryWing.includes(m));
        assert.ok(hits(faces(factoryWing), faces(deck)) > 0);
      } else {
        const contact = hits(faces(meshes(spoiler)), bodyTriangles);
        check(contact > 0, `${wing} no body contact`);
      }
      if (wing === 'cyber-blade') {
        const light = spoiler.getObjectByName('wingLightStrip')!;
        const blade = light.parent!;
        assert.equal(blade, car.rearWingBlade);
        assert.notEqual(light, car.rearWingFlap);
        const mount = light.matrix.clone();
        for (const stage of [0, 1, 2] as const) {
          pose(0, stage ? 0 : -0.055, 0, 0, stage);
          const actual = blade.matrixWorld.clone().invert().multiply(light.matrixWorld);
          actual.elements.forEach((x,i) => assert.ok(Math.abs(x - mount.elements[i]) < 1e-9));
          assert.ok(hits(faces([light]), faces([blade as THREE.Mesh])) > 0);
        }
      }
      for (const { id: kitId } of BODY_KIT_OPTIONS) {
        car.setBodyKit(kitId);
        assert.equal(meshes(kit).length === 0, kitId === 'stock');
        assert.ok(meshes(kit).length <= 2);
        if (kitId === 'stock') assert.ok(fixed.visible);
        if (spec.id === 'apex-v12' && kitId !== 'stock' || spec.id === 'drift-k' && kitId === 'gt-wide') assert.ok(!fixed.visible);
        for (const { id: rim } of RIM_STYLE_OPTIONS) {
          car.setRimStyle(rim);
          for (const { id } of EXHAUST_STYLE_OPTIONS) {
            combinations++;
            car.setExhaustStyle(id);
            pose(0);
            const tips = faces(meshes(exhaust));
            check(!hits(tips,faces([...meshes(kit),...meshes(fixed),...meshes(spoiler)])), `${id} vs ${wing}/${kitId}`);
            check(bounds([...meshes(exhaust),...meshes(spoiler),...meshes(kit),...meshes(fixed)]).min.y>=.005, `${id} clearance`);
            const high = meshes(car.root).length - stockDC;
            car.setLowQualityMode(true);
            const low = meshes(car.root).length - stockDC;
            car.setLowQualityMode(false);
            delta = Math.max(delta,high);
            lowDelta = Math.max(lowDelta,low);
            check(high<=9 && low<=8, `${wing}/${kitId}/${rim}/${id} DC ${high}/${low}`);
          }
          assert.ok(auditMounts(car, gltf.scene).pass, `${spec.id} ${wing} ${kitId} ${rim}`);
          for (const steer of [-1, 1]) {
            pose(steer, -0.055);
            const kitFaces = faces(meshes(kit));
            assert.equal(hits(kitFaces, faces(meshes(fixed))), 0);
            for (const light of yawLights) assert.ok(bounds(meshes(light)).min.y >= 0.005);
            const stripY = bounds(meshes(led)).min.y;
            const kitY = bounds(meshes(kit)).min.y;
            assert.ok(stripY >= 0.005 && kitY >= 0.005);
            if (kitId === 'gt-wide') { lip = Math.min(lip, kitY); strip = Math.min(strip, stripY); }
            wheels.children.forEach((pivot, i) => {
              const [spin, brakes] = pivot.children[0].children;
              if (spec.modelFile === 'phantom-p1.glb') {
                // Include hidden stock faces when a custom rim is fitted.
                let carbonMeshes = 0;
                spin.traverse(node => {
                  if (node instanceof THREE.Mesh && node.material === materials.carbon) carbonMeshes++;
                });
                assert.equal(carbonMeshes, 0, 'PHANTOM-X rotating factory caliper on wheel ' + i + ' (' + rim + ')');
              }
              const custom = meshes(spin.getObjectByName('custom_rim_slot')!);
              assert.equal(custom.length, rim === 'stock' ? 0 : 1);
              assert.ok(originalFaces[i].length && originalFaces[i].every(m => m.visible === (rim === 'stock')));
              if (rim === 'stock') return;
              const discs = meshes(spin, materials.disc);
              assert.equal(discs.length, 1);
              const rimFaces = faces(custom);
              const n = hits(rimFaces, faces([...meshes(brakes), ...discs]));
              check(!n, `${rim} wheel ${i} brake hits=${n}`);
              if (wing === 'stock' && kitId === 'stock') {
                const d = hits(faces(discs), faces(meshes(brakes)));
                check(!d, `${rim} wheel ${i} rotor/caliper hits=${d}`);
              }
            });
            // Body kit and tire do not change with rim style. Exercise extra poses once per kit/wing.
            if (rim === 'stock') {
              for (const [pitch, roll, compression] of [[0,0,0],[-0.055,0,0],[-0.055,steer*0.055,-0.04],[0.04,-steer*0.05,-0.035],[0.04,steer*0.19,0.14]]) {
                pose(steer, pitch, roll, compression);
                const n = hits(faces(meshes(kit)), faces(meshes(wheels, materials.tire)));
                check(!n, `${kitId} steer=${steer} pitch=${pitch} tire hits=${n}`);
                if (wing === 'stock' && kitId === 'stock') {
                  const ugHits = hits(faces(meshes(led)), faces(meshes(wheels, materials.tire)));
                  check(!ugHits, `underglow steer=${steer} pitch=${pitch} tire hits=${ugHits}`);
                }
                assert.ok(bounds([...meshes(kit), ...meshes(fixed), ...meshes(led)]).min.y >= 0.005);
                if (wing === 'stock') assert.ok(bounds(meshes(body)).min.y >= 0.005, `${spec.id}: hull below ground`);
                assert.ok(car.chassis.position.y <= 0.035, `${spec.id}: chassis lifted ${mm(car.chassis.position.y)} mm off wheels`);
                assert.ok(Math.abs(car.chassis.rotation.z) <= 0.04, `${spec.id}: excessive visual roll ${car.chassis.rotation.z}`);
              }
            }
          }
          if (wing === 'time-attack' && kitId === 'gt-wide' && rim !== 'stock') {
            finite();
            const decals = meshes(car.inspection.sidewalls)[0] as THREE.InstancedMesh;
            assert.equal(decals.count, 4);
            wheels.children.forEach((pivot, i) => {
              const spin = pivot.children[0].children[0];
              const inverse = spin.matrixWorld.clone().invert();
              const side = wheelMounts[i].side;
              let outer = 0, bead = Infinity, lip = 0;
              for (const mat of [materials.tire, materials.rim]) for (const mesh of meshes(spin, mat)) {
                const local = inverse.clone().multiply(mesh.matrixWorld);
                const p = mesh.geometry.getAttribute('position');
                const v = new THREE.Vector3();
                for (let j = 0; j < p.count; j++) {
                  v.fromBufferAttribute(p, j).applyMatrix4(local);
                  if (side * v.x <= 0) continue;
                  if (mat === materials.rim) lip = Math.max(lip, Math.hypot(v.y, v.z));
                  else { bead = Math.min(bead, Math.hypot(v.y, v.z)); outer = Math.max(outer, side * v.x); }
                }
              }
              const decal = new THREE.Matrix4();
              decals.getMatrixAt(i, decal);
              decal.premultiply(decals.matrixWorld).premultiply(inverse);
              assert.ok(Math.abs(decal.elements[12] * side - outer - 0.004) < 1e-6, `${spec.id} ${i} sidewall ${decal.elements[12]} outer=${outer}`);
              assert.ok(lip >= bead && lip - bead < 0.004, `${spec.id} ${i} lip ${lip} bead ${bead}`);
            });
          }
        }
      }
    }
    car.setRimStyle('stock');
    car.setTireStyle('stock');
    car.setBodyKit('stock');
    car.setSpoiler('stock');
    car.setExhaustStyle('stock');
    car.setUnderglow(null);
    car.setStance('stock', 0);
    pose(0);
    assert.equal(meshes(car.root).length, stockDC);
    assert.ok(originalFaces.flat().every(m => meshes(wheels).includes(m)));
    const result = auditMounts(car, gltf.scene);
    results.push({ carId: spec.id, ...gaps, pass: result.pass, delta, lowDelta, lipMm: mm(lip), stripMm: mm(strip), tireErrorMm: mm(tireError) });

    car.dispose();
  }
  console.table(results);
  assert.equal(combinations, 5*8*3*8*6);
  assert.deepEqual([...new Set(failures)], []);
  console.log(`[PASS] ${combinations} real GLB combinations, no exhaust/body, exhaust/aero, exhaust/tire, kit/tire, kit/fixed or custom rim/brake hits`);
  assert.equal(results.length, 5);
  for (const row of results) assert.ok(row.pass, row.carId);
} finally {
  draco.dispose();
  supercarAssets.getCachedSync = original;
  for (const key of Object.keys(stubs)) {
    if (globals[key]) Object.defineProperty(globalThis, key, globals[key]);
    else delete globalThis[key];
  }
  for (const key of Object.keys(sharedPartPool)) if (typeof sharedPartPool[key] === 'function') delete sharedPartPool[key];
  // Do not leak the Node sidewall fallback into subsequent canvas-based tests.
  sharedPartPool.dispose();
  texture.dispose();
}
