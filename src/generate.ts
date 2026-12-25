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
function oval(id: number, offset: Vec, radii: Vec, c = 0, yaw = 0) {
  const n = radii[0] < 0.03 ? 12 : 28;
  const geometry = new SphereGeometry(1, n, n / 2 + 2).scale(...radii);
  // Rotating by zero would still touch every vertex, so other parts keep their exact bytes.
  if (yaw) geometry.rotateY(yaw);
  add(id, geometry.translate(...offset), c);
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
const hips = bone('hips', null, 0, 0.9, 0);
const spine = bone('spine', hips, 0, 0.96, 0);
const chest = bone('chest', spine, 0, 1.07, 0);
const upperChest = bone('upperChest', chest, 0, 1.17, 0);
const neck = bone('neck', upperChest, 0, 1.3, 0);
const head = bone('head', neck, 0, 1.37, 0);
oval(hips, [0, -0.01, 0], [0.115, 0.085, 0.09], 1);
shell(
  hips,
  [
    [0, -0.04],
    [0.105, -0.035],
    [0.122, 0],
    [0.112, 0.04],
    [0.098, 0.07],
    [0, 0.07],
  ],
  0.76,
  2,
);
shell(
  spine,
  [
    [0, -0.03],
    [0.1, -0.02],
    [0.088, 0.03],
    [0.084, 0.07],
    [0.09, 0.12],
    [0, 0.12],
  ],
  0.78,
  1,
);
shell(
  spine,
  [
    [0, 0.004],
    [0.099, 0.004],
    [0.095, 0.02],
    [0, 0.02],
  ],
  0.8,
  3,
);
shell(
  chest,
  [
    [0, -0.012],
    [0.087, -0.01],
    [0.098, 0.04],
    [0.106, 0.09],
    [0.106, 0.11],
    [0, 0.11],
  ],
  0.76,
);
shell(
  upperChest,
  [
    [0, -0.01],
    [0.106, -0.01],
    [0.104, 0.03],
    [0.088, 0.075],
    [0.055, 0.105],
    [0, 0.105],
  ],
  0.74,
);
shell(
  upperChest,
  [
    [0, 0.082],
    [0.074, 0.082],
    [0.048, 0.112],
    [0.036, 0.118],
    [0, 0.118],
  ],
  0.78,
  2,
);
oval(upperChest, [0, 0.012, 0.077], [0.02, 0.02, 0.006], 1);
oval(upperChest, [0, 0.012, 0.081], [0.012, 0.012, 0.005], 3);
oval(neck, [0, 0.02, 0], [0.033, 0.075, 0.033], 1);
oval(head, [0, 0.115, -0.012], [0.098, 0.118, 0.105]);
oval(head, [0, 0.06, 0.022], [0.078, 0.076, 0.078]);
oval(head, [0, 0.09, 0.042], [0.088, 0.048, 0.074], 1);
for (const [side, s] of [
  ['left', 1],
  ['right', -1],
] as const) {
  oval(head, [s * 0.034, 0.09, 0.111], [0.009, 0.018, 0.006], 4);
  oval(head, [s * 0.092, 0.075, -0.003], [0.015, 0.032, 0.032], 1);
  oval(head, [s * 0.103, 0.075, -0.003], [0.007, 0.022, 0.022], 2);
  const thigh = bone(side + 'UpperLeg', hips, 0.07 * s, 0.87, 0);
  const shin = bone(side + 'LowerLeg', thigh, 0.07 * s, 0.49, 0);
  const foot = bone(side + 'Foot', shin, 0.07 * s, 0.09, 0);
  bone(side + 'Toes', foot, 0.07 * s, 0.035, 0.1);
  oval(thigh, [0, -0.005, 0], [0.062, 0.064, 0.066], 1);
  shell(
    thigh,
    [
      [0, -0.368],
      [0.041, -0.362],
      [0.045, -0.31],
      [0.06, -0.17],
      [0.066, -0.1],
      [0.063, -0.05],
      [0.056, -0.015],
      [0, -0.015],
    ],
    1.12,
  );
  shell(
    thigh,
    [
      [0, -0.108],
      [0.067, -0.108],
      [0.066, -0.09],
      [0, -0.09],
    ],
    1.13,
    2,
  );
  oval(shin, [0, 0, 0], [0.042, 0.043, 0.045], 1);
  shell(
    shin,
    [
      [0, -0.385],
      [0.029, -0.378],
      [0.031, -0.305],
      [0.049, -0.142],
      [0.049, -0.082],
      [0.041, -0.027],
      [0, -0.024],
    ],
    1.08,
  );
  shell(
    shin,
    [
      [0, -0.352],
      [0.033, -0.351],
      [0.035, -0.316],
      [0, -0.316],
    ],
    1.08,
    2,
  );
  oval(foot, [0, -0.015, 0], [0.036, 0.05, 0.05], 1);
  oval(foot, [0, -0.05, 0.045], [0.043, 0.038, 0.098], 1);
  oval(foot, [0, -0.038, 0.066], [0.042, 0.036, 0.078]);
  const shoulder = bone(side + 'Shoulder', upperChest, s * 0.025, 1.255, 0);
  const arm = bone(side + 'UpperArm', shoulder, s * 0.09, 1.25, 0);
  const elbow = bone(side + 'LowerArm', arm, s * 0.34, 1.25, 0);
  const wrist = bone(side + 'Hand', elbow, s * 0.57, 1.25, 0);
  oval(arm, [0.004 * s, 0, 0], [0.042, 0.044, 0.044], 1);
  oval(arm, [0.12 * s, 0, 0], [0.125, 0.037, 0.039]);
  oval(arm, [0.062 * s, 0, 0], [0.016, 0.037, 0.039], 2);
  oval(elbow, [0, 0, 0], [0.03, 0.03, 0.03], 1);
  oval(elbow, [0.104 * s, 0, 0], [0.112, 0.031, 0.032]);
  oval(elbow, [0.195 * s, 0, 0], [0.021, 0.025, 0.027], 2);
  oval(wrist, [0.003 * s, 0, 0], [0.022, 0.02, 0.022], 1);
  oval(wrist, [s * 0.034, 0, 0], [0.042, 0.015, 0.032]);
  const THUMB_DROP = -0.016; // thumb chain sits on the palm side, below the finger roots
  // Thenar pad: bridges the palm and the lowered thumb root.
  oval(wrist, [s * 0.026, THUMB_DROP * 0.6, 0.02], [0.024, 0.011, 0.014]);
  for (const [i, name] of ['Thumb', 'Index', 'Middle', 'Ring', 'Little'].entries()) {
    // VRM 1.0 T-pose: the thumb points halfway between the outward X axis and +Z.
    const [dx, dz] = i === 0 ? [Math.SQRT1_2, Math.SQRT1_2] : [1, 0];
    let x = i === 0 ? 0.024 : 0.062;
    let z = [0.031, 0.023, 0.0075, -0.0085, -0.023][i];
    let parent = wrist;
    for (const [j, seg] of (i === 0
      ? ['Metacarpal', 'Proximal', 'Distal']
      : ['Proximal', 'Intermediate', 'Distal']
    ).entries()) {
      const len = [0.027, 0.02, 0.016][j] * [0.88, 1, 1.09, 1, 0.83][i];
      parent = bone(side + name + seg, parent, s * (0.57 + x), i === 0 ? 1.25 + THUMB_DROP : 1.25, z);
      oval(
        parent,
        [s * len * 0.5 * dx, 0, len * 0.5 * dz],
        [len * 0.64, 0.007, 0.007],
        0,
        i === 0 ? (-s * Math.PI) / 4 : 0,
      );
      x += len * dx;
      z += len * dz;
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
