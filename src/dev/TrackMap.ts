import type { RaceRouteDef } from '../types';
import type { TrackSpline } from '../track/TrackSpline';

/** The camera and both maps pick the same sample, including on long circuits. */
export function nearestTrackT(spline: TrackSpline, x: number, z: number): number {
  let best = Infinity;
  let t = 0;
  for (const sample of spline.samples) {
    const dx = sample.pos.x - x;
    const dz = sample.pos.z - z;
    const d = dx * dx + dz * dz;
    if (d < best) {
      best = d;
      t = sample.t;
    }
  }
  return t;
}

export function wrapTrackT(t: number): number {
  return t - Math.floor(t);
}

/** Invert HUD.drawMinimap's square normalization and 16px canvas padding. */
export function pickHudTrackT(spline: TrackSpline, canvas: HTMLCanvasElement, e: MouseEvent, route: RaceRouteDef): number {
  const { minX, minZ, maxX, maxZ } = route.kind === 'sector'
    ? spline.getSectorMinimapOutline(route.startT, route.endT) : spline.getMinimapOutline(6);
  const span = Math.max(1, maxX - minX, maxZ - minZ);
  const rect = canvas.getBoundingClientRect();
  const x = (e.clientX - rect.left) * canvas.width / rect.width;
  const y = (e.clientY - rect.top) * canvas.height / rect.height;
  return nearestTrackT(spline,
    (minX + maxX) / 2 + (x - canvas.width / 2) * span / (canvas.width - 32),
    (minZ + maxZ) / 2 + (y - canvas.height / 2) * span / (canvas.height - 32));
}

export function inspectorMap(spline: TrackSpline, canvas: HTMLCanvasElement, seek: (t: number) => void) {
  const { width, height } = canvas;
  const { minX, minZ, maxX, maxZ } = spline.getMinimapOutline();
  const scale = Math.min((width - 48) / Math.max(1, maxX - minX), (height - 48) / Math.max(1, maxZ - minZ));
  const ox = (width - scale * (minX + maxX)) / 2;
  const oy = (height - scale * (minZ + maxZ)) / 2;
  const path = new Path2D();
  const stride = Math.max(1, Math.floor(spline.sampleCount / 1200));
  for (let i = 0; i < spline.sampleCount; i += stride) {
    const { pos } = spline.samples[i];
    path.lineTo(ox + pos.x * scale, oy + pos.z * scale);
  }
  path.closePath();

  const pick = (e: PointerEvent) => {
    const rect = canvas.getBoundingClientRect();
    const x = (e.clientX - rect.left) * width / rect.width;
    const y = (e.clientY - rect.top) * height / rect.height;
    seek(nearestTrackT(spline, (x - ox) / scale, (y - oy) / scale));
  };
  canvas.onpointerdown = e => {
    if (!e.isPrimary || e.button !== 0) return;
    canvas.setPointerCapture(e.pointerId);
    pick(e);
  };
  canvas.onpointermove = e => { if (canvas.hasPointerCapture(e.pointerId)) pick(e); };
  canvas.onpointerup = canvas.onpointercancel = e => {
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
  };

  const ctx = canvas.getContext('2d')!;
  return (pos: { x: number; z: number }) => {
    ctx.fillStyle = '#050914';
    ctx.fillRect(0, 0, width, height);
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.24)';
    ctx.lineWidth = 10;
    ctx.stroke(path);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 3.2;
    ctx.stroke(path);
    ctx.beginPath();
    ctx.arc(ox + pos.x * scale, oy + pos.z * scale, 9, 0, 2 * Math.PI);
    ctx.fillStyle = '#f43f5e';
    ctx.fill();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2.5;
    ctx.stroke();
  };
}
