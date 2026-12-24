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

export function serializeReference(
  { joints, edges }: ReturnType<typeof buildGeometry>,
  w: number,
  h: number,
) {
  const lines = edges.map(
    ({ a, b, width }) =>
      `<g id="edge-${a.name}-${b.name}"><line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke-width="${width}"/></g>`,
  );
  const dots = Array.from(
    joints.values(),
    ({ name, x, y, radius, estimated }) =>
      `<circle id="joint-${name}" cx="${x}" cy="${y}" r="${radius}"${estimated ? ' data-estimated="true"' : ''}/>`,
  );
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
<g id="edges" stroke="#16265c" stroke-linecap="round">${lines.join('\n')}</g>
<g id="joints" fill="#ff4724">${dots.join('\n')}</g>
</svg>`;
}
