// With Vite running: QA_PORT=5187 node scripts/render_car_thumbnails.mjs [Playwright package path]
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)(process.argv[2] ? resolve(process.argv[2]) : 'playwright');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage();
  page.on('console', msg => { if (msg.type() === 'error') console.error(msg.text()); });
  await page.route('**/thumbnail.html', r => r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Studio</title>' }));
  await page.goto('http://127.0.0.1:' + (process.env.QA_PORT || 5187) + '/thumbnail.html');
  const images = await page.evaluate(async () => {
    const { ShowroomStage } = await import('/src/vfx/ShowroomStage.ts');
    const { CarModel } = await import('/src/vehicle/CarModel.ts');
    const { supercarAssets } = await import('/src/vehicle/SupercarLoader.ts');
    const { CAR_SPECS } = await import('/src/config/cars.ts');
    const THREE = await import('/node_modules/.vite/deps/three.js');
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setSize(1024, 512);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    const scene = new THREE.Scene(), showcaseGroup = new THREE.Group();
    const hemiLight = new THREE.HemisphereLight(), dirKeyLight = new THREE.DirectionalLight();
    const dirRimLight = new THREE.DirectionalLight();
    scene.add(showcaseGroup, hemiLight, dirKeyLight, dirRimLight);
    const stage = new ShowroomStage({ renderer, scene, showcaseGroup, hemiLight, dirKeyLight, dirRimLight,
      studioPointLights: [], getBaseExposure: () => 1.24, getTrackWorldGroups: () => ({}) });
    stage.setMode('bay');
    if (stage.getMode() !== 'bay') throw Error('Tuning Bay unavailable');
    // Retain the actual bay lighting and car contact shadow, omit the enclosure for alpha.
    showcaseGroup.visible = false;
    scene.background = null;
    scene.fog = null;
    const cam = new THREE.PerspectiveCamera(13, 2, .1, 100);
    cam.position.set(8.2, 3.25, -8.5);
    cam.lookAt(0, .68, 0);
    const out = document.createElement('canvas');
    out.width = 256; out.height = 128;
    const ctx = out.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    const images = [];
    for (const spec of CAR_SPECS) {
      await supercarAssets.loadModel(spec.modelFile);
      const car = new CarModel(spec, undefined, undefined, true);
      car.root.traverse(obj => {
        if (obj.isSprite || obj.material?.blending === THREE.AdditiveBlending) obj.visible = false;
      });
      scene.add(car.root);
      renderer.render(scene, cam);
      ctx.clearRect(0, 0, 256, 128);
      ctx.drawImage(renderer.domElement, 0, 0, 256, 128);
      images.push([spec.id, out.toDataURL('image/webp', .93).split(',')[1]]);
      scene.remove(car.root);
      car.dispose();
    }
    stage.dispose();
    renderer.dispose();
    return images;
  });
  await mkdir('public/images/cars', { recursive: true });
  let total = 0;
  for (const [id, data] of images) {
    const img = Buffer.from(data, 'base64');
    assert.equal(img.toString('ascii', 8, 12), 'WEBP');
    await writeFile('public/images/cars/' + id + '.webp', img);
    total += img.length;
    console.log(id, img.length);
  }
  assert.equal(images.length, 5);
  assert.ok(total <= 60000);
  console.log('Total:', total);
} finally { await browser.close(); }
