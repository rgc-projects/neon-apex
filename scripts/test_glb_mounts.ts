import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolveObjectURL } from 'node:buffer';
import { Worker } from 'node:worker_threads';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { CAR_SPECS } from '../src/config/cars';
import { CarModel } from '../src/vehicle/CarModel';
import { sharedPartPool } from '../src/vehicle/SharedPartPool';
import { supercarAssets } from '../src/vehicle/SupercarLoader';
import { auditMounts } from '../src/dev/MountAudit';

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
    const car = new CarModel(spec, undefined, undefined, true);
    const result = auditMounts(car, gltf.scene);
    results.push({ ...result, quadrants: result.quadrants.join(' ') });
    const { wheels, wheelMounts, materials } = car.inspection;
    car.updateVisuals({ dt: 0, speed: 0, steerVisual: 1, visualSlipAngle: 0, bodyRoll: 0, bodyPitch: 0,
      suspensionY: 0, isBraking: false, isDrifting: false, boostIntensity: 0, isSuperNitro: false });
    wheels.children.forEach((pivot, i) => {
      assert.equal(pivot.rotation.y, wheelMounts[i].isFront ? -0.44 : 0);
      const bound = new Set();
      pivot.traverse(o => { if (o instanceof THREE.Mesh) bound.add(o.material); });
      assert.ok(bound.has(materials.caliper));
      const rolling = new Set();
      pivot.children[0].traverse(o => { if (o instanceof THREE.Mesh) rolling.add(o.material); });
      // KATANA's disc and rim are a single primitive.
      for (const slot of spec.id === 'drift-k' ? ['rim', 'tire'] : ['rim', 'tire', 'disc']) {
        assert.ok(rolling.has(materials[slot]), `${spec.id}: missing rotating ${slot}`);
      }
      assert.ok(!rolling.has(materials.caliper));
    });
    car.dispose();
  }
  console.table(results);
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
  texture.dispose();
}
