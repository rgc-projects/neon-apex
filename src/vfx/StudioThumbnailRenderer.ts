import * as THREE from 'three';
import type { CarSpec } from '../types';
import { createDefaultLoadout, type VehicleVisualLoadout as Look } from '../progression/VehicleVisualLoadout';
import { getCachedPresetThumb, lookVariant, setCachedPresetThumb } from '../progression/PresetThumbnailCache';
import { cosmeticManager } from '../progression/CosmeticManager';
import { CarModel } from '../vehicle/CarModel';
import { supercarAssets } from '../vehicle/SupercarLoader';
import { buildSpoilerPart } from '../vehicle/SpoilerBuilder';
import { buildExhaustPart } from '../vehicle/ExhaustBuilder';
import { buildBodyKitPart } from '../vehicle/AeroKitBuilder';
import { getModelMountProfile } from '../vehicle/ModelMountProfiles';

type Slot = 'rimStyle' | 'spoiler' | 'bodyKit' | 'exhaustStyle';
const stockLook = createDefaultLoadout();
const stockKeys = Object.keys(stockLook) as (keyof Look)[];
type Job = { spec: CarSpec; visual: Look; slot?: Slot; keep: boolean };

export class StudioThumbnailRenderer {
  private scene = new THREE.Scene();
  private parts = new Map<string, string>();
  private pending = new Map<string, Job>();
  private frame = 0;
  private suspended = false;
  private target = new THREE.WebGLRenderTarget(256, 160, { colorSpace: THREE.SRGBColorSpace, samples: 2 });
  private pixels = new Uint8Array(256 * 160 * 4);
  private canvas = document.createElement('canvas');
  private ctx2d = this.canvas.getContext('2d')!;
  private imageDataCache = new Map<string, ImageData>();
  private stage = new THREE.Group();
  private carbon = new THREE.MeshStandardMaterial({ color: 0x414959, metalness: .45, roughness: .32 });
  private alloy = new THREE.MeshStandardMaterial({ color: 0x798ba0, metalness: .7, roughness: .25 });
  private accent = new THREE.MeshStandardMaterial({ color: 0x18bceb });
  private base = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({color:0x1b2536}));

  constructor(private renderer: THREE.WebGLRenderer, private showroom: THREE.Scene) {
    this.scene.add(this.stage, new THREE.HemisphereLight(0xf2f8ff, 0x8997bb, 2));
    for (const [color, intensity, x, y, z] of [[0xedf6ff, 3, 4, 6, 3], [0x70eaff, 5, -3, 3, -4], [0xffdbb9, 1.6, 4, 1, -3]]) {
      const light = new THREE.DirectionalLight(color, intensity);
      light.position.set(x, y, z);
      this.scene.add(light);
    }
  }

  dispose() {
    this.alive = false;
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.pending.clear();
    this.parts.clear();
    this.imageDataCache.clear();
    this.releaseGpuResources();
  }

  /** Detach old GL handles on context loss, retaining CPU data and pending jobs for restore. */
  releaseGpuResources(): void {
    for (const owned of [this.target, this.carbon, this.alloy, this.accent, this.base.geometry, this.base.material]) owned.dispose();
  }

  /** Suspend all GPU thumbnail readbacks during active gameplay/pause/context-loss while keeping persistent jobs queued. */
  setSuspended(suspended: boolean) {
    if (this.suspended === suspended) return;
    this.suspended = suspended;
    if (suspended) {
      if (this.frame) {
        cancelAnimationFrame(this.frame);
        this.frame = 0;
      }
    } else if (this.alive && this.pending.size && !this.frame) {
      this.frame = requestAnimationFrame(this.flush);
    }
  }

  isSuspended(): boolean {
    return this.suspended;
  }

  /** Cancel queued non-persistent thumbnail renders whose target panels are hidden (e.g. when closing Workshop). */
  cancelHiddenJobs() {
    for (const [key, job] of this.pending) {
      if (job.keep) continue;
      if (!this.hasVisibleTarget(key)) {
        this.pending.delete(key);
      }
    }
    if (!this.pending.size && this.frame) {
      cancelAnimationFrame(this.frame);
      this.frame = 0;
    }
  }

  private hasVisibleTarget(key: string): boolean {
    const images = document.querySelectorAll<HTMLImageElement>(`img[data-thumb-key="${CSS.escape(key)}"]`);
    for (const img of images) {
      if (img.isConnected && !img.closest('.hidden')) return true;
    }
    return false;
  }

  part<K extends Slot>(spec: CarSpec, visual: Look, slot: K, id: Look[K]) {
    const key = `${spec.id}:${slot}:${id}` + (slot === 'rimStyle' ? `:${visual.rimRgb}:${visual.caliperRgb}` : '');
    const url = this.parts.get(key);
    if (url) this.touch(key, url);
    else this.queue(key, { spec, visual: { ...visual, [slot]: id }, slot, keep: false });
    return `<span class="gp-thumb gp-thumb-visual"><img alt="" data-thumb-key="${key}" ${url ? `src="${url}"` : ''}></span>`;
  }

  preset(spec: CarSpec, visual: Look, keep = false) {
    const key = lookVariant(spec.id, visual);
    const img = document.createElement('img');
    img.alt = '';
    img.dataset.thumbKey = key;
    // Stock cards already have offline thumbnails. Avoid a full second GLB
    // render and synchronous readback on the first visit to each chassis.
    if (stockKeys.every(k => visual[k] === stockLook[k])) {
      img.src = import.meta.env.BASE_URL + 'images/cars/' + spec.id + '.webp';
      return img;
    }
    const cached = getCachedPresetThumb(key);
    if (cached) img.src = cached;
    else this.queue(key, { spec, visual, keep });
    return img;
  }

  private touch(key: string, url: string) {
    this.parts.delete(key);
    this.parts.set(key, url);
    if (this.parts.size > 96) this.parts.delete(this.parts.keys().next().value!);
  }

  private queue(key: string, job: Job) {
    if (!this.pending.get(key)?.keep) this.pending.set(key, job);
    if (!this.suspended && this.alive && !this.frame) this.frame = requestAnimationFrame(this.flush);
  }

  private flush = () => {
    if (this.suspended || !this.alive) {
      this.frame = 0;
      return;
    }
    const start = performance.now();
    for (let i = 0; i < 2 && this.pending.size && !this.suspended && this.alive; i++) {
      const [key, job] = this.pending.entries().next().value!;
      this.pending.delete(key);
      const images = document.querySelectorAll<HTMLImageElement>(`img[data-thumb-key="${CSS.escape(key)}"]`);
      let anyVisible = false;
      for (const img of images) {
        if (img.isConnected && !img.closest('.hidden')) {
          anyVisible = true;
          break;
        }
      }
      if (!job.keep && !anyVisible) continue;
      try {
        const { spec, visual, slot } = job;
        if (!supercarAssets.getCachedSync(spec.modelFile)) {
          supercarAssets.loadModel(spec.modelFile).then(() => {
            if (this.alive) this.queue(key, job);
          }).catch(() => {});
          continue;
        }
        const url = slot ? this.capturePart(spec, visual, slot) : this.captureCarThumbnail(spec, visual);
        if (slot) this.touch(key, url);
        else setCachedPresetThumb(key, url);
        images.forEach(img => img.src = url);
      } catch (error) { console.warn('Studio snapshot failed', error); }
      if (performance.now() - start > 5) break;
    }
    this.frame = !this.suspended && this.alive && this.pending.size ? requestAnimationFrame(this.flush) : 0;
  };
  private alive = true;

  private plinth(x: number, y: number, z: number, w: number, h: number, d: number) {
    this.base.position.set(x,y,z);
    this.base.scale.set(w,h,d);
    this.stage.add(this.base);
  }

  /** Called after the GLB is resident. Never reparent or pose the live showroom model. */
  captureCarThumbnail(spec: CarSpec, visual: Look) {
    const car = new CarModel(spec, undefined, undefined, true);
    try {
      car.applyVisualLoadout(visual, cosmeticManager.getPackById(visual.packId));
      this.stage.add(car.root);
      this.plinth(0,-.09,0,3,.16,5.65);
      return this.shoot([1,.37,-.84], [0,.63,0], 5.95, true);
    } finally { this.stage.clear(); car.dispose(); }
  }

  private capturePart(spec: CarSpec, v: Look, slot: Slot) {
    const profile = getModelMountProfile(spec.modelFile);
    const { wing, aero, exhaust } = profile;
    const mats = { carbonMat: this.carbon, darkAlloyMat: this.alloy, paintMat: this.alloy, secondaryPaintMat: this.accent, glowMat: this.accent };
    let car: CarModel | undefined;
    let handle: { group: THREE.Group; dispose(): void } | undefined;
    try {
      if (slot === 'rimStyle') {
        car = new CarModel(spec);
        car.setRimColor(v.rimRgb);
        car.setCaliperColor(v.caliperRgb);
        car.setRimStyle(v.rimStyle); // WheelBuilder uses the measured GLB hub fit.
        const wheel = car.takeStudioWheel();
        this.stage.add(wheel);
        return this.shoot([1,.13,.29], wheel.position.toArray(), new THREE.Box3().setFromObject(wheel, true).getSize(new THREE.Vector3()).y * 1.17);
      }
      handle = slot === 'spoiler' ? buildSpoilerPart(spec, profile, v.spoiler, mats)
        : slot === 'bodyKit' ? buildBodyKitPart(spec, profile, v.bodyKit, mats)
        : buildExhaustPart(profile, v.exhaustStyle);
      this.stage.add(handle.group);
      if (!handle.group.children.length) {
        // OEM exhausts and integrated wings live in the original GLB.
        car = new CarModel(spec);
        this.stage.add(car.root);
        if (slot === 'exhaustStyle') return this.shoot([.32,.14,1], [0,exhaust.y,exhaust.z], 2.5);
        if (slot === 'spoiler') return this.shoot([.45,.38,1], [0,wing.y,wing.z], 2.75);
        return this.shoot([1,.55,-.78], [0,.65,0], 6);
      }
      if (slot === 'bodyKit') {
        this.plinth(0,.31,(aero.splitterZ + aero.diffuserZ)/2,1.56,.28,aero.diffuserZ-aero.splitterZ-.26);
        return this.shoot([1,.83,.56], [0,.24,0], 5.85);
      }
      const bounds = new THREE.Box3().setFromObject(handle.group);
      const center = bounds.getCenter(new THREE.Vector3());
      const size = bounds.getSize(new THREE.Vector3());
      if (slot === 'spoiler') {
        this.plinth(0,bounds.min.y-.09,center.z-.09,size.x*.89,.18,.62);
        return this.shoot([.58,.46,1], center.toArray(), Math.max(size.x,size.z) * 1.36);
      }
      const side = v.exhaustStyle === 'dual-side-exit';
      this.plinth(0,bounds.min.y-.055,center.z,side ? 1.96 : size.x+.22,.095,.33);
      return this.shoot(side ? [1,.45,.78] : [.37,.32,1], center.toArray(), Math.max(.85,size.x*1.42));
    } finally { this.stage.clear(); handle?.dispose(); car?.dispose(); }
  }

  private shoot(angle: number[], center: number[], span: number, wide = false) {
    const w = wide ? 256 : 160, h = wide ? 144 : 160;
    const half = span/2, height = half*h/w;
    const camera = new THREE.OrthographicCamera(-half,half,height,-height,.01,40);
    const focus = new THREE.Vector3().fromArray(center);
    camera.position.fromArray(angle).normalize().multiplyScalar(12).add(focus);
    camera.lookAt(focus);
    this.scene.environment = this.showroom.environment;
    const r = this.renderer, target = r.getRenderTarget(), face = r.getActiveCubeFace(), mip = r.getActiveMipmapLevel();
    const clear = r.getClearColor(new THREE.Color()), alpha = r.getClearAlpha();
    const viewport = r.getViewport(new THREE.Vector4()), scissor = r.getScissor(new THREE.Vector4());
    const test = r.getScissorTest(), exposure = r.toneMappingExposure, auto = r.autoClear;
    const shadows = r.shadowMap.enabled;
    try {
      r.shadowMap.enabled = false;
      this.target.viewport.set(0,0,w,h);
      r.setRenderTarget(this.target);
      r.setClearColor(0,0);
      r.autoClear = true;
      r.toneMappingExposure = 1;
      r.render(this.scene, camera);
      r.readRenderTargetPixels(this.target,0,0,w,h,this.pixels);
    } finally {
      r.shadowMap.enabled = shadows;
      r.setClearColor(clear,alpha);
      r.autoClear = auto;
      r.toneMappingExposure = exposure;
      r.setViewport(viewport);
      r.setScissor(scissor);
      r.setScissorTest(test);
      r.setRenderTarget(target,face,mip);
      this.scene.environment = null;
    }
    const canvas = this.canvas;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx = this.ctx2d;
    ctx.globalCompositeOperation = 'source-over';
    const dimKey = `${w}x${h}`;
    let image = this.imageDataCache.get(dimKey);
    if (!image) {
      image = ctx.createImageData(w, h);
      this.imageDataCache.set(dimKey, image);
    }
    const stride = w*4;
    for (let y=0; y<h; y++) image.data.set(this.pixels.subarray(y*stride,(y+1)*stride),(h-y-1)*stride);
    ctx.putImageData(image,0,0);
    ctx.globalCompositeOperation = 'destination-over';
    const bg = ctx.createRadialGradient(w*.48,h*.42,0,w*.48,h*.42,w*.68);
    bg.addColorStop(0,'#647f98');
    bg.addColorStop(1,'#091223');
    ctx.fillStyle = bg;
    ctx.fillRect(0,0,w,h);
    const url = canvas.toDataURL('image/webp',.86);
    return url.startsWith('data:image/webp') ? url : canvas.toDataURL('image/png');
  }
}
