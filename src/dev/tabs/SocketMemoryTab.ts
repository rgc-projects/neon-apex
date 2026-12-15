import * as THREE from 'three';
import { CAR_SPECS } from '../../config/cars';
import { i18n } from '../../i18n/i18n';
import { SpoilerId } from '../../progression/VehicleVisualLoadout';
import { CarModel } from '../../vehicle/CarModel';
import { lt } from '../LabI18n';
import { DevHostContext } from '../LabTypes';

interface GizmoBinding {
  car: CarModel;
  group: THREE.Group;
  disposables: (THREE.BufferGeometry | THREE.Material)[];
}

type MaterialSlotTag = 'paint' | 'rim' | 'caliper' | 'carbon' | 'glass' | 'brakeLight' | 'turnSignal';

export class SocketMemoryTab {
  public gizmoEnabled = false;
  public bboxEnabled = false;
  private wireframeEnabled = false;
  private gizmo: GizmoBinding | null = null;
  private bbox: GizmoBinding | null = null;
  private offsetX = 0;
  private offsetY = 0;
  private offsetZ = 0;
  private offsetScale = 1.0;
  private stressLog = '';
  private flashTimer = 0;
  private flashedMat: THREE.MeshStandardMaterial | null = null;
  private flashedOrigEmissive = 0;
  private flashedOrigIntensity = 0;

  constructor(
    private readonly host: DevHostContext,
    private readonly onHeaderSync?: () => void
  ) {}

  public toggleGizmos(): boolean {
    this.gizmoEnabled = !this.gizmoEnabled;
    const car = this.host.getPreview();
    if (this.gizmoEnabled && car) this.rebuildGizmo(car);
    else this.clearGizmo();
    this.onHeaderSync?.();
    return this.gizmoEnabled;
  }

  public toggleBbox(): boolean {
    this.bboxEnabled = !this.bboxEnabled;
    const car = this.host.getPreview();
    if (this.bboxEnabled && car) this.rebuildBbox(car);
    else this.clearBbox();
    this.onHeaderSync?.();
    return this.bboxEnabled;
  }

  public tick(dt: number): void {
    const car = this.host.getPreview();
    if (!car) return;
    if (this.gizmoEnabled && this.gizmo?.car !== car) this.rebuildGizmo(car);
    if (this.bboxEnabled && this.bbox?.car !== car) this.rebuildBbox(car);

    if (this.flashTimer > 0 && this.flashedMat) {
      this.flashTimer = Math.max(0, this.flashTimer - dt);
      if (this.flashTimer <= 0) {
        this.flashedMat.emissive.setHex(this.flashedOrigEmissive);
        this.flashedMat.emissiveIntensity = this.flashedOrigIntensity;
        this.flashedMat = null;
      } else {
        this.flashedMat.emissive.setHex(0x00ffaa);
        this.flashedMat.emissiveIntensity = 1.2 + Math.sin(this.flashTimer * 28) * 0.9;
      }
    }
  }

  private pulseMaterialSlot(car: CarModel, slot: MaterialSlotTag): void {
    // Restore previous flash first
    if (this.flashedMat) {
      this.flashedMat.emissive.setHex(this.flashedOrigEmissive);
      this.flashedMat.emissiveIntensity = this.flashedOrigIntensity;
      this.flashedMat = null;
    }
    const fieldMap: Record<MaterialSlotTag, string> = {
      paint: 'paintMat',
      rim: 'rimMat',
      caliper: 'caliperMat',
      carbon: 'carbonMat',
      glass: 'glassMat',
      brakeLight: 'brakeLightMat',
      turnSignal: 'turnSignalMat',
    };
    const mat = (car as unknown as Record<string, unknown>)[fieldMap[slot]] as THREE.MeshStandardMaterial | undefined;
    if (!mat || !mat.emissive) return;
    this.flashedMat = mat;
    this.flashedOrigEmissive = mat.emissive.getHex();
    this.flashedOrigIntensity = mat.emissiveIntensity;
    this.flashTimer = 1.15;
  }

  private setWireframe(car: CarModel, enabled: boolean): void {
    car.root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (m && 'wireframe' in m) (m as THREE.MeshStandardMaterial).wireframe = enabled;
      }
    });
  }

  private countMeshStats(car: CarModel): { meshes: number; tris: number; size: THREE.Vector3; center: THREE.Vector3 } {
    let meshes = 0;
    let tris = 0;
    car.driftYawPivot.updateMatrixWorld(true);
    const invPivot = car.driftYawPivot.matrixWorld.clone().invert();
    const localBox = new THREE.Box3();
    const tempBox = new THREE.Box3();
    const relMat = new THREE.Matrix4();

    // Measure ONLY solid car body, fixed aero, spoiler, and wheels (exclude 18m headlight beams & gizmos!)
    const raw = car as unknown as Record<string, THREE.Object3D | undefined>;
    const targets = [raw.bodySlot, raw.fixedAeroSlot, raw.spoilerSlot, raw.wheelContainer].filter(
      (n): n is THREE.Object3D => Boolean(n)
    );

    for (const root of targets) {
      root.traverse((o) => {
        if (!(o instanceof THREE.Mesh) || !o.visible || !o.geometry) return;
        meshes++;
        const geo = o.geometry;
        tris += geo.index ? geo.index.count / 3 : (geo.getAttribute('position')?.count ?? 0) / 3;
        if (!geo.boundingBox) geo.computeBoundingBox();
        if (geo.boundingBox) {
          relMat.multiplyMatrices(invPivot, o.matrixWorld);
          tempBox.copy(geo.boundingBox).applyMatrix4(relMat);
          localBox.union(tempBox);
        }
      });
    }

    const size = localBox.isEmpty() ? new THREE.Vector3(2.2, 1.3, 4.8) : localBox.getSize(new THREE.Vector3());
    const center = localBox.isEmpty() ? new THREE.Vector3(0, 0.65, 0) : localBox.getCenter(new THREE.Vector3());
    return { meshes, tris: Math.round(tris), size, center };
  }

  public render(container: HTMLElement): void {
    const car = this.host.getPreview();
    const spec = CAR_SPECS[this.host.getSelectedCarIndex()] ?? CAR_SPECS[0];
    container.innerHTML = '';

    if (!car) {
      const n = document.createElement('div');
      n.className = 'dlab-info';
      n.textContent = i18n.isZh ? '仅在主菜单展台状态下可检视挂点。' : 'Socket inspection available in showcase mode.';
      container.appendChild(n);
      return;
    }

    const prof = car.getMountProfile();
    const stats = this.countMeshStats(car);

    // 1. 3D Socket Gizmos, Collision Envelope & Wireframe
    const secG = this.makeSection(lt('secGizmoCtrl'));
    const gRow = document.createElement('div');
    gRow.className = 'dlab-grid-3';

    const gBtn = document.createElement('button');
    gBtn.type = 'button';
    gBtn.className = `dlab-btn ${this.gizmoEnabled ? 'active' : ''}`;
    gBtn.textContent = this.gizmoEnabled ? lt('btnGizmoToggleOn') : lt('btnGizmoToggleOff');
    gBtn.addEventListener('click', () => {
      this.toggleGizmos();
      this.render(container);
    });

    const bBtn = document.createElement('button');
    bBtn.type = 'button';
    bBtn.className = `dlab-btn ${this.bboxEnabled ? 'active' : ''}`;
    bBtn.textContent = this.bboxEnabled ? lt('btnBboxToggleOn') : lt('btnBboxToggleOff');
    bBtn.addEventListener('click', () => {
      this.toggleBbox();
      this.render(container);
    });

    const wBtn = document.createElement('button');
    wBtn.type = 'button';
    wBtn.className = `dlab-btn ${this.wireframeEnabled ? 'active' : ''}`;
    wBtn.textContent = this.wireframeEnabled ? lt('btnWireframeOn') : lt('btnWireframeOff');
    wBtn.addEventListener('click', () => {
      this.wireframeEnabled = !this.wireframeEnabled;
      this.setWireframe(car, this.wireframeEnabled);
      this.render(container);
    });

    gRow.append(gBtn, bBtn, wBtn);
    secG.appendChild(gRow);

    const legend = document.createElement('div');
    legend.className = 'dlab-info';
    legend.textContent = lt('gizmoLegend');
    secG.appendChild(legend);
    container.appendChild(secG);

    // 2. Material Bleed Pulse Highlighter (verify semantic isolation visually!)
    const secMat = this.makeSection(lt('secMatAudit'));
    const mGrid = document.createElement('div');
    mGrid.className = 'dlab-grid-4';
    const slots: [MaterialSlotTag, string, string][] = [
      ['paint', '主车漆', 'Paint'],
      ['rim', '轮毂', 'Rims'],
      ['caliper', '卡钳', 'Caliper'],
      ['carbon', '碳纤', 'Carbon'],
      ['turnSignal', '转向灯', 'Signal'],
      ['brakeLight', '尾灯', 'Tail'],
      ['glass', '车窗', 'Glass'],
    ];
    for (const [id, zh, en] of slots) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'dlab-btn';
      b.textContent = i18n.isZh ? zh : en;
      b.addEventListener('click', () => this.pulseMaterialSlot(car, id));
      mGrid.appendChild(b);
    }
    secMat.appendChild(mGrid);
    container.appendChild(secMat);

    // 3. Spoiler Offset Nudger + Export
    const secN = this.makeSection(lt('secSpoilerNudge'));
    secN.appendChild(this.makeSlider('ΔX', this.offsetX, -0.5, 0.5, 0.01, (v) => {
      this.offsetX = v;
      this.applyOffset(car);
    }));
    secN.appendChild(this.makeSlider('ΔY', this.offsetY, -0.5, 0.5, 0.01, (v) => {
      this.offsetY = v;
      this.applyOffset(car);
    }));
    secN.appendChild(this.makeSlider('ΔZ', this.offsetZ, -0.6, 0.6, 0.01, (v) => {
      this.offsetZ = v;
      this.applyOffset(car);
    }));
    secN.appendChild(this.makeSlider(i18n.isZh ? '缩放' : 'Scale', this.offsetScale, 0.7, 1.35, 0.01, (v) => {
      this.offsetScale = v;
      this.applyOffset(car);
    }));

    const expRow = document.createElement('div');
    expRow.className = 'dlab-grid-2';
    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'dlab-btn accent';
    copyBtn.textContent = lt('btnCopyTs');
    copyBtn.addEventListener('click', () => {
      const payload = {
        carId: spec.id,
        modelFile: spec.modelFile,
        wingStrategy: prof.wingStrategy,
        wing: {
          ...prof.wing,
          y: Number((prof.wing.y + this.offsetY).toFixed(3)),
          z: Number((prof.wing.z + this.offsetZ).toFixed(3)),
        },
        spoilerOffset: {
          x: Number(this.offsetX.toFixed(3)),
          y: Number(this.offsetY.toFixed(3)),
          z: Number(this.offsetZ.toFixed(3)),
          scale: Number(this.offsetScale.toFixed(3)),
        },
        wheelMounts: car.getWheelMounts(),
      };
      void navigator.clipboard?.writeText(JSON.stringify(payload, null, 2));
      copyBtn.textContent = lt('btnCopied');
      setTimeout(() => (copyBtn.textContent = lt('btnCopyTs')), 1300);
    });
    const rstBtn = document.createElement('button');
    rstBtn.type = 'button';
    rstBtn.className = 'dlab-btn';
    rstBtn.textContent = lt('btnResetOffset');
    rstBtn.addEventListener('click', () => {
      this.resetOffset();
      this.applyOffset(car);
      this.render(container);
    });
    expRow.append(copyBtn, rstBtn);
    secN.appendChild(expRow);
    container.appendChild(secN);

    // 4. Live Measured Wheel Mount Table & Mesh Stats
    const secW = this.makeSection(lt('secWheelTable'));
    const table = document.createElement('div');
    table.className = 'dlab-table';
    const statRow = `<div class="dlab-trow"><span>Mesh: <b>${stats.meshes}</b></span><span>Tris: <b>${(stats.tris / 1000).toFixed(1)}K</b></span><span>${stats.size.x.toFixed(2)}×${stats.size.y.toFixed(2)}×${stats.size.z.toFixed(2)}m</span></div>`;
    const wheelRows = car
      .getWheelMounts()
      .map((m) => {
        const tag = `${m.isFront ? 'F' : 'R'}${m.side < 0 ? 'L' : 'R'}`;
        return `<div class="dlab-trow"><span><b>${tag}</b></span><span>(${m.center[0].toFixed(2)}, ${m.center[1].toFixed(2)}, ${m.center[2].toFixed(2)})</span><span>R=${m.radius.toFixed(3)}m</span></div>`;
      })
      .join('');
    table.innerHTML = statRow + wheelRows;
    secW.appendChild(table);
    container.appendChild(secW);

    // 5. GPU Memory Leak Stress & 15-Combo Audit
    const secM = this.makeSection(lt('secMemStress'));
    const stressRow = document.createElement('div');
    stressRow.className = 'dlab-grid-3';

    const btn100 = document.createElement('button');
    btn100.type = 'button';
    btn100.className = 'dlab-btn accent';
    btn100.textContent = lt('btnStress100');
    btn100.addEventListener('click', () => {
      const orig = car.getSpoilerId();
      car.setSpoiler('gt-carbon');
      car.setSpoiler('aero-fin');
      car.setSpoiler(orig);
      const before = this.host.readMemory();
      const seq: SpoilerId[] = ['gt-carbon', 'aero-fin', 'stock'];
      for (let i = 0; i < 100; i++) car.setSpoiler(seq[i % seq.length]);
      car.setSpoiler(orig);
      const after = this.host.readMemory();
      const dG = after.geometries - before.geometries;
      const dT = after.textures - before.textures;
      this.stressLog = `[100× 换翼] ΔGEO=${dG >= 0 ? `+${dG}` : dG} · ΔTEX=${dT >= 0 ? `+${dT}` : dT} · ${dG === 0 && dT === 0 ? '✅ PASS' : '⚠ CHECK'}`;
      this.render(container);
    });

    const btn25 = document.createElement('button');
    btn25.type = 'button';
    btn25.className = 'dlab-btn';
    btn25.textContent = lt('btnStressCar25');
    btn25.addEventListener('click', () => {
      const origIdx = this.host.getSelectedCarIndex();
      this.host.rebuildShowcase();
      const before = this.host.readMemory();
      for (let i = 0; i < 25; i++) this.host.selectCar(i % CAR_SPECS.length);
      this.host.selectCar(origIdx);
      const after = this.host.readMemory();
      const dG = after.geometries - before.geometries;
      const dT = after.textures - before.textures;
      this.stressLog = `[25× 换车] ΔGEO=${dG >= 0 ? `+${dG}` : dG} · ΔTEX=${dT >= 0 ? `+${dT}` : dT} · ${dG <= 0 && dT <= 0 ? '✅ PASS' : '⚠ CHECK'}`;
      this.render(container);
    });

    const btn15 = document.createElement('button');
    btn15.type = 'button';
    btn15.className = 'dlab-btn';
    btn15.textContent = lt('btnAuditAll15');
    btn15.addEventListener('click', () => {
      const origIdx = this.host.getSelectedCarIndex();
      const before = this.host.readMemory();
      let passed = 0;
      const seq: SpoilerId[] = ['stock', 'gt-carbon', 'aero-fin'];
      for (let ci = 0; ci < CAR_SPECS.length; ci++) {
        this.host.selectCar(ci);
        const cur = this.host.getPreview();
        if (!cur) continue;
        for (const sp of seq) {
          cur.setSpoiler(sp);
          if (cur.getSpoilerId() === sp) passed++;
        }
      }
      this.host.selectCar(origIdx);
      const after = this.host.readMemory();
      const dG = after.geometries - before.geometries;
      const dT = after.textures - before.textures;
      this.stressLog = `[15 组合巡检] ${passed}/15 OK · ΔGEO=${dG >= 0 ? `+${dG}` : dG} · ΔTEX=${dT >= 0 ? `+${dT}` : dT} · ${passed === 15 && dG <= 0 && dT <= 0 ? '✅ PASS' : '⚠ CHECK'}`;
      this.render(container);
    });

    stressRow.append(btn100, btn25, btn15);
    const logEl = document.createElement('div');
    logEl.className = 'dlab-info mono';
    logEl.textContent = this.stressLog || lt('stressReady');
    secM.append(stressRow, logEl);
    container.appendChild(secM);
  }

  private applyOffset(car: CarModel): void {
    const slot = car.getSpoilerSlot();
    slot.position.set(this.offsetX, this.offsetY, this.offsetZ);
    slot.scale.setScalar(this.offsetScale);
  }

  private resetOffset(): void {
    this.offsetX = 0;
    this.offsetY = 0;
    this.offsetZ = 0;
    this.offsetScale = 1.0;
  }

  private rebuildGizmo(car: CarModel): void {
    this.clearGizmo();
    const group = new THREE.Group();
    group.name = '__devlab_socket_gizmos__';
    const disposables: (THREE.BufferGeometry | THREE.Material)[] = [];
    const prof = car.getMountProfile();

    const addMarker = (pos: [number, number, number], colorHex: number, size = 0.08): void => {
      const geo = new THREE.OctahedronGeometry(size, 0);
      const mat = new THREE.MeshBasicMaterial({ color: colorHex, wireframe: true, toneMapped: false });
      const m = new THREE.Mesh(geo, mat);
      m.position.set(pos[0], pos[1], pos[2]);
      group.add(m);
      disposables.push(geo, mat);
    };

    addMarker([0, prof.wing.y, prof.wing.z], 0x00f2ff, 0.12);
    for (const ex of prof.exhaust.offsets) addMarker([ex, prof.exhaust.y, prof.exhaust.z], 0xff8c00, 0.075);
    addMarker([-prof.taillights.x, prof.taillights.y, prof.taillights.z], 0xff2244, 0.075);
    addMarker([prof.taillights.x, prof.taillights.y, prof.taillights.z], 0xff2244, 0.075);
    addMarker(prof.hoodCam, 0xfacc15, 0.085);
    for (const wm of car.getWheelMounts()) addMarker(wm.center, 0x22c55e, 0.095);

    car.chassis.add(group);
    this.gizmo = { car, group, disposables };
  }

  private rebuildBbox(car: CarModel): void {
    this.clearBbox();
    const group = new THREE.Group();
    group.name = '__devlab_bbox_overlay__';
    const disposables: (THREE.BufferGeometry | THREE.Material)[] = [];

    // 1. Physics fixed multi-car collision envelope (2.25m wide x 1.35m tall x 4.55m long) in Magenta
    const physBoxGeo = new THREE.BoxGeometry(2.25, 1.35, 4.55);
    const physEdges = new THREE.EdgesGeometry(physBoxGeo);
    physBoxGeo.dispose();
    const physMat = new THREE.LineBasicMaterial({ color: 0xf43f5e, toneMapped: false });
    const physLine = new THREE.LineSegments(physEdges, physMat);
    physLine.position.set(0, 0.68, 0);
    group.add(physLine);
    disposables.push(physEdges, physMat);

    // 2. Actual 3D visual bounding box in Cyan
    const stats = this.countMeshStats(car);
    const visBoxGeo = new THREE.BoxGeometry(
      Math.max(0.5, stats.size.x),
      Math.max(0.5, stats.size.y),
      Math.max(0.5, stats.size.z)
    );
    const visEdges = new THREE.EdgesGeometry(visBoxGeo);
    visBoxGeo.dispose();
    const visMat = new THREE.LineBasicMaterial({ color: 0x00f2ff, toneMapped: false });
    const visLine = new THREE.LineSegments(visEdges, visMat);
    visLine.position.copy(stats.center);
    group.add(visLine);
    disposables.push(visEdges, visMat);

    car.driftYawPivot.add(group);
    this.bbox = { car, group, disposables };
  }

  private clearGizmo(): void {
    if (!this.gizmo) return;
    this.gizmo.group.removeFromParent();
    for (const d of this.gizmo.disposables) d.dispose();
    this.gizmo = null;
  }

  private clearBbox(): void {
    if (!this.bbox) return;
    this.bbox.group.removeFromParent();
    for (const d of this.bbox.disposables) d.dispose();
    this.bbox = null;
  }

  private makeSection(title: string): HTMLElement {
    const sec = document.createElement('section');
    sec.className = 'dlab-sec';
    const h = document.createElement('div');
    h.className = 'dlab-sec-title';
    h.textContent = title;
    sec.appendChild(h);
    return sec;
  }

  private makeSlider(
    label: string,
    val: number,
    min: number,
    max: number,
    step: number,
    onChange: (v: number) => void
  ): HTMLElement {
    const row = document.createElement('label');
    row.className = 'dlab-slider';
    const l = document.createElement('span');
    l.textContent = label;
    const inp = document.createElement('input');
    inp.type = 'range';
    inp.min = String(min);
    inp.max = String(max);
    inp.step = String(step);
    inp.value = String(val);
    const v = document.createElement('b');
    v.textContent = val.toFixed(2);
    inp.addEventListener('input', () => {
      const n = Number(inp.value);
      v.textContent = n.toFixed(2);
      onChange(n);
    });
    row.append(l, inp, v);
    return row;
  }

  public dispose(): void {
    if (this.flashedMat) {
      this.flashedMat.emissive.setHex(this.flashedOrigEmissive);
      this.flashedMat.emissiveIntensity = this.flashedOrigIntensity;
      this.flashedMat = null;
    }
    const car = this.host.getPreview();
    if (car) {
      this.resetOffset();
      this.applyOffset(car);
      if (this.wireframeEnabled) this.setWireframe(car, false);
    }
    this.wireframeEnabled = false;
    this.gizmoEnabled = false;
    this.bboxEnabled = false;
    this.clearGizmo();
    this.clearBbox();
  }
}
