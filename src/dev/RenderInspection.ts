import * as THREE from 'three';
import { CAR_SPECS } from '../config/cars';
import { cosmeticManager } from '../progression/CosmeticManager';
import { LIVERY_PRESETS } from '../progression/LiveryPresets';
import { createDefaultLoadout, EXHAUST_STYLE_OPTIONS, RIM_STYLE_OPTIONS, SPOILER_OPTIONS, VehicleVisualLoadout } from '../progression/VehicleVisualLoadout';
import { supercarAssets } from '../vehicle/SupercarLoader';
import { auditMounts } from './MountAudit';
import { downloadJson } from './LabSession';
import { lt } from './LabI18n';
import type { DevHostContext } from './LabTypes';

const metrics = ['calls', 'triangles', 'geometries', 'textures'] as const;
type Budget = Record<typeof metrics[number], number>;
type Row = ReturnType<typeof auditMounts> & { stock: Budget; full: Budget; delta: Budget };
type Job = 'single' | 'fleet' | 'btnStress100' | 'btnStressCar25' | 'btnAuditAll25';
const fullBuild: VehicleVisualLoadout = {
  ...createDefaultLoadout(), spoiler: 'time-attack', bodyKit: 'gt-wide', rimStyle: 'forged-5',
  exhaustStyle: 'quad-titanium', liveryPattern: 'circuit-number',
  tireStyle: 'neon-red', underglowRgb: 0x00f2ff, stance: 'slammed', camberDeg: 4,
  headlightTint: 'le-mans-yellow', windowTint: 'cyber-blue', finish: 'iridescent',
};

export class RenderInspection {
  private get budget() { return this.host.getGraphics().qualityPreset === 'low' ? 8 : 9; }
  private generation = 0;
  private rows: Row[] = [];
  private status: () => string = () => '';
  private panel?: HTMLElement;
  public busy = false;

  constructor(private readonly host: DevHostContext, private readonly restoreDraft: () => void) {}

  public cancel(): void {
    this.generation++;
    this.busy = false;
    if (this.panel) this.panel.inert = false;
  }

  private sample(): Budget {
    const h = this.host;
    h.renderFrame();
    const { geometries, textures } = h.readMemory();
    const calls = h.readCalls(), triangles = h.readTriangles();
    if (!calls || !triangles) throw new Error('No render');
    return { calls, triangles, geometries, textures };
  }

  private async run(job: Job, container: HTMLElement, refresh: () => void): Promise<void> {
    const h = this.host;
    const token = ++this.generation;
    const valid = () => token === this.generation && h.getState() === 'MENU';
    const check = () => { if (!valid()) throw new Error('Cancelled'); };
    const frame = async () => {
      await new Promise(requestAnimationFrame);
      check();
      return this.sample();
    };
    const select = async (index: number) => {
      const template = await supercarAssets.loadModel(CAR_SPECS[index].modelFile);
      check();
      h.selectCar(index);
      const car = h.getPreview()!;
      await frame();
      if (h.getPreview() !== car || !car.inspection.wheelMounts.length) throw new Error('Mount failed');
      return { car, template };
    };
    const index = h.getSelectedCarIndex();
    const orbit = h.cameraController.captureOrbit();
    const world = Object.values(h.getTrackWorldGroups());
    const visible = world.map(g => g?.visible);
    const pack = cosmeticManager.getPackById('stock');
    this.busy = true;
    this.panel = container.closest<HTMLElement>('#dev-apex-lab-panel')!;
    this.panel.inert = true;
    this.status = () => lt('checking');
    refresh();
    try {
      // Eliminate unrelated track culling and moving traffic from the two frame counts.
      world.forEach(g => { if (g) g.visible = false; });
      h.cameraController.restoreOrbit({ ...orbit, auto: false, velocity: 0, targetAngle: null, targetZoom: null, targetPitch: null });
      if (job === 'fleet' || job === 'single') {
        this.rows = [];
        for (const i of job === 'single' ? [index] : CAR_SPECS.map((_, i) => i)) {
          const { car, template } = await select(i);
          car.applyVisualLoadout(createDefaultLoadout(), pack);
          const stockMounts = auditMounts(car, template);
          const stock = await frame();
          car.applyVisualLoadout(fullBuild, pack);
          const mounts = auditMounts(car, template);
          const full = await frame();
          const delta = { ...full };
          for (const k of metrics) delta[k] -= stock[k];
          this.rows.push({ ...mounts, stock, full, delta, pass: stockMounts.pass && mounts.pass && delta.calls <= this.budget });
        }
        this.status = () => '';
      } else {
        let releases = 0, expected = 0, checked = 0, duplicates = 0;
        const observe = (resource: { addEventListener(type: 'dispose', callback: () => void): void }) => {
          let disposed = false;
          expected++;
          resource.addEventListener('dispose', () => {
            if (disposed) duplicates++;
            else releases++;
            disposed = true;
          });
        };
        const watch = (node: THREE.Object3D, ownsMaterials = false) => {
          node.traverse(o => {
            if (!(o instanceof THREE.Mesh)) return;
            observe(o.geometry);
            if (ownsMaterials) {
              observe(o.material);
              if (o instanceof THREE.InstancedMesh) observe(o);
            }
          });
        };
        const reset = () => h.getPreview()!.applyVisualLoadout(createDefaultLoadout(), pack);
        // Warm the shared texture and GLB caches before comparing identical stock baselines.
        if (job !== 'btnStress100') for (const i of CAR_SPECS.keys()) await select(i);
        const { car } = await select(index);
        car.applyVisualLoadout(fullBuild, pack);
        await frame();
        reset();
        const before = await frame();
        const count = job === 'btnStress100' ? 100 : CAR_SPECS.length * SPOILER_OPTIONS.length;
        for (let i = 0; i < count; i++) {
          if (job === 'btnStressCar25') await select(i % CAR_SPECS.length);
          if (job === 'btnAuditAll25' && i % SPOILER_OPTIONS.length === 0) await select(Math.floor(i / SPOILER_OPTIONS.length));
          const current = h.getPreview()!;
          const spoiler = SPOILER_OPTIONS[i % SPOILER_OPTIONS.length].id;
          const exhaustStyle = EXHAUST_STYLE_OPTIONS[1 + i % (EXHAUST_STYLE_OPTIONS.length - 1)].id;
          current.applyVisualLoadout({ ...fullBuild, ...LIVERY_PRESETS[i % LIVERY_PRESETS.length].recipe,
            spoiler, exhaustStyle, bodyKit: i % 2 ? 'gt-wide' : 'carbon-street',
            rimStyle: RIM_STYLE_OPTIONS[1 + i % (RIM_STYLE_OPTIONS.length - 1)].id }, pack);
          await frame();
          const view = current.inspection;
          if (view.spoilerId() !== spoiler) throw new Error('Swap failed');
          if (spoiler !== 'stock') watch(view.spoiler);
          watch(view.solids[2]);
          watch(view.sidewalls, true);
          watch(view.exhaust, true);
          watch(view.flames, true);
          for (const pivot of view.wheels.children) watch(pivot.getObjectByName('custom_rim_slot')!);
          reset();
          checked++;
        }
        if (job !== 'btnStress100') await select(index);
        reset();
        const after = await frame();
        const dg = after.geometries - before.geometries, dt = after.textures - before.textures;
        const ok = expected > 0 && !duplicates && releases === expected && dg <= 0 && dt <= 0;
        this.status = () => `${lt(ok ? 'pass' : 'fail')} · ${checked}× · ${lt('released')} ${releases}/${expected} · Δ${lt('geo')} ${dg} · Δ${lt('tex')} ${dt}`;
      }
    } catch (error) {
      if (valid()) {
        console.warn(error);
        this.status = () => lt('failed');
      }
    } finally {
      if (valid()) {
        world.forEach((g, i) => { if (g) g.visible = visible[i] ?? true; });
        h.cameraController.restoreOrbit(orbit);
        h.selectCar(index);
        this.restoreDraft();
        this.cancel();
        refresh();
      }
    }
  }

  render(container: HTMLElement, prepare: () => void, refresh: () => void) {
    const section = document.createElement('section');
    section.className = 'dlab-sec';
    section.innerHTML = `<div class='dlab-sec-title'>${lt('audit')} · Δ${lt('calls')} ≤ +${this.budget}</div>`;
    const row = document.createElement('div');
    row.className = 'dlab-grid-2';
    const button = (title: string, fn: () => void) => {
      const b = document.createElement('button');
      b.className = 'dlab-btn';
      b.textContent = title;
      b.onclick = fn;
      b.disabled = this.busy;
      row.append(b);
    };
    for (const id of ['single', 'fleet', 'btnStress100', 'btnStressCar25', 'btnAuditAll25'] as const) {
      button(lt(id), () => { prepare(); void this.run(id, container, refresh); });
    }
    if (this.rows.length) {
      button('↓ JSON', () => downloadJson('apex-audit.json', this.rows));
      button(lt('copy'), async () => {
        try { await navigator.clipboard.writeText(JSON.stringify(this.rows, null, 2)); this.status = () => lt('btnCopied'); }
        catch { this.status = () => lt('dataError'); }
        refresh();
      });
    }
    section.append(row);
    const info = document.createElement('div');
    info.className = 'dlab-info';
    info.textContent = this.status();
    section.append(info);
    for (const r of this.rows) {
      const table = document.createElement('table');
      table.style.cssText = 'width:100%;font:11px monospace;text-align:right;margin:8px 0';
      const add = (values: (number | string)[]) => {
        const tr = table.insertRow();
        for (const v of values) tr.insertCell().textContent = String(v);
      };
      const title = document.createElement('div');
      title.className = 'dlab-info';
      title.innerHTML = `<b style='color:${r.pass ? '#34d399' : '#fb7185'}'>${r.carId} · ${lt(r.pass ? 'pass' : 'fail')}</b> ${r.quadrants.join(' ')}<br>${lt('mounts')}: ${r.count} · ${r.rim} · ${r.caliper} · ${lt('clean')} ${r.templateClean ? '✓' : '✕'}`;
      add(['', lt('calls'), lt('tris'), lt('geo'), lt('tex')]);
      for (const key of ['stock', 'full', 'delta'] as const) {
        add([key === 'delta' ? 'Δ' : lt(key === 'stock' ? 'kitStock' : 'full'), ...metrics.map(m => r[key][m])]);
      }
      section.append(title, table);
    }
    container.append(section);
  }
}
