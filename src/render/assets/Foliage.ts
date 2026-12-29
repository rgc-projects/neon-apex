import * as THREE from 'three';

// Both bundled WebP atlases lost alpha during compression. Recover the tree's
// black matte and trace the shrub atlas's padded leaves in texture space once.
// The resulting map is shared by the colour and directional shadow passes.
export function restoreCutout(map: THREE.Texture, shrub: boolean): void {
  const image = map.image as HTMLImageElement | ImageBitmap;
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(image, 0, 0);
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const data = pixels.data;
  if (shrub) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.scale(canvas.width / 512, canvas.height / 512);
    ctx.fillStyle = '#fff';
    // Stem, tip and half width in the shrub_04 UV atlas.
    for (const [x, y, tx, ty, w] of [
      [69,163,109,51,15], [294,165,279,39,18], [80,297,90,214,9], [80,297,133,259,12],
      [261,322,239,209,24], [343,298,317,197,17], [29,484,68,371,16], [154,467,145,329,22],
      [231,474,215,359,25], [312,449,293,350,20], [219,173,204,127,5],
    ]) {
      const len = Math.hypot(tx - x, ty - y);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.atan2(ty - y, tx - x));
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.bezierCurveTo(len * 0.42, -w, len * 0.62, -w * 1.6, len, 0);
      ctx.bezierCurveTo(len * 0.62, w * 1.6, len * 0.42, w, 0, 0);
      ctx.fill();
      ctx.restore();
    }
    ctx.fillRect(394, 0, 56, 512);
    const mask = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    for (let i = 3; i < data.length; i += 4) data[i] = Math.min(mask[i], data[i]);
  } else {
    for (let i = 0; i < data.length; i += 4) {
      data[i + 3] = Math.min(data[i + 3], Math.max(0, (data[i + 1] - 8) * 12));
    }
  }
  ctx.putImageData(pixels, 0, 0);
  map.image = canvas;
  map.needsUpdate = true;
  if ('close' in image) image.close();
}

// Decimation retained only a sparse sampling of the original canopy. Enlarge
// disconnected leaf cards around their own centres without adding triangles.
export function widenLeafCards(geo: THREE.BufferGeometry, shrub: boolean): void {
  const index = geo.index!;
  const p = geo.getAttribute('position');
  const parent = new Int32Array(p.count);
  for (let i = 0; i < p.count; i++) parent[i] = i;
  function root(i: number): number {
    while (i !== parent[i]) i = parent[i];
    return i;
  }
  for (let i = 0; i < index.count; i += 3) {
    const a = root(index.getX(i));
    parent[root(index.getX(i + 1))] = a;
    parent[root(index.getX(i + 2))] = a;
  }
  const centers = new Float32Array(p.count * 4);
  for (let i = 0; i < p.count; i++) {
    const j = root(i) * 4;
    centers[j] += p.getX(i);
    centers[j + 1] += p.getY(i);
    centers[j + 2] += p.getZ(i);
    centers[j + 3]++;
  }
  const center = new THREE.Vector3(), v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    const j = root(i) * 4;
    center.fromArray(centers, j).divideScalar(centers[j + 3]);
    // Leave connected woody stems intact. Limit the growth of large cards.
    if (shrub && centers[j + 3] > 24) continue;
    v.fromBufferAttribute(p, i).sub(center).multiplyScalar(shrub ? 2.15 : 5.4)
      .clampLength(0, shrub ? 0.23 : 0.065).add(center);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeBoundingBox();
}
