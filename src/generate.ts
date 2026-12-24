// Build an original articulated studio dummy as a self-contained, skinned VRM 1.0 GLB.
import { writeFileSync } from 'node:fs';
import { BufferGeometry, Matrix4, SphereGeometry, Vector3, LatheGeometry, Vector2 } from 'three';
import { schema, json, type Vec } from './pose.js';
writeFileSync('schemas/pose.v1.schema.json', json(schema()));
type Joint = { name: string; translation: Vec; children: number[] };
const nodes: Joint[] = [],
  points: Vector3[] = [],
  humanBones: Record<string, { node: number }> = {};
const bone = (name: string, parent: number | null, ...pos: Vec) => {
  const node = nodes.length;
  const world = new Vector3(...pos);
  nodes.push({
    name,
    translation: world
      .clone()
      .sub(parent === null ? new Vector3() : points[parent])
      .toArray(),
    children: [],
  });
  if (parent !== null) nodes[parent].children.push(node);
  points.push(world);
  humanBones[name] = { node };
  return node;
};
const colors = [
  [0.78, 0.84, 0.87],
  [0.05, 0.085, 0.13],
  [0.025, 0.49, 0.49],
  [1, 0.34, 0.12],
  [0.34, 1, 0.91],
];
const groups = colors.map(() => ({
  positions: [] as number[],
  normals: [] as number[],
  indices: [] as number[],
  joints: [] as number[],
}));
function add(id: number, g: BufferGeometry, c: number) {
  const data = groups[c];
  const start = data.positions.length / 3;
  for (const index of g.index!.array) data.indices.push(start + index);
  for (let i = 0; i < g.attributes.position.count; i++) {
    const p = new Vector3().fromBufferAttribute(g.attributes.position, i).add(points[id]);
    data.positions.push(...p.toArray());
    data.joints.push(id, 0, 0, 0);
    data.normals.push(...new Vector3().fromBufferAttribute(g.attributes.normal, i).toArray());
  }
}
function oval(id: number, offset: Vec, radii: Vec, c = 0) {
  const n = radii[0] < 0.03 ? 12 : 28;
  add(id, new SphereGeometry(1, n, n / 2 + 2).scale(...radii).translate(...offset), c);
}
function shell(id: number, profile: number[][], zScale = 1, c = 0) {
  add(
    id,
    new LatheGeometry(
      profile.map(([r, y]) => new Vector2(r, y)),
      32,
    ).scale(1, 1, zScale),
    c,
  );
}
const hips = bone('hips', null, 0, 0.928, 0);
const spine = bone('spine', hips, 0, 1.027, 0);
const chest = bone('chest', spine, 0, 1.14, 0);
const neck = bone('neck', chest, 0, 1.403, 0);
const head = bone('head', neck, 0, 1.466, 0);
oval(hips, [0, 0.018, 0], [0.155, 0.12, 0.114], 1);
shell(
  hips,
  [
    [0, -0.04],
    [0.127, -0.033],
    [0.156, 0.01],
    [0.153, 0.062],
    [0.135, 0.09],
    [0, 0.09],
  ],
  0.77,
  2,
);
shell(
  spine,
  [
    [0, -0.052],
    [0.13, -0.03],
    [0.126, 0.014],
    [0.109, 0.067],
    [0.115, 0.12],
    [0.12, 0.163],
    [0, 0.163],
  ],
  0.78,
  1,
);
shell(
  spine,
  [
    [0, 0.006],
    [0.132, 0.006],
    [0.127, 0.026],
    [0, 0.026],
  ],
  0.8,
  3,
);
shell(
  chest,
  [
    [0, -0.014],
    [0.113, -0.01],
    [0.137, 0.041],
    [0.164, 0.129],
    [0.166, 0.176],
    [0.148, 0.215],
    [0.079, 0.252],
    [0, 0.252],
  ],
  0.72,
);
shell(
  chest,
  [
    [0, 0.219],
    [0.145, 0.219],
    [0.077, 0.262],
    [0.056, 0.267],
    [0, 0.267],
  ],
  0.74,
  2,
);
oval(chest, [0, 0.165, 0.116], [0.024, 0.024, 0.007], 1);
oval(chest, [0, 0.165, 0.121], [0.015, 0.015, 0.006], 3);
oval(neck, [0, 0.014, 0], [0.052, 0.089, 0.052], 1);
oval(head, [0, 0.094, -0.015], [0.118, 0.145, 0.121]);
oval(head, [0, 0.042, 0.026], [0.098, 0.092, 0.094]);
oval(head, [0, 0.084, 0.05], [0.108, 0.06, 0.09], 1);
for (const [side, s] of [
  ['left', 1],
  ['right', -1],
] as const) {
  oval(head, [s * 0.038, 0.084, 0.134], [0.009, 0.019, 0.006], 4);
  oval(head, [s * 0.11, 0.069, -0.003], [0.02, 0.041, 0.041], 1);
  oval(head, [s * 0.125, 0.069, -0.003], [0.009, 0.029, 0.029], 2);
  const thigh = bone(side + 'UpperLeg', hips, 0.091 * s, 0.912, 0);
  const shin = bone(side + 'LowerLeg', thigh, 0.091 * s, 0.491, 0);
  const foot = bone(side + 'Foot', shin, 0.091 * s, 0.081, 0);
  bone(side + 'Toes', foot, 0.091 * s, 0.039, 0.127);
  oval(thigh, [0, -0.008, 0], [0.079, 0.08, 0.08], 1);
  shell(
    thigh,
    [
      [0, -0.408],
      [0.053, -0.401],
      [0.057, -0.346],
      [0.078, -0.188],
      [0.083, -0.109],
      [0.079, -0.058],
      [0.069, -0.017],
      [0, -0.017],
    ],
    1.14,
  );
  shell(
    thigh,
    [
      [0, -0.118],
      [0.084, -0.118],
      [0.083, -0.096],
      [0, -0.096],
    ],
    1.15,
    2,
  );
  oval(shin, [0, 0, 0], [0.054, 0.054, 0.056], 1);
  shell(
    shin,
    [
      [0, -0.397],
      [0.039, -0.39],
      [0.041, -0.315],
      [0.065, -0.147],
      [0.064, -0.084],
      [0.052, -0.028],
      [0, -0.025],
    ],
    1.07,
  );
  shell(
    shin,
    [
      [0, -0.363],
      [0.043, -0.362],
      [0.045, -0.324],
      [0, -0.324],
    ],
    1.07,
    2,
  );
  oval(foot, [0, -0.011, 0], [0.047, 0.056, 0.065], 1);
  oval(foot, [0, -0.037, 0.059], [0.057, 0.044, 0.123], 1);
  oval(foot, [0, -0.025, 0.084], [0.056, 0.042, 0.098]);
  const shoulder = bone(side + 'Shoulder', chest, s * 0.086, 1.334, 0);
  const arm = bone(side + 'UpperArm', shoulder, s * 0.19, 1.334, 0);
  const elbow = bone(side + 'LowerArm', arm, s * 0.48, 1.334, 0);
  const wrist = bone(side + 'Hand', elbow, s * 0.74, 1.334, 0);
  oval(arm, [0, 0, 0], [0.059, 0.061, 0.061], 1);
  oval(arm, [0.137 * s, 0, 0], [0.144, 0.054, 0.056]);
  oval(arm, [0.068 * s, 0, 0], [0.02, 0.052, 0.055], 2);
  oval(elbow, [0, 0, 0], [0.04, 0.04, 0.04], 1);
  oval(elbow, [0.117 * s, 0, 0], [0.127, 0.044, 0.045]);
  oval(elbow, [0.221 * s, 0, 0], [0.026, 0.033, 0.036], 2);
  oval(wrist, [0.003 * s, 0, 0], [0.028, 0.026, 0.029], 1);
  oval(wrist, [s * 0.045, 0, 0], [0.056, 0.021, 0.043]);
  for (const [i, name] of ['Thumb', 'Index', 'Middle', 'Ring', 'Little'].entries()) {
    let x = i === 0 ? 0.035 : 0.085;
    const z = [0.043, 0.031, 0.01, -0.011, -0.031][i];
    let parent = wrist;
    for (const [j, seg] of (i === 0
      ? ['Metacarpal', 'Proximal', 'Distal']
      : ['Proximal', 'Intermediate', 'Distal']
    ).entries()) {
      const len = [0.035, 0.025, 0.02][j] * [0.88, 1, 1.09, 1, 0.83][i];
      parent = bone(side + name + seg, parent, s * (0.74 + x), 1.334, z);
      oval(parent, [s * len * 0.5, 0, 0], [len * 0.64, 0.009, 0.009]);
      x += len;
    }
  }
}
const binary: Buffer[] = [];
const views: object[] = [],
  accessors: object[] = [];
let offset = 0;
function accessor(
  data: Float32Array | Uint16Array | Uint32Array,
  type: string,
  size: number,
  extras = {},
) {
  const buf = Buffer.from(data.buffer as ArrayBuffer);
  const view = views.length;
  views.push({ buffer: 0, byteOffset: offset, byteLength: buf.length });
  binary.push(buf);
  offset += buf.length;
  return (
    accessors.push({
      bufferView: view,
      componentType: data instanceof Float32Array ? 5126 : data instanceof Uint32Array ? 5125 : 5123,
      type,
      count: data.length / size,
      ...extras,
    }) - 1
  );
}
const inverses = accessor(
  new Float32Array(points.flatMap((p) => new Matrix4().makeTranslation(-p.x, -p.y, -p.z).elements)),
  'MAT4',
  16,
);
const primitives = groups.map(({ positions, normals, indices, joints }, material) => {
  const p = new Float32Array(positions),
    min = [Infinity, Infinity, Infinity],
    max = min.map(() => -Infinity);
  p.forEach((v, i) => {
    min[i % 3] = Math.min(min[i % 3], v);
    max[i % 3] = Math.max(max[i % 3], v);
  });
  return {
    material,
    indices: accessor(new Uint32Array(indices), 'SCALAR', 1),
    attributes: {
      POSITION: accessor(p, 'VEC3', 3, { min, max }),
      NORMAL: accessor(new Float32Array(normals), 'VEC3', 3),
      JOINTS_0: accessor(new Uint16Array(joints), 'VEC4', 4),
      WEIGHTS_0: accessor(
        Float32Array.from(joints, (_, i) => (i % 4 === 0 ? 1 : 0)),
        'VEC4',
        4,
      ),
    },
  };
});
const gltf = {
  asset: { version: '2.0', generator: 'Anime Pose Studio Dummy' },
  scene: 0,
  scenes: [{ nodes: [0, nodes.length] }],
  nodes: [
    ...nodes.map((n) => ({ ...n, children: n.children.length ? n.children : undefined })),
    { mesh: 0, skin: 0, name: 'Studio' },
  ],
  skins: [{ joints: nodes.map((_, i) => i), inverseBindMatrices: inverses, skeleton: 0 }],
  meshes: [{ primitives }],
  materials: colors.map((c) => ({
    pbrMetallicRoughness: { baseColorFactor: [...c, 1], metallicFactor: 0, roughnessFactor: 0.65 },
  })),
  buffers: [{ byteLength: offset }],
  bufferViews: views,
  accessors,
  extensionsUsed: ['VRMC_vrm'],
  extensions: {
    VRMC_vrm: {
      specVersion: '1.0',
      meta: {
        name: 'Studio',
        version: '1',
        authors: ['anime-pose-reference'],
        licenseUrl: 'https://vrm.dev/licenses/1.0/',
        avatarPermission: 'everyone',
        allowRedistribution: true,
        modification: 'allowModificationRedistribution',
        commercialUsage: 'corporation',
      },
      humanoid: { humanBones },
    },
  },
};
const data = Buffer.from(JSON.stringify(gltf));
const padded = Buffer.concat([data, Buffer.alloc((4 - (data.length % 4)) % 4, 32)]);
const words = (...values: number[]) => Buffer.from(new Uint32Array(values).buffer);
writeFileSync(
  'models/studio.vrm',
  Buffer.concat([
    words(0x46546c67, 2, 28 + padded.length + offset, padded.length, 0x4e4f534a),
    padded,
    words(offset, 0x004e4942),
    ...binary,
  ]),
);
