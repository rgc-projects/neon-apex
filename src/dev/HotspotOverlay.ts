import * as THREE from 'three';
import { lt } from './LabI18n';
import { DevHostContext } from './LabTypes';

export type HotspotTarget = 'paint' | 'wing' | 'wheels' | 'exhaust';

interface HotspotDef {
  id: HotspotTarget;
  localOffset: THREE.Vector3;
  labelKey: 'hotspotPaint' | 'hotspotWing' | 'hotspotWheels' | 'hotspotExhaust';
}

const HOTSPOTS: readonly HotspotDef[] = [
  { id: 'paint', localOffset: new THREE.Vector3(0.0, 1.15, -0.4), labelKey: 'hotspotPaint' },
  { id: 'wing', localOffset: new THREE.Vector3(0.0, 1.22, 2.05), labelKey: 'hotspotWing' },
  { id: 'wheels', localOffset: new THREE.Vector3(1.05, 0.42, -1.35), labelKey: 'hotspotWheels' },
  { id: 'exhaust', localOffset: new THREE.Vector3(0.0, 0.48, 2.38), labelKey: 'hotspotExhaust' },
];

/**
 * ForzaVista-inspired interactive 3D vehicle hotspots projected onto the showroom viewport.
 * Clicking a pin focuses the matching camera angle and expands the exact inspector card.
 */
export class HotspotOverlay {
  private readonly layer: HTMLDivElement;
  private readonly pins = new Map<HotspotTarget, HTMLButtonElement>();
  private readonly worldVec = new THREE.Vector3();
  private readonly wheel = new THREE.Vector3();
  private enabled = false;

  constructor(
    private readonly host: DevHostContext,
    private readonly onSelect: (target: HotspotTarget) => void
  ) {
    this.layer = document.createElement('div');
    this.layer.className = 'dlab-hotspots hidden';
    for (const def of HOTSPOTS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'dlab-hotspot-pin';
      btn.dataset.hotspot = def.id;
      btn.innerHTML = `<span class="dlab-hotspot-dot"></span><span class="dlab-hotspot-lbl">${lt(def.labelKey)}</span>`;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.onSelect(def.id);
      });
      this.layer.appendChild(btn);
      this.pins.set(def.id, btn);
    }
    document.body.appendChild(this.layer);
  }

  public get active(): boolean {
    return this.enabled;
  }

  public setEnabled(next: boolean): void {
    this.enabled = next;
    this.layer.classList.toggle('hidden', !next);
  }

  public refreshLabels(): void {
    for (const def of HOTSPOTS) {
      const lbl = this.pins.get(def.id)?.querySelector('.dlab-hotspot-lbl');
      if (lbl) lbl.textContent = lt(def.labelKey);
    }
  }

  public tick(labVisible: boolean): void {
    if (!this.enabled || !labVisible) {
      this.layer.classList.add('hidden');
      return;
    }
    const car = this.host.getPreview();
    if (!car) {
      this.layer.classList.add('hidden');
      return;
    }
    this.layer.classList.remove('hidden');
    const cam = this.host.cameraController.camera;
    const w = window.innerWidth;
    const h = window.innerHeight;
    car.root.updateWorldMatrix(true, true);
    const { profile, wheelMounts, wheels, spoiler } = car.inspection;

    for (const def of HOTSPOTS) {
      const pin = this.pins.get(def.id);
      if (!pin) continue;
      const v = this.worldVec;
      if (def.id === 'wing') {
        v.set(0, profile.wing.y, profile.wing.z).applyMatrix4(spoiler.matrixWorld);
      } else if (def.id === 'exhaust') {
        let nearest = Infinity;
        for (const port of car.inspection.nozzles()) {
          const point = this.wheel.fromArray(port.pos).applyMatrix4(car.chassis.matrixWorld);
          const dist = cam.position.distanceToSquared(point);
          if (dist < nearest) { nearest = dist; v.copy(point); }
        }
      } else if (def.id === 'wheels' && wheelMounts.length) {
        let nearest = Infinity;
        for (const mount of wheelMounts) {
          const point = this.wheel.fromArray(mount.center).applyMatrix4(wheels.matrixWorld);
          const dist = cam.position.distanceToSquared(point);
          if (dist < nearest) {
            nearest = dist;
            v.copy(point);
          }
        }
      } else v.copy(def.localOffset).applyMatrix4(car.chassis.matrixWorld);
      v.project(cam);
      const visible = Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1 && Math.abs(v.z) <= 1;
      if (!visible) {
        pin.style.display = 'none';
        continue;
      }
      pin.style.display = 'inline-flex';
      const padX = pin.offsetWidth / 2 + 4, padY = pin.offsetHeight / 2 + 4;
      const sx = THREE.MathUtils.clamp((v.x * 0.5 + 0.5) * w, padX, w - padX);
      const sy = THREE.MathUtils.clamp((-v.y * 0.5 + 0.5) * h, padY, h - padY);
      pin.style.transform = `translate(${Math.round(sx)}px, ${Math.round(sy)}px) translate(-50%, -50%)`;
    }
  }

  public dispose(): void {
    this.enabled = false;
    this.layer.remove();
  }
}
