import { z } from 'zod';
import { Euler, Quaternion, MathUtils } from 'three';
import { VRMHumanBoneName } from '@pixiv/three-vrm';
import { readFileSync, realpathSync, existsSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { checkAngles } from './limits.js';

export const root = resolve(import.meta.dirname, '..');
const library = resolve(root, 'poses');
const vec = z.tuple([z.number(), z.number(), z.number()]);
const preset = z.enum(['relaxed', 'open', 'fist', 'peace', 'point']);
const pixels = z.int().min(32).max(4096);
const camera = z.strictObject({
  position: vec.describe('相機世界座標 (m)'),
  target: vec.describe('注視點 (m)'),
  focalLengthMm: z.number().min(1).max(1000).describe('35mm 等效焦距 (mm)'),
  rollDeg: z.number().optional().describe('繞相機局部 Z 軸旋轉 (°)'),
  resolution: z.tuple([pixels, pixels]).describe('[寬, 高] px'),
});
const names = z.enum(VRMHumanBoneName);
const bones = z.partialRecord(names, vec.describe('局部 XYZ 旋轉 (°)'));
/** Bone angle map, shared with the studio server to validate edit requests. */
export const bonesSchema = bones;
export const boneNames: readonly Bone[] = names.options;
const target = z
  .strictObject({
    relativeTo: z.enum(['hips', 'chest']),
    offset: vec,
    poleDirection: vec.refine((v) => v.some((n) => n !== 0)).meta({ not: { const: [0, 0, 0] } }),
  })
  .optional();
export const documentSchema = z
  .strictObject({
    $schema: z.string().optional(),
    schemaVersion: z.literal('1.0'),
    id: z.string().trim().min(1).max(100),
    description: z.string().optional(),
    extends: z.string().min(1).optional().describe('相對 JSON 路徑或姿勢庫 ID'),
    eulerOrder: z.literal('XYZ').optional(),
    grounding: z.enum(['auto', 'none']).optional(),
    hipsOffset: vec.optional().describe('世界位移 (m)，auto 會重算高度'),
    handPreset: z.strictObject({ left: preset.optional(), right: preset.optional() }).optional(),
    bones: bones.optional(),
    ikTargets: z
      .strictObject({
        leftWrist: target,
        rightWrist: target,
        leftAnkle: target,
        rightAnkle: target,
      })
      .optional(),
    camera: camera.partial().optional(),
  })
  .refine((v) => !!v.extends || camera.safeParse(v.camera).success, {
    message: '未繼承時需要完整相機',
    path: ['camera'],
  });
const complete = documentSchema
  .safeExtend({
    camera,
    bones,
    hipsOffset: vec,
    grounding: z.enum(['auto', 'none']),
    eulerOrder: z.literal('XYZ'),
  })
  .refine((p) => p.camera.position.some((n, i) => n !== p.camera.target[i]), {
    message: '相機位置與注視點不可相同',
    path: ['camera'],
  });
export type Pose = z.infer<typeof complete>;
type Document = z.infer<typeof documentSchema>;
export type Vec = z.infer<typeof vec>;
export type Bone = z.infer<typeof names>;
export const json = (v: unknown) => JSON.stringify(v, null, 2) + '\n';
/**
 * Formats a pose document for writing back to disk: two-space indent with numeric arrays on one line,
 * which keeps diffs of AI-written files small. Strings never contain raw newlines, so they are untouched.
 */
export const documentJson = (raw: unknown) =>
  JSON.stringify(raw, null, 2).replace(
    /\[\n\s+(-?[\d.eE+-]+(?:,\n\s+-?[\d.eE+-]+)*)\n\s+\]/g,
    (_, items: string) => '[' + items.replace(/,\n\s+/g, ', ') + ']',
  ) + '\n';
/** Canonical path of the built-in pose library, whose files are never overwritten by the studio. */
export const libraryDirectory = () => realpathSync(library);
export function schema() {
  const s = z.toJSONSchema(documentSchema, { target: 'draft-2020-12', io: 'input' });
  return {
    ...s,
    title: 'Anime Pose 1.0',
    anyOf: [
      { required: ['extends'] },
      {
        required: ['camera'],
        properties: { camera: { required: ['position', 'target', 'focalLengthMm', 'resolution'] } },
      },
    ],
  };
}
export function list() {
  return readdirSync(library)
    .filter((f) => f.endsWith('.json'))
    .map((f) => {
      const { id, description } = loadPose(resolve(library, f));
      return { id, description };
    });
}
/** A pose file as read from disk, before limits or presets are applied. */
export type PoseSource = {
  path: string; // canonical path supplied by the caller (realpath for files on disk)
  raw: Record<string, unknown>; // JSON.parse result, never reordered by Zod
  pose: Pose; // same value loadPose returns
  version: string; // sha256 hex of text + '\0' + JSON.stringify(pose)
};
export function locatePose(file: string, dir = process.cwd()): string {
  const local = resolve(dir, file);
  return realpathSync(
    existsSync(local) ? local : /^[\w-]+$/.test(file) ? resolve(library, file + '.json') : local,
  );
}
function readPose(path: string, seen: Set<string>, text = readFileSync(path, 'utf8')): Document {
  if (seen.has(path) || seen.size >= 32) throw Error('循環繼承或超過 32 層 ' + path);
  seen.add(path);
  const child = documentSchema.parse(JSON.parse(text));
  if (!child.extends) return child;
  const base = readPose(locatePose(child.extends, dirname(path)), seen);
  return {
    ...base,
    ...child,
    extends: undefined,
    bones: { ...base.bones, ...child.bones },
    camera: { ...base.camera, ...child.camera },
    handPreset: { ...base.handPreset, ...child.handPreset },
  };
}
/**
 * Parses pose text that may not be on disk yet. Parents resolve relative to `dirname(path)`;
 * the caller is responsible for passing a canonical path.
 */
export function parseSource(path: string, text: string): PoseSource {
  const pose = complete.parse({
    eulerOrder: 'XYZ',
    grounding: 'auto',
    hipsOffset: [0, 0, 0],
    bones: {},
    ...readPose(path, new Set(), text),
  });
  // Parsed again so the raw document keeps the author's key order; Zod output is reordered.
  const raw = JSON.parse(text) as Record<string, unknown>;
  const version = createHash('sha256')
    .update(text + '\0' + JSON.stringify(pose))
    .digest('hex');
  return { path, raw, pose, version };
}
export const readSource = (path: string) => parseSource(path, readFileSync(path, 'utf8'));
export function loadPose(file: string): Pose {
  return readSource(locatePose(file)).pose;
}
const swap = (key: string) => key.replace(/^(left|right)/, (s) => (s === 'left' ? 'right' : 'left'));
const reflect = ([x, y, z]: Vec): Vec => [x === 0 ? 0 : -x, y, z];
export function mirror(p: Pose): Pose {
  const bones: Pose['bones'] = {};
  for (const [key, angles] of Object.entries(p.bones)) {
    const name = swap(key) as Bone;
    const q = new Quaternion().setFromEuler(
      new Euler(...(angles.map(MathUtils.degToRad) as Vec), 'XYZ'),
    );
    // M R M, M = diag(-1,1,1). Retain the input Euler branch for joint limits.
    const reflected = new Quaternion(q.x, -q.y, -q.z, q.w);
    const expected: Vec = [angles[0], -angles[1], -angles[2]];
    const e = new Euler().setFromQuaternion(reflected, 'XYZ');
    const canonical = [e.x, e.y, e.z].map((a) => +MathUtils.radToDeg(a).toFixed(9)) as Vec;
    bones[name] = canonical.every((v, i) => Math.abs(v - expected[i]) < 1e-7) ? canonical : expected;
  }
  return {
    ...p,
    ikTargets:
      p.ikTargets &&
      Object.fromEntries(
        Object.entries(p.ikTargets).map(([key, t]) => [
          swap(key),
          { ...t, offset: reflect(t.offset), poleDirection: reflect(t.poleDirection) },
        ]),
      ),
    $schema: undefined,
    id: p.id.slice(0, 93) + '-mirror',
    description: '姿勢 ' + p.id + ' 的左右鏡像。',
    bones,
    hipsOffset: [-p.hipsOffset[0], p.hipsOffset[1], p.hipsOffset[2]],
    handPreset: { left: p.handPreset?.right, right: p.handPreset?.left },
  };
}
const presetAngles: Record<z.infer<typeof preset>, Record<string, Vec>> = {
  relaxed: {
    ThumbMetacarpal: [0, 10, 0],
    ThumbProximal: [0, 15, 0],
    ThumbDistal: [0, 10, 0],
    IndexProximal: [0, -3, -8],
    IndexIntermediate: [0, 0, -10],
    IndexDistal: [0, 0, -6],
    MiddleProximal: [0, 0, -14],
    MiddleIntermediate: [0, 0, -20],
    MiddleDistal: [0, 0, -10],
    RingProximal: [0, 4, -30],
    RingIntermediate: [0, 0, -40],
    RingDistal: [0, 0, -22],
    LittleProximal: [0, 8, -42],
    LittleIntermediate: [0, 0, -50],
    LittleDistal: [0, 0, -28],
  },
  open: {
    ThumbMetacarpal: [0, 8, 0],
    ThumbProximal: [0, 0, 0],
    ThumbDistal: [0, 0, 0],
    IndexProximal: [0, -7, -3],
    IndexIntermediate: [0, 0, -2],
    IndexDistal: [0, 0, -1],
    MiddleProximal: [0, -2, -3],
    MiddleIntermediate: [0, 0, -2],
    MiddleDistal: [0, 0, -1],
    RingProximal: [0, 4, -3],
    RingIntermediate: [0, 0, -2],
    RingDistal: [0, 0, -1],
    LittleProximal: [0, 10, -3],
    LittleIntermediate: [0, 0, -2],
    LittleDistal: [0, 0, -1],
  },
  fist: {
    ThumbMetacarpal: [30, 20, -30],
    ThumbProximal: [0, 40, 0],
    ThumbDistal: [0, 30, 0],
    IndexProximal: [0, 0, -78],
    IndexIntermediate: [0, 0, -92],
    IndexDistal: [0, 0, -62],
    MiddleProximal: [0, 0, -78],
    MiddleIntermediate: [0, 0, -92],
    MiddleDistal: [0, 0, -62],
    RingProximal: [0, 0, -78],
    RingIntermediate: [0, 0, -92],
    RingDistal: [0, 0, -62],
    LittleProximal: [0, 0, -78],
    LittleIntermediate: [0, 0, -92],
    LittleDistal: [0, 0, -62],
  },
  peace: {
    ThumbMetacarpal: [20, 30, -40],
    ThumbProximal: [0, 50, 0],
    ThumbDistal: [0, 30, 0],
    IndexProximal: [0, -13, 0],
    IndexIntermediate: [0, 0, 0],
    IndexDistal: [0, 0, 0],
    MiddleProximal: [0, 11, 0],
    MiddleIntermediate: [0, 0, 0],
    MiddleDistal: [0, 0, 0],
    RingProximal: [0, 0, -78],
    RingIntermediate: [0, 0, -92],
    RingDistal: [0, 0, -62],
    LittleProximal: [0, 0, -78],
    LittleIntermediate: [0, 0, -92],
    LittleDistal: [0, 0, -62],
  },
  point: {
    ThumbMetacarpal: [30, 20, -30],
    ThumbProximal: [0, 40, 0],
    ThumbDistal: [0, 30, 0],
    IndexProximal: [0, -2, 0],
    IndexIntermediate: [0, 0, 0],
    IndexDistal: [0, 0, 0],
    MiddleProximal: [0, 0, -78],
    MiddleIntermediate: [0, 0, -92],
    MiddleDistal: [0, 0, -62],
    RingProximal: [0, 0, -78],
    RingIntermediate: [0, 0, -92],
    RingDistal: [0, 0, -62],
    LittleProximal: [0, 0, -78],
    LittleIntermediate: [0, 0, -92],
    LittleDistal: [0, 0, -62],
  },
};
export function expand(p: Pose) {
  const result: Pose['bones'] = {};
  for (const side of ['left', 'right'] as const) {
    const style = p.handPreset?.[side];
    if (!style) continue;
    for (const [joint, [x, y, z]] of Object.entries(presetAngles[style]))
      result[(side + joint) as Bone] = side === 'left' ? [x, y, z] : [x, -y || 0, -z || 0];
  }
  return { ...result, ...p.bones };
}
const range = z.tuple([z.number(), z.number()]).refine(([lo, hi]) => lo <= hi);
const limitsSchema = z.partialRecord(
  names,
  z.strictObject({ x: range.optional(), y: range.optional(), z: range.optional() }),
);
export type Limits = z.infer<typeof limitsSchema>;
const defaults: Limits = {
  spine: { x: [-35, 60], y: [-30, 30], z: [-35, 35] },
  head: { x: [-60, 65], y: [-85, 85], z: [-50, 50] },
};
for (const s of ['left', 'right'] as const) {
  defaults[`${s}LowerLeg`] = { x: [0, 135], y: [-15, 15], z: [-10, 10] };
  defaults[`${s}UpperLeg`] = { x: [-120, 20], y: [-55, 55], z: [-65, 65] };
  defaults[`${s}LowerArm`] = { y: s === 'left' ? [-150, 5] : [-5, 150], z: [-150, 150], x: [-95, 95] };
  defaults[`${s}Hand`] = { x: [-95, 95], y: [-80, 80], z: [-85, 85] };
}
export function loadLimits(limitsFile?: string): Limits {
  return {
    ...defaults,
    ...(limitsFile ? limitsSchema.parse(JSON.parse(readFileSync(limitsFile, 'utf8'))) : {}),
  };
}
export function check(p: Pose, clamp = false, source?: string | Limits) {
  const pose = structuredClone(p);
  const warnings = checkAngles(
    pose.bones,
    typeof source === 'object' ? source : loadLimits(source),
    clamp,
  );
  return { pose, warnings };
}
