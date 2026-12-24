import type { Vec } from './pose.js';

export const bodyNames = [
  'nose',
  'neck',
  'rightUpperArm',
  'rightLowerArm',
  'rightHand',
  'leftUpperArm',
  'leftLowerArm',
  'leftHand',
  'rightUpperLeg',
  'rightLowerLeg',
  'rightFoot',
  'leftUpperLeg',
  'leftLowerLeg',
  'leftFoot',
  'rightEye',
  'leftEye',
  'rightEar',
  'leftEar',
];
function fingers(side: string) {
  const names = [side + 'Hand'];
  for (const finger of ['Thumb', 'Index', 'Middle', 'Ring', 'Little']) {
    const parts = finger === 'Thumb' ? ['Metacarpal', 'Proximal'] : ['Proximal', 'Intermediate'];
    for (const part of [...parts, 'Distal', 'Tip']) names.push(side + finger + part);
  }
  return names;
}
export const handNames = { left: fingers('left'), right: fingers('right') };
export const handParent = (i: number) => ((i - 1) % 4 === 0 ? 0 : i - 1);

type Joint = { name: string; x: number; y: number; depth: number; estimated: boolean; radius: number };

export function buildGeometry(
  body: Vec[],
  topology: number[][],
  left: Vec[],
  right: Vec[],
  depths: Map<string, number>,
  estimated: string[],
  fallbackNeck: boolean,
  radius: number,
) {
  const joints = new Map<string, Joint>();
  const edges: { a: Joint; b: Joint; width: number }[] = [];
  function add(names: string[], points: Vec[], size: number) {
    points.forEach(([x, y, valid], i) => {
      const name = names[i],
        depth = depths.get(name);
      if (
        valid !== 1 ||
        joints.has(name) ||
        depth === undefined ||
        depth <= 0 ||
        !Number.isFinite(x + y + depth)
      )
        return;
      joints.set(name, {
        name,
        x,
        y,
        depth,
        radius: size,
        estimated: estimated.includes(name) || (name === 'neck' && fallbackNeck),
      });
    });
  }
  function edge(from: string, to: string, width: number) {
    const a = joints.get(from),
      b = joints.get(to);
    if (a && b) edges.push({ a, b, width });
  }
  add(bodyNames, body, radius);
  for (const [i, j] of topology) edge(bodyNames[i], bodyNames[j], radius * 1.55);
  for (const [names, points] of [
    [handNames.left, left],
    [handNames.right, right],
  ] as const) {
    add(names, points, radius * 0.4);
    for (let i = 1; i < names.length; i++) edge(names[handParent(i)], names[i], radius * 0.46);
  }
  return { joints, edges };
}

type Geometry = ReturnType<typeof buildGeometry>;
export type Side = keyof typeof handNames;
export type HandSkip = 'missing-wrist' | 'insufficient-fingers' | 'too-large';
type HandRect = { side: Side; x: number; y: number; width: number; height: number; scale: 4 };

export function handRect(
  { joints }: Geometry,
  side: Side,
  w: number,
  h: number,
): HandRect | HandSkip {
  const names = handNames[side];
  const wrist = joints.get(names[0]);
  if (!wrist) return 'missing-wrist';
  let minX = wrist.x,
    maxX = wrist.x,
    minY = wrist.y,
    maxY = wrist.y,
    hasRoot = false;
  for (let i = 1; i < names.length; i++) {
    const joint = joints.get(names[i]);
    if (!joint) continue;
    const { x, y, estimated } = joint;
    if (handParent(i) === 0 && !estimated && (x !== wrist.x || y !== wrist.y)) hasRoot = true;
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  if (!hasRoot) return 'insufficient-fingers';
  const x = Math.max(0, Math.floor(minX) - 8);
  const y = Math.max(0, Math.floor(minY) - 8);
  const width = Math.min(w, Math.floor(maxX) + 9) - x;
  const height = Math.min(h, Math.floor(maxY) + 9) - y;
  if (width > 1024 || height > 1024) return 'too-large';
  return { side, x, y, width, height, scale: 4 };
}

export function serializeReference({ joints, edges }: Geometry, w: number, h: number, crop?: HandRect) {
  const names = crop && handNames[crop.side];
  const { x: x0 = 0, y: y0 = 0, scale = 1 } = crop ?? {};
  const bounds = crop
    ? ` data-x="${x0}" data-y="${y0}" data-width="${crop.width}" data-height="${crop.height}" data-scale="${scale}"`
    : '';
  const lines = [];
  for (const { a, b, width } of edges) {
    if (names && (!names.includes(a.name) || !names.includes(b.name))) continue;
    lines.push(
      `<g id="edge-${a.name}-${b.name}"><line x1="${(a.x - x0) * scale}" y1="${(a.y - y0) * scale}" x2="${(b.x - x0) * scale}" y2="${(b.y - y0) * scale}" stroke-width="${width * scale}"/></g>`,
    );
  }
  const dots = [];
  for (const { name, x, y, radius, estimated } of joints.values()) {
    if (names && !names.includes(name)) continue;
    dots.push(
      `<circle id="joint-${name}" cx="${(x - x0) * scale}" cy="${(y - y0) * scale}" r="${radius * scale}"${estimated ? ' data-estimated="true"' : ''}/>`,
    );
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"${bounds}>
<g id="edges" stroke="#16265c" stroke-linecap="round">${lines.join('\n')}</g>
<g id="joints" fill="#ff4724">${dots.join('\n')}</g>
</svg>`;
}
