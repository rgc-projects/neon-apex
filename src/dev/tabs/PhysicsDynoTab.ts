import * as THREE from 'three';
import { CAR_SPECS } from '../../config/cars';
import { i18n } from '../../i18n/i18n';
import { TrackSpline } from '../../track/TrackSpline';
import { CarSpec, InputState, TrackConfig } from '../../types';
import { CarModel } from '../../vehicle/CarModel';
import { RacerPhysics } from '../../vehicle/CarPhysics';
import { lt } from '../LabI18n';
import { DevHostContext } from '../LabTypes';

type KitPresetId = 'stock' | 'top-speed' | 'grip' | 'drift';

interface TuningMulState {
  cruiseMul: number;
  accelMul: number;
  handlingMul: number;
  driftControlMul: number;
  driftChargeMul: number;
  nitroPowerMul: number;
  nitroCapMul: number;
}

interface DynoCurveResult {
  label: string;
  color: string;
  samplesKmh: number[]; // sampled every 0.1s up to 5.0s (51 pts)
  t100: number | null;
  t200: number | null;
  t300: number | null;
  t300m: number | null;
  v300m: number;
  t400m: number | null;
  v400m: number;
  brake200Dist: number;
  yaw250msDeg: number;
  yaw: number[];
}

const KIT_PRESETS: Record<KitPresetId, TuningMulState> = {
  stock: {
    cruiseMul: 1.0,
    accelMul: 1.0,
    handlingMul: 1.0,
    driftControlMul: 1.0,
    driftChargeMul: 1.0,
    nitroPowerMul: 1.0,
    nitroCapMul: 1.0,
  },
  'top-speed': {
    cruiseMul: 1.03,
    accelMul: 0.94,
    handlingMul: 0.96,
    driftControlMul: 1.0,
    driftChargeMul: 1.0,
    nitroPowerMul: 1.0,
    nitroCapMul: 1.0,
  },
  grip: {
    cruiseMul: 0.975,
    accelMul: 1.0,
    handlingMul: 1.08,
    driftControlMul: 1.0,
    driftChargeMul: 1.0,
    nitroPowerMul: 1.0,
    nitroCapMul: 1.0,
  },
  drift: {
    cruiseMul: 0.985,
    accelMul: 0.98,
    handlingMul: 0.95,
    driftControlMul: 1.12,
    driftChargeMul: 1.0,
    nitroPowerMul: 1.0,
    nitroCapMul: 1.0,
  },
};

let cachedFlatSpline: TrackSpline | null = null;
function getFlatDynoSpline(): TrackSpline {
  if (cachedFlatSpline) return cachedFlatSpline;
  const pts = [];
  // Large 4km flat oval with a ~1.5km arrow-straight launch section
  const R = 360;
  const L = 1200;
  pts.push({ x: 0, y: 0, z: 0 });
  pts.push({ x: 0, y: 0, z: -L * 0.33 });
  pts.push({ x: 0, y: 0, z: -L * 0.66 });
  pts.push({ x: 0, y: 0, z: -L * 0.95 });
  pts.push({ x: 0, y: 0, z: -L });
  pts.push({ x: R * 0.5, y: 0, z: -L - R * 0.7 });
  pts.push({ x: R, y: 0, z: -L });
  pts.push({ x: R, y: 0, z: -L * 0.5 });
  pts.push({ x: R, y: 0, z: 0 });
  pts.push({ x: R * 0.5, y: 0, z: R * 0.7 });

  const cfg: TrackConfig = {
    id: '__dev_dyno_flat__',
    name: lt('dynoFlat', false),
    nameZh: lt('dynoFlat', true),
    theme: 'city',
    difficulty: 'MEDIUM',
    description: '',
    roadWidth: 32,
    maxBankDeg: 0,
    laps: 1,
    skyTopHex: '#000',
    skyMidHex: '#000',
    skyHorizonHex: '#000',
    sunColorHex: '#fff',
    fogColor: 0,
    fogDensity: 0,
    railLeftColor: 0,
    railRightColor: 0,
    accentColorHex: '#00f2ff',
    asphaltTint: '#111',
    points: pts,
    boostPads: [],
    jumpRamps: [],
    tunnelZones: [],
    coneClusters: [],
  };
  cachedFlatSpline = new TrackSpline(cfg);
  return cachedFlatSpline;
}

function makeDummyModel(): CarModel {
  const root = new THREE.Group();
  return {
    root,
    updateVisuals: () => {},
  } as unknown as CarModel;
}

export function runHeadlessDyno(spec: CarSpec, label: string, color: string): DynoCurveResult {
  const spline = getFlatDynoSpline();
  const dt = 1 / 60;
  const zeroIn: InputState = { throttle: false, brake: false, left: false, right: false, drift: false, nitro: false };
  const gasIn: InputState = { ...zeroIn, throttle: true };
  const brakeIn: InputState = { ...zeroIn, brake: true };

  // 1. Acceleration Pull (0 -> 6.5s, 390 ticks @ 60Hz, no nitro, no assist)
  const r = new RacerPhysics({
    id: 'dyno',
    name: 'DYNO',
    spec,
    model: makeDummyModel(),
    isPlayer: true,
    colorHex: color,
    totalLaps: 1,
  });
  r.steeringAssist = 'manual';
  r.speedAssist = false;
  r.placeAtDistance(spline, 500, 0);

  const samplesKmh: number[] = [0];
  let t100: number | null = null;
  let t200: number | null = null;
  let t300: number | null = null;
  let t300m: number | null = null;
  let v300m = 0;
  let t400m: number | null = null;
  let v400m = 0;

  let prevKmh = 0;
  let prevDist = 0;
  let dist = 0;
  for (let tick = 1; tick <= 390; tick++) {
    r.step(dt, gasIn, spline, 1.0);
    const kmh = r.speed * 3.6;
    dist += r.speed * dt;

    if (t100 === null && kmh >= 100) {
      const a = (100 - prevKmh) / Math.max(0.0001, kmh - prevKmh);
      t100 = (tick - 1 + a) * dt;
    }
    if (t200 === null && kmh >= 200) {
      const a = (200 - prevKmh) / Math.max(0.0001, kmh - prevKmh);
      t200 = (tick - 1 + a) * dt;
    }
    if (t300 === null && kmh >= 300) {
      const a = (300 - prevKmh) / Math.max(0.0001, kmh - prevKmh);
      t300 = (tick - 1 + a) * dt;
    }
    if (t300m === null && dist >= 300) {
      const a = (300 - prevDist) / Math.max(0.0001, dist - prevDist);
      t300m = (tick - 1 + a) * dt;
      v300m = prevKmh + a * (kmh - prevKmh);
    }
    if (t400m === null && dist >= 400) {
      const a = (400 - prevDist) / Math.max(0.0001, dist - prevDist);
      t400m = (tick - 1 + a) * dt;
      v400m = prevKmh + a * (kmh - prevKmh);
    }
    if (tick % 6 === 0 && tick <= 360) samplesKmh.push(kmh);
    prevKmh = kmh;
    prevDist = dist;
  }

  // 2. Standard 200 -> 0 Braking Distance (first downward crossing of 0.5 km/h)
  const rb = new RacerPhysics({
    id: 'dyno-b',
    name: 'DYNO-B',
    spec,
    model: makeDummyModel(),
    isPlayer: true,
    colorHex: color,
    totalLaps: 1,
  });
  rb.steeringAssist = 'manual';
  rb.speedAssist = false;
  rb.placeAtDistance(spline, 500, 0);
  for (let i = 0; i < 60; i++) {
    rb.speed = 200 / 3.6;
    rb.step(dt, zeroIn, spline, 1);
  }
  rb.speed = 200 / 3.6;
  let brakeDist = 0;
  let prevB = rb.speed;
  for (let tick = 1; tick <= 300; tick++) {
    rb.step(dt, brakeIn, spline, 1.0);
    const cur = rb.speed;
    if (cur <= 0.5 / 3.6) {
      const a = (prevB - 0.5 / 3.6) / Math.max(0.0001, prevB - cur);
      brakeDist += ((prevB + 0.5 / 3.6) * 0.5) * (a * dt);
      break;
    }
    brakeDist += ((prevB + cur) * 0.5) * dt;
    prevB = cur;
  }

  // 3. 0.25s Turn-In Yaw Response at 60 m/s
  const yaw = [-1, 0, 1].map(side => {
    const steerIn = { ...gasIn, left: side < 0, right: side > 0 };
    const rs = new RacerPhysics({
      id: 'dyno-s', name: 'DYNO-S', spec, model: makeDummyModel(),
      isPlayer: true, colorHex: color, totalLaps: 1,
    });
    rs.steeringAssist = 'manual';
    rs.speedAssist = false;
    rs.placeAtDistance(spline, 500, 0);
    rs.speed = 60;
    for (let tick = 0; tick < 15; tick++) rs.step(dt, steerIn, spline, 1.0);
    return rs.yawOffset * 180 / Math.PI;
  });
  const yaw250msDeg = Math.abs(yaw[2]);

  return {
    label,
    color,
    samplesKmh,
    t100,
    t200,
    t300,
    t300m,
    v300m,
    t400m,
    v400m,
    brake200Dist: brakeDist,
    yaw250msDeg,
    yaw,
  };
}

export class PhysicsDynoTab {
  private kit: KitPresetId = 'stock';
  private mul: TuningMulState = { ...KIT_PRESETS.stock };
  private mode: 'compare' | '5car' = 'compare';
  private stockResult: DynoCurveResult | null = null;
  private tunedResult: DynoCurveResult | null = null;
  private fiveCarResults: DynoCurveResult[] = [];
  private lastCarId = '';

  constructor(
    private readonly host: DevHostContext,
    private readonly onStartLiveDrive: (patch: Partial<CarSpec>, summaryLabel: string) => void
  ) {}

  private buildPatchedSpec(base: CarSpec): CarSpec {
    return {
      ...base,
      cruiseMaxSpeed: base.maxSpeed * this.mul.cruiseMul,
      acceleration: base.acceleration * this.mul.accelMul,
      handling: base.handling * this.mul.handlingMul,
      driftControl: base.driftControl * this.mul.driftControlMul,
      driftChargeRate: base.driftChargeRate * this.mul.driftChargeMul,
      nitroPower: base.nitroPower * this.mul.nitroPowerMul,
      nitroCapacity: base.nitroCapacity * this.mul.nitroCapMul,
    };
  }

  private runCompare(): void {
    const base = CAR_SPECS[this.host.getSelectedCarIndex()] ?? CAR_SPECS[0];
    this.lastCarId = base.id;
    this.mode = 'compare';
    this.stockResult = runHeadlessDyno(base, lt('kitStock'), '#94a3b8');
    this.tunedResult = runHeadlessDyno(
      this.buildPatchedSpec(base),
      lt('tuned'),
      '#00f2ff'
    );
  }

  private run5CarShootout(): void {
    this.mode = '5car';
    const colors = ['#f43f5e', '#38bdf8', '#facc15', '#c084fc', '#34d399'];
    this.fiveCarResults = CAR_SPECS.map((c, idx) =>
      runHeadlessDyno(this.buildPatchedSpec(c), c.name, colors[idx % colors.length])
    );
  }

  public render(container: HTMLElement): void {
    const base = CAR_SPECS[this.host.getSelectedCarIndex()] ?? CAR_SPECS[0];
    if (!this.stockResult || this.lastCarId !== base.id) {
      this.runCompare();
    }
    container.innerHTML = '';

    // 1. 4 Horizontal Tuning Presets
    const secKit = this.makeSection(`${lt('secTuningPresets')} · ${base.name}`);
    const kitGrid = document.createElement('div');
    kitGrid.className = 'dlab-grid-4';
    const kits: [KitPresetId, string][] = [
      ['stock', lt('kitStock')],
      ['top-speed', lt('kitTopSpeed')],
      ['grip', lt('kitGrip')],
      ['drift', lt('kitDrift')],
    ];
    for (const [id, label] of kits) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `dlab-btn ${this.kit === id ? 'active' : ''}`;
      b.textContent = label;
      b.addEventListener('click', () => {
        this.kit = id;
        this.mul = { ...KIT_PRESETS[id] };
        this.runCompare();
        this.render(container);
      });
      kitGrid.appendChild(b);
    }
    secKit.appendChild(kitGrid);
    container.appendChild(secKit);

    // 2. 7 Live Physics Multipliers
    const secSl = this.makeSection(lt('secPhysSliders'));
    const sliders: [string, keyof TuningMulState, number, number][] = [
      [lt('lblCruiseMul'), 'cruiseMul', 0.85, 1.15],
      [lt('lblAccelMul'), 'accelMul', 0.8, 1.25],
      [lt('lblHandleMul'), 'handlingMul', 0.8, 1.25],
      [lt('lblDriftCtrl'), 'driftControlMul', 0.8, 1.3],
      [lt('lblDriftCharge'), 'driftChargeMul', 0.75, 1.4],
      [lt('lblNitroPow'), 'nitroPowerMul', 0.8, 1.3],
      [lt('lblNitroCap'), 'nitroCapMul', 0.75, 1.4],
    ];
    for (const [lbl, key, min, max] of sliders) {
      secSl.appendChild(
        this.makeSlider(lbl, this.mul[key], min, max, 0.005, (v) => {
          this.mul[key] = v;
        })
      );
    }
    container.appendChild(secSl);

    // 3. 60Hz Virtual Dyno Canvas & Numerical Delta Table
    const secDyno = this.makeSection(lt('secDynoChart'));
    const runRow = document.createElement('div');
    runRow.className = 'dlab-grid-2';
    const b1 = document.createElement('button');
    b1.type = 'button';
    b1.className = `dlab-btn ${this.mode === 'compare' ? 'active' : ''}`;
    b1.textContent = lt('btnRunDyno');
    b1.addEventListener('click', () => {
      this.runCompare();
      this.render(container);
    });
    const b2 = document.createElement('button');
    b2.type = 'button';
    b2.className = `dlab-btn ${this.mode === '5car' ? 'active' : ''}`;
    b2.textContent = lt('btnRun5Car');
    b2.addEventListener('click', () => {
      this.run5CarShootout();
      this.render(container);
    });
    runRow.append(b1, b2);
    secDyno.appendChild(runRow);

    const canvas = document.createElement('canvas');
    canvas.className = 'dlab-chart-canvas';
    canvas.width = 660;
    canvas.height = 260;
    secDyno.appendChild(canvas);
    this.drawDynoChart(canvas);

    const table = document.createElement('div');
    table.className = 'dlab-table';
    if (this.mode === 'compare' && this.stockResult && this.tunedResult) {
      const s = this.stockResult;
      const t = this.tunedResult;
      const fmtDelta = (val: number | null, ref: number | null, lowerBetter: boolean, unit: string) => {
        if (val === null || ref === null) return '—';
        const d = val - ref;
        const abs = Math.abs(d);
        if (abs < 0.002) return `<span style="color:#94a3b8">±0.00</span>`;
        const good = lowerBetter ? d < 0 : d > 0;
        const col = good ? '#34d399' : '#fb7185';
        return `<span style="color:${col}">${d > 0 ? '+' : ''}${d.toFixed(unit === 's' ? 3 : 1)}${unit}</span>`;
      };
      const rows: [string, string, string][] = [
        ['0–100 km/h', `${t.t100?.toFixed(3) ?? '—'}s`, fmtDelta(t.t100, s.t100, true, 's')],
        ['0–200 km/h', `${t.t200?.toFixed(3) ?? '—'}s`, fmtDelta(t.t200, s.t200, true, 's')],
        ['0–300 km/h', `${t.t300?.toFixed(3) ?? '—'}s`, fmtDelta(t.t300, s.t300, true, 's')],
        [`300m · ${lt('trap')}`, `${t.t300m?.toFixed(3) ?? '—'}s · ${t.v300m.toFixed(1)}`, fmtDelta(t.v300m, s.v300m, false, '')],
        [`400m · ${lt('trap')}`, `${t.t400m?.toFixed(3) ?? '—'}s · ${t.v400m.toFixed(1)}`, fmtDelta(t.v400m, s.v400m, false, '')],
        [lt('braking'), `${t.brake200Dist.toFixed(2)}m`, fmtDelta(t.brake200Dist, s.brake200Dist, true, 'm')],
        [lt('turnIn'), t.yaw.map(v => v.toFixed(2) + '°').join(' · '), fmtDelta(t.yaw250msDeg, s.yaw250msDeg, false, '°')],
      ];
      table.innerHTML = rows
        .map(([k, v, d]) => `<div class="dlab-trow"><span>${k}</span><span><b>${v}</b></span><span>${d}</span></div>`)
        .join('');
    } else if (this.mode === '5car') {
      table.innerHTML = this.fiveCarResults
        .map(
          (r) =>
            `<div class="dlab-trow"><span style="color:${r.color}">● ${r.label}</span><span>0-200: <b>${r.t200?.toFixed(3) ?? '—'}s</b></span><span>300m: ${r.v300m.toFixed(0)}km/h</span></div>`
        )
        .join('');
    }
    secDyno.appendChild(table);
    const baseline = document.createElement('div');
    baseline.className = 'dlab-info';
    baseline.textContent = lt('baseline');
    secDyno.appendChild(baseline);

    // 4. One-Click Live Test Drive with GG Telemetry HUD!
    const driveBtn = document.createElement('button');
    driveBtn.type = 'button';
    driveBtn.className = 'dlab-btn accent';
    driveBtn.style.padding = '9px 10px';
    driveBtn.textContent = lt('btnDriveLive');
    driveBtn.addEventListener('click', () => {
      const patched = this.buildPatchedSpec(base);
      const label = `${base.name} · ${kits.find(([id]) => id === this.kit)?.[1]} · ${lt('lblCruiseMul')} ${Math.round(this.mul.cruiseMul * 100)}%`;
      this.onStartLiveDrive(patched, label);
    });
    secDyno.appendChild(driveBtn);
    container.appendChild(secDyno);
  }

  private drawDynoChart(canvas: HTMLCanvasElement): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const W = canvas.width;
    const H = canvas.height;
    const padL = 52;
    const padR = 16;
    const padT = 22;
    const padB = 28;
    const cw = W - padL - padR;
    const ch = H - padT - padB;

    ctx.fillStyle = '#050914';
    ctx.fillRect(0, 0, W, H);

    // Gridlines (0..420 km/h, 0..5s)
    ctx.strokeStyle = 'rgba(148,163,184,0.16)';
    ctx.lineWidth = 1;
    ctx.font = '600 18px ui-monospace, Consolas, monospace';
    ctx.fillStyle = '#64748b';
    for (let spd = 0; spd <= 400; spd += 100) {
      const y = padT + ch - (spd / 420) * ch;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(W - padR, y);
      ctx.stroke();
      ctx.fillText(String(spd), 6, y + 6);
    }
    for (let sec = 0; sec <= 6; sec++) {
      const x = padL + (sec / 6) * cw;
      ctx.beginPath();
      ctx.moveTo(x, padT);
      ctx.lineTo(x, padT + ch);
      ctx.stroke();
      ctx.fillText(`${sec}s`, x - 8, H - 6);
    }

    const drawCurve = (res: DynoCurveResult, dashed: boolean) => {
      ctx.save();
      ctx.strokeStyle = res.color;
      ctx.lineWidth = dashed ? 2.2 : 3.2;
      if (dashed) ctx.setLineDash([8, 6]);
      ctx.beginPath();
      const denom = Math.max(1, res.samplesKmh.length - 1);
      res.samplesKmh.forEach((kmh, i) => {
        const x = padL + (i / denom) * cw;
        const y = padT + ch - (Math.min(420, kmh) / 420) * ch;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
      ctx.restore();
    };

    if (this.mode === 'compare' && this.stockResult && this.tunedResult) {
      drawCurve(this.stockResult, true);
      drawCurve(this.tunedResult, false);
      ctx.fillStyle = '#94a3b8';
      ctx.fillText(`--- ${lt('kitStock')}`, padL + 10, padT + 18);
      ctx.fillStyle = '#00f2ff';
      ctx.fillText(`─── ${lt('tuned')}`, padL + 180, padT + 18);
    } else {
      this.fiveCarResults.forEach((r) => drawCurve(r, false));
    }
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
    v.textContent = `×${val.toFixed(3)}`;
    inp.addEventListener('input', () => {
      const n = Number(inp.value);
      v.textContent = `×${n.toFixed(3)}`;
      onChange(n);
    });
    row.append(l, inp, v);
    return row;
  }
}
