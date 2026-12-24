import * as T from 'three';
import { MToonMaterial } from '@pixiv/three-vrm';
import { palette } from './materials.js';
import type { Edge } from './reference.js';

export type Segment = { start: number; end: number; visibility: 'visible' | 'occluded' | 'unknown' };
export type Evidence = {
  min: number;
  max: number;
  depth?: ImageData;
  parts?: ImageData;
  exclusions: T.Box2[];
  instances?: T.Box3[];
};

// Canvas copies use the same top-left origin as the projected joints and exported PNGs.
export function capturePass(ctx: CanvasRenderingContext2D, source: HTMLCanvasElement) {
  ctx.drawImage(source, 0, 0);
  return ctx.getImageData(0, 0, source.width, source.height);
}

function unbounded(box: T.Box2) {
  box.min.set(-Infinity, -Infinity);
  box.max.set(Infinity, Infinity);
  return box;
}

export function meshExclusion(mesh: T.Mesh) {
  const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  let box: T.Box2 | undefined;
  for (const source of materials) {
    if (!source.visible) continue;
    const m = source as T.Material & Partial<T.MeshPhysicalMaterial> & { isOutline?: boolean };
    // MToon also installs a compile hook on ordinary, non-expanded surfaces.
    const customHook = m.onBeforeCompile !== T.Material.prototype.onBeforeCompile;
    if (m.isOutline || m.displacementMap || (customHook && !(source instanceof MToonMaterial)))
      return unbounded(new T.Box2());
    if (
      m.transparent || m.opacity < 1 || m.alphaTest || m.alphaMap || m.alphaHash || m.transmission ||
      !(source instanceof T.MeshStandardMaterial || source instanceof T.MeshBasicMaterial)
    ) {
      box ??= new T.Box2();
      if (mesh instanceof T.InstancedMesh) return unbounded(box);
    }
  }
  return box;
}

// The legacy depth range uses base vertices, while WebGL applies instance transforms.
// Keep the projected pixel bounds and camera distances together for saturation checks.
export function instanceBounds(
  mesh: T.InstancedMesh,
  modelView: T.Matrix4,
  camera: T.PerspectiveCamera,
  w: number,
  h: number,
) {
  if (!mesh.boundingBox) mesh.computeBoundingBox();
  const bounds = mesh.boundingBox!.clone().applyMatrix4(modelView);
  const near = -bounds.max.z, far = -bounds.min.z;
  if (near < camera.near) {
    bounds.min.set(0, 0, near);
    bounds.max.set(w - 1, h - 1, far);
  } else {
    bounds.applyMatrix4(camera.projectionMatrix);
    const top = Math.floor(((1 - bounds.max.y) * h) / 2);
    const bottom = Math.floor(((1 - bounds.min.y) * h) / 2);
    bounds.min.set(Math.floor(((1 + bounds.min.x) * w) / 2), top, near);
    bounds.max.set(Math.floor(((1 + bounds.max.x) * w) / 2), bottom, far);
  }
  return bounds;
}

export function expandExclusion(
  box: T.Box2, ndc: T.Vector3, behindNear: boolean, w: number, h: number,
) {
  if (behindNear || !Number.isFinite(ndc.x + ndc.y)) return unbounded(box);
  const x = Math.floor(((1 + ndc.x) * w) / 2), y = Math.floor(((1 - ndc.y) * h) / 2);
  box.min.x = Math.min(box.min.x, x);
  box.min.y = Math.min(box.min.y, y);
  box.max.x = Math.max(box.max.x, x);
  box.max.y = Math.max(box.max.y, y);
}

type Part = keyof typeof palette;
const colors = new Map(Object.entries(palette).map(([name, hex]) => [parseInt(hex, 16), name]));
function ownPart({ a, b }: Edge): Part {
  if (a.name === 'neck') return b.name === 'nose' ? 'head' : 'torso';
  if (a.name === 'nose' || a.name.endsWith('Eye')) return 'head';
  if (a.name in palette) return a.name as Part;
  return a.name.startsWith('left') ? 'leftHand' : 'rightHand';
}

function overlaps(x: number, y: number, width: number, other: Edge) {
  const { a, b } = other;
  const dx = b.x - a.x, dy = b.y - a.y;
  const squared = dx * dx + dy * dy;
  const t = squared ? Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / squared)) : 0;
  return (x - a.x - t * dx) ** 2 + (y - a.y - t * dy) ** 2 <= ((width + other.width) / 2 + 1) ** 2;
}

export function classifyEdge(edge: Edge, evidence: Evidence, edges: Edge[]): Segment[] {
  const { a, b, width } = edge;
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const { depth, parts, min, max, exclusions, instances } = evidence;
  const range = max - min;
  if (
    !length || a.estimated || b.estimated || !depth || !parts ||
    depth.width !== parts.width || depth.height !== parts.height ||
    !Number.isFinite(range) || range <= 0
  ) return [{ start: 0, end: 1, visibility: 'unknown' }];

  const { width: w, height: h, data: gray } = depth;
  const rgb = parts.data;
  const offsets = [0, -4, 4, -4 * w, 4 * w];
  const tolerance = Math.max(0.02, (2 * range) / (255 * 0.85));
  const own = ownPart(edge);
  const peers = edges.filter((other) =>
    other.a.name !== a.name && other.b.name !== a.name &&
    other.a.name !== b.name && other.b.name !== b.name && ownPart(other) === own,
  );
  function sample(t: number): Segment['visibility'] {
    const x = a.x + t * (b.x - a.x), y = a.y + t * (b.y - a.y);
    const u = Math.floor(x), v = Math.floor(y);
    if (u < 1 || v < 1 || u >= w - 1 || v >= h - 1) return 'unknown';
    for (const box of exclusions) {
      const dx = Math.max(0, box.min.x - u, u - box.max.x);
      const dy = Math.max(0, box.min.y - v, v - box.max.y);
      if (dx + dy <= 1) return 'unknown';
    }
    const distance = 1 / ((1 - t) / a.depth + t / b.depth);
    const center = (u + v * w) * 4;
    let part: string | undefined;
    for (const offset of offsets) {
      const i = center + offset;
      const region = colors.get((rgb[i] << 16) | (rgb[i + 1] << 8) | rgb[i + 2]);
      if (!region || rgb[i + 3] !== 255 || (part && part !== region)) return 'unknown';
      part = region;
      const g = gray[i];
      if (g < 38 || g !== gray[i + 1] || g !== gray[i + 2] || gray[i + 3] !== 255) return 'unknown';
      if (instances && (g === 38 || g === 255)) {
        const col = (i / 4) % w, row = Math.floor(i / (4 * w));
        for (const box of instances) {
          if (col < box.min.x || col > box.max.x || row < box.min.y || row > box.max.y) continue;
          if (g === 38 ? box.max.z > max : box.min.z < min) return 'unknown';
        }
      }
      const surface = min + Math.min(1, (1 - g / 255) / 0.85) * range;
      if (part === own ? surface > distance + tolerance : surface >= distance - tolerance)
        return 'unknown';
    }
    if (part !== own) return Math.min(t, 1 - t) * length < 3 ? 'unknown' : 'occluded';
    for (const peer of peers) if (overlaps(x, y, width, peer)) return 'unknown';
    return 'visible';
  }

  const count = Math.max(1, Math.ceil(length));
  const runs: Segment[] = [];
  let start = 0, state = sample(0.5 / count);
  for (let i = 1; i <= count; i++) {
    const next = i < count ? sample((i + 0.5) / count) : undefined;
    if (state === next) continue;
    const visibility = state === 'occluded' && i - start < 3 ? 'unknown' : state;
    const prev = runs.at(-1);
    if (prev?.visibility === visibility) prev.end = i / count;
    else runs.push({ start: start / count, end: i / count, visibility });
    start = i;
    if (next) state = next;
  }
  return runs;
}
