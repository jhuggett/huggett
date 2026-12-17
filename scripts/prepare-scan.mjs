// Prepare a raw photogrammetry .glb for the web.
//   node scripts/prepare-scan.mjs <in.glb> <out.glb> [--simplify 0.5] [--length 85]
//
// - Removes floating debris (disconnected bits under 1% of the mesh).
// - Centres the object and turns it to face the camera: longest side upright,
//   thinnest side towards the viewer, scanned face forward. This gives
//   model-viewer a sensible pivot and framing.
// - --length <mm> scales the longest side to real size (scans come out in
//   arbitrary units; this is what "View in your space" uses).
// - Keeps the full mesh unless --simplify <ratio> is given.
// - Adds smooth normals when the scan has none (RealityScan exports don't), so
//   it renders smooth instead of faceted.
// - Resizes textures to 2048px WebP.
// - Meshopt-compresses geometry (typically ~5x smaller; model-viewer decodes it).
// - If the .glb points at an external texture that isn't there, drops it and
//   falls back to vertex colours, with a warning.
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { weld, dedup, prune, simplify, textureCompress, meshopt } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

const args = process.argv.slice(2);
const flag = (name) => (args.includes(name) ? Number(args[args.indexOf(name) + 1]) : undefined);
const [input, output] = args.filter((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'));
const ratio = flag('--simplify') ?? 1;
const lengthMm = flag('--length');
if (!input || !output) {
  console.error('usage: node scripts/prepare-scan.mjs <in.glb> <out.glb> [--simplify 0.5] [--length <mm>]');
  process.exit(1);
}

await Promise.all([MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });

const doc = await io.readBinary(withoutMissingImages(input));

await doc.transform(weld(), dedup(), prune());
removeDebris(doc);
if (ratio < 1) await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio, error: 0.0001 }));
orient(doc, lengthMm);
addSmoothNormals(doc);
await doc.transform(
  textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [2048, 2048] }),
  prune(),
  meshopt({ encoder: MeshoptEncoder, level: 'high' }),
);

await io.write(output, doc);
const tris = doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives())
  .reduce((n, p) => n + (p.getIndices()?.getCount() ?? 0) / 3, 0);
console.log(`${output}: ${tris.toLocaleString()} triangles, ${(readFileSync(output).length / 1e6).toFixed(1)} MB`);

/** Return the GLB bytes, minus any external image references whose files are missing. */
function withoutMissingImages(path) {
  const glb = readFileSync(path);
  const jsonLength = glb.readUInt32LE(12);
  const json = JSON.parse(glb.subarray(20, 20 + jsonLength).toString());
  const missing = (json.images ?? []).filter((img) => img.uri && !img.uri.startsWith('data:') && !existsSync(resolve(dirname(path), decodeURIComponent(img.uri))));
  if (missing.length === 0) return glb;

  console.warn(`warning: missing texture ${missing.map((m) => m.uri).join(', ')} — using vertex colours instead.`);
  console.warn('         Re-export with textures embedded, or put the image next to the .glb, for full detail.');
  delete json.images; delete json.textures; delete json.samplers;
  for (const m of json.materials ?? []) {
    const pbr = (m.pbrMetallicRoughness ??= {});
    for (const k of Object.keys(pbr)) if (k.endsWith('Texture')) delete pbr[k];
    for (const k of ['normalTexture', 'occlusionTexture', 'emissiveTexture']) delete m[k];
    pbr.baseColorFactor = [1, 1, 1, 1];
    pbr.metallicFactor = 0;
    pbr.roughnessFactor ??= 0.85;
  }
  let jsonBuf = Buffer.from(JSON.stringify(json));
  jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc((4 - (jsonBuf.length % 4)) % 4, 0x20)]);
  const rest = glb.subarray(20 + jsonLength);
  const header = Buffer.alloc(20);
  header.write('glTF', 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(20 + jsonBuf.length + rest.length, 8);
  header.writeUInt32LE(jsonBuf.length, 12);
  header.writeUInt32LE(0x4e4f534a, 16);
  return new Uint8Array(Buffer.concat([header, jsonBuf, rest]));
}

/** Area-weighted vertex normals for primitives that don't have any. */
function addSmoothNormals(doc) {
  const buffer = doc.getRoot().listBuffers()[0];
  for (const mesh of doc.getRoot().listMeshes()) for (const prim of mesh.listPrimitives()) {
    if (prim.getAttribute('NORMAL') || !prim.getIndices()) continue;
    const pos = prim.getAttribute('POSITION').getArray();
    const idx = prim.getIndices().getArray();
    const n = new Float32Array(pos.length);
    for (let i = 0; i < idx.length; i += 3) {
      const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3;
      const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
      const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      for (const k of [a, b, c]) { n[k] += nx; n[k + 1] += ny; n[k + 2] += nz; }
    }
    for (let i = 0; i < n.length; i += 3) {
      const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1;
      n[i] /= l; n[i + 1] /= l; n[i + 2] /= l;
    }
    prim.setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(n).setBuffer(buffer));
  }
}

/** Drop connected pieces smaller than 1% of the triangles, then compact the vertices. */
function removeDebris(doc) {
  for (const mesh of doc.getRoot().listMeshes()) for (const prim of mesh.listPrimitives()) {
    const indices = prim.getIndices();
    if (!indices) continue;
    const idx = indices.getArray();
    const vertexCount = prim.getAttribute('POSITION').getCount();
    const parent = new Uint32Array(vertexCount).map((_, i) => i);
    const find = (x) => { while (parent[x] !== x) x = parent[x] = parent[parent[x]]; return x; };
    // Vertices are split along texture seams, so join anything sharing a position
    // first — otherwise every UV chart looks like a separate piece.
    const pos = prim.getAttribute('POSITION').getArray();
    const seen = new Map();
    for (let v = 0; v < vertexCount; v++) {
      const key = `${pos[v * 3].toFixed(5)},${pos[v * 3 + 1].toFixed(5)},${pos[v * 3 + 2].toFixed(5)}`;
      const other = seen.get(key);
      if (other === undefined) seen.set(key, v); else parent[find(v)] = find(other);
    }
    for (let i = 0; i < idx.length; i += 3) {
      const a = find(idx[i]), b = find(idx[i + 1]), c = find(idx[i + 2]);
      parent[b] = a; parent[find(c)] = a;
    }
    const tris = new Map();
    for (let i = 0; i < idx.length; i += 3) { const r = find(idx[i]); tris.set(r, (tris.get(r) ?? 0) + 1); }
    const min = (idx.length / 3) * 0.01;
    const kept = [];
    for (let i = 0; i < idx.length; i += 3) if (tris.get(find(idx[i])) >= min) kept.push(idx[i], idx[i + 1], idx[i + 2]);
    const dropped = idx.length / 3 - kept.length / 3;
    if (dropped) console.log(`removed ${dropped.toLocaleString()} triangles of debris (${[...tris.values()].filter((t) => t < min).length} pieces)`);

    // Compact: renumber the vertices still in use so bounds ignore the debris.
    const remap = new Int32Array(vertexCount).fill(-1);
    let next = 0;
    const newIdx = new Uint32Array(kept.length);
    kept.forEach((v, i) => { if (remap[v] < 0) remap[v] = next++; newIdx[i] = remap[v]; });
    for (const semantic of prim.listSemantics()) {
      const acc = prim.getAttribute(semantic);
      const size = acc.getElementSize(), src = acc.getArray();
      const dst = new src.constructor(next * size);
      for (let v = 0; v < vertexCount; v++) if (remap[v] >= 0) for (let k = 0; k < size; k++) dst[remap[v] * size + k] = src[v * size + k];
      acc.setArray(dst);
    }
    indices.setArray(newIdx);
  }
}

/**
 * Centre on the surface's area-weighted centroid and rotate onto its principal
 * axes: longest -> Y (up), middle -> X, thinnest -> Z (towards the camera),
 * flipped so the scanned surface faces +Z. Optionally scale to real size.
 */
function orient(doc, lengthMm) {
  const prims = doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives()).filter((p) => p.getIndices());
  let area = 0; const c = [0, 0, 0]; const nSum = [0, 0, 0];
  const faces = [];
  for (const prim of prims) {
    const pos = prim.getAttribute('POSITION').getArray(), idx = prim.getIndices().getArray();
    for (let i = 0; i < idx.length; i += 3) {
      const a = idx[i] * 3, b = idx[i + 1] * 3, cc = idx[i + 2] * 3;
      const u = [0, 1, 2].map((k) => pos[b + k] - pos[a + k]), v = [0, 1, 2].map((k) => pos[cc + k] - pos[a + k]);
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const w = Math.hypot(...n) / 2;
      const m = [0, 1, 2].map((k) => (pos[a + k] + pos[b + k] + pos[cc + k]) / 3);
      faces.push(m, w);
      area += w;
      for (let k = 0; k < 3; k++) { c[k] += m[k] * w; nSum[k] += n[k] / 2; }
    }
  }
  for (let k = 0; k < 3; k++) c[k] /= area;
  const cov = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (let f = 0; f < faces.length; f += 2) {
    const d = faces[f].map((x, k) => x - c[k]), w = faces[f + 1];
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) cov[i][j] += w * d[i] * d[j];
  }
  const { values, vectors } = jacobiEigen(cov);
  const order = [0, 1, 2].sort((a, b) => values[b] - values[a]); // largest first
  let up = vectors[order[0]], side = vectors[order[1]], front = vectors[order[2]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  if (dot(front, nSum) < 0) front = front.map((x) => -x); // scanned face towards the camera
  side = cross(up, front); // right-handed: X = Y × Z

  // Rotate, then measure to scale and re-centre on the bounding box.
  const rotated = prims.map((prim) => {
    const pos = prim.getAttribute('POSITION').getArray();
    for (let i = 0; i < pos.length; i += 3) {
      const d = [pos[i] - c[0], pos[i + 1] - c[1], pos[i + 2] - c[2]];
      pos[i] = dot(d, side); pos[i + 1] = dot(d, up); pos[i + 2] = dot(d, front);
    }
    return pos;
  });
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const pos of rotated) for (let i = 0; i < pos.length; i += 3) for (let k = 0; k < 3; k++) {
    lo[k] = Math.min(lo[k], pos[i + k]); hi[k] = Math.max(hi[k], pos[i + k]);
  }
  const longest = Math.max(...hi.map((h, k) => h - lo[k]));
  const scale = lengthMm ? lengthMm / 1000 / longest : 1;
  const mid = hi.map((h, k) => (h + lo[k]) / 2);
  for (const [i, prim] of prims.entries()) {
    const pos = rotated[i];
    for (let j = 0; j < pos.length; j += 3) for (let k = 0; k < 3; k++) pos[j + k] = (pos[j + k] - mid[k]) * scale;
    prim.getAttribute('POSITION').setArray(pos);
  }
  for (const node of doc.getRoot().listNodes()) node.setTranslation([0, 0, 0]).setRotation([0, 0, 0, 1]).setScale([1, 1, 1]);
  if (!lengthMm && longest > 1) console.warn(`note: longest side is ${longest.toFixed(2)} units — pass --length <mm> so AR shows it at real size.`);
}

/** Eigen-decomposition of a symmetric 3x3 matrix (cyclic Jacobi). */
function jacobiEigen(m) {
  const a = m.map((r) => [...r]);
  const v = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let sweep = 0; sweep < 50; sweep++) {
    for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) {
      if (Math.abs(a[p][q]) < 1e-15) continue;
      const theta = (a[q][q] - a[p][p]) / (2 * a[p][q]);
      const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
      const cs = 1 / Math.sqrt(t * t + 1), sn = t * cs;
      for (let k = 0; k < 3; k++) {
        const akp = a[k][p], akq = a[k][q];
        a[k][p] = cs * akp - sn * akq; a[k][q] = sn * akp + cs * akq;
      }
      for (let k = 0; k < 3; k++) {
        const apk = a[p][k], aqk = a[q][k];
        a[p][k] = cs * apk - sn * aqk; a[q][k] = sn * apk + cs * aqk;
      }
      for (let k = 0; k < 3; k++) {
        const vkp = v[k][p], vkq = v[k][q];
        v[k][p] = cs * vkp - sn * vkq; v[k][q] = sn * vkp + cs * vkq;
      }
    }
  }
  return { values: [a[0][0], a[1][1], a[2][2]], vectors: [0, 1, 2].map((j) => [v[0][j], v[1][j], v[2][j]]) };
}
