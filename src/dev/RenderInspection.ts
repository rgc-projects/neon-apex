import * as THREE from 'three';
import { CAR_SPECS } from '../config/cars';
import { cosmeticManager } from '../progression/CosmeticManager';
import { createDefaultLoadout, SpoilerId } from '../progression/VehicleVisualLoadout';
import { supercarAssets } from '../vehicle/SupercarLoader';
import { auditMounts } from './MountAudit';
import { downloadJson } from './LabSession';
import { lt } from './LabI18n';
import type { DevHostContext } from './LabTypes';

const metrics = ['calls', 'triangles', 'geometries', 'textures'] as const;
type Budget = Record<typeof metrics[number], number>;
type Row = ReturnType<typeof auditMounts> & { stock: Budget; full: Budget; delta: Budget };
type Job = 'single' | 'fleet' | 'btnStress100' | 'btnStressCar25' | 'btnAuditAll15';

export class RenderInspection {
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
    const orig = h.getPreview()!;
    const baseline = orig.inspection.spoilerId();
    const pool = ['gt-carbon', 'aero-fin', 'stock'] as const;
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
          const mounts = auditMounts(car, template);
          car.applyVisualLoadout(createDefaultLoadout(), cosmeticManager.getPackById('stock'));
          const stock = await frame();
          car.setSpoiler('gt-carbon');
          car.setUnderglow(0x00f2ff);
          const full = await frame();
          const delta = { ...full };
          for (const k of metrics) delta[k] -= stock[k];
          this.rows.push({ ...mounts, stock, full, delta, pass: mounts.pass && delta.calls <= 4 });
        }
        this.status = () => '';
      } else {
        let releases = 0, expected = 0, checked = 0;
        const watch = (node: THREE.Object3D) => {
          const seen = new Set<THREE.BufferGeometry>();
          node.traverse(o => {
            if (!(o instanceof THREE.Mesh) || seen.has(o.geometry)) return;
            seen.add(o.geometry);
            expected++;
            o.geometry.addEventListener('dispose', () => releases++);
          });
        };
        const swap = async (id: SpoilerId) => {
          const car = h.getPreview()!;
          if (car.inspection.spoilerId() !== id) watch(car.inspection.spoiler);
          car.setSpoiler(id);
          await frame();
          if (car.inspection.spoilerId() !== id) throw new Error('Swap failed');
        };
        if (job !== 'btnStress100') for (const i of CAR_SPECS.keys()) await select(i);
        await select(index);
        await swap(baseline);
        const before = await frame();
        if (job === 'btnStress100') {
          for (let i = 0; i < 100; i++) {
            const next = (pool.indexOf(h.getPreview()!.inspection.spoilerId()) + 1) % pool.length;
            await swap(pool[next]);
            checked++;
          }
        } else {
          const count = job === 'btnStressCar25' ? 25 : 5;
          for (let i = 0; i < count; i++) {
            watch(h.getPreview()!.inspection.spoiler);
            await select(i % CAR_SPECS.length);
            if (job === 'btnAuditAll15') for (const sp of pool) { await swap(sp); checked++; }
            else checked++;
          }
          await select(index);
        }
        await swap(baseline);
        const after = await frame();
        const dg = after.geometries - before.geometries, dt = after.textures - before.textures;
        const ok = expected > 0 && releases === expected && dg <= 0 && dt <= 0;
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
    section.innerHTML = `<div class='dlab-sec-title'>${lt('audit')} · Δ${lt('calls')} ≤ +4</div>`;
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
    for (const id of ['single', 'fleet', 'btnStress100', 'btnStressCar25', 'btnAuditAll15'] as const) {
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
