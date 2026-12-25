// Converts VRoid Studio .vroidpose files into pose documents. Node only: it imports values from pose.ts.
//
// Unity is left-handed. With +Y up and +Z forward the character's left is -X there and +X in VRM 1.0, so
// each rotation R becomes M R M with M = diag(-1, 1, 1), which turns (x, y, z, w) into (x, -y, -z, w).
// Both rigs rest in a world-aligned T-pose, so no per-bone correction is applied.
import { basename } from 'node:path';
import { Quaternion } from 'three';
import { z } from 'zod';
import { localAngles } from './ik.js';
import { fitAngles } from './limits.js';
import { expand, loadLimits, type Bone, type Pose, type Vec } from './pose.js';

export const vroidBones = [
  'Hips',
  'Spine',
  'Chest',
  'UpperChest',
  'Neck',
  'Head',
  'LeftShoulder',
  'LeftUpperArm',
  'LeftLowerArm',
  'LeftHand',
  'RightShoulder',
  'RightUpperArm',
  'RightLowerArm',
  'RightHand',
  'LeftUpperLeg',
  'LeftLowerLeg',
  'LeftFoot',
  'LeftToes',
  'RightUpperLeg',
  'RightLowerLeg',
  'RightFoot',
  'RightToes',
] as const;
export const vroidHands = {
  Natural: 'relaxed',
  Grip: 'fist',
  V: 'peace',
  Open: 'open',
  Index: 'point',
  Good: 'fist',
} as const;
/** Thumb angles for VRoid's thumbs-up, left hand; the right hand uses [x, -y, -z]. Fitted by eye on a spec-compliant VRM. */
export const vroidGoodThumb = {
  ThumbMetacarpal: [0, -15, 0],
  ThumbProximal: [0, 0, 0],
  ThumbDistal: [0, 0, 0],
} as const;
export type VroidOptions = {
  id: string;
  description: string;
  camera: Pose['camera'];
  schema?: string; // written as `$schema` when given
};

type Rotation = { x: number; y: number; z: number; w: number };
const magnitude = ({ x, y, z, w }: Rotation) => Math.hypot(x, y, z, w);
const quaternion = z
  .looseObject({ x: z.number(), y: z.number(), z: z.number(), w: z.number() })
  .refine((q) => magnitude(q) > 1e-6 && Number.isFinite(magnitude(q)), {
    message: '四元數長度為零或超出數值範圍',
  });
const hand = (prefix: 'L' | 'R') =>
  z.string().regex(new RegExp(`^${prefix}_(${Object.keys(vroidHands).join('|')})$`));
const weight = z.number().min(0).max(1);
const vroidSchema = z.looseObject({
  Version: z.literal(1),
  LeftHandAnimationName: hand('L'),
  LeftHandAnimationWeight: weight,
  RightHandAnimationName: hand('R'),
  RightHandAnimationWeight: weight,
  BoneDefinition: z.looseObject(
    Object.fromEntries(vroidBones.map((b) => [b, quaternion])) as Record<
      (typeof vroidBones)[number],
      typeof quaternion
    >,
  ),
});

// `|| 0` turns -0 into 0.
const round = (v: readonly number[]) => v.map((a) => Math.round(a * 1000) / 1000 || 0) as Vec;

function toAngles(v: Rotation, bone: Bone, limits: ReturnType<typeof loadLimits>): Vec {
  // Three's normalize() squares the components and would overflow to a zero quaternion.
  const n = magnitude(v);
  const q = new Quaternion(v.x / n, -v.y / n, -v.z / n, v.w / n);
  return round(fitAngles(localAngles(q, false), limits[bone]));
}

/**
 * A full weight keeps the built-in preset. Pose files have no weight field, so a partial weight scales
 * the finger angles from a flat T-pose hand and writes them as explicit bones.
 */
function convertHand(side: 'left' | 'right', name: string, weight: number) {
  if (weight === 0) return { bones: {} };
  const shape = name.slice(2) as keyof typeof vroidHands;
  const preset = vroidHands[shape];
  const bones: Pose['bones'] =
    weight === 1 ? {} : expand({ handPreset: { [side]: preset }, bones: {} } as unknown as Pose);
  if (shape === 'Good')
    for (const [joint, [x, y, z]] of Object.entries(vroidGoodThumb))
      bones[(side + joint) as Bone] = side === 'left' ? [x, y, z] : [x, -y, -z];
  for (const [bone, angles] of Object.entries(bones))
    bones[bone as Bone] = round(angles.map((a) => a * weight));
  return { preset: weight === 1 ? preset : undefined, bones };
}

/** Converts a parsed .vroidpose value into a pose document in output key order. Throws ZodError on bad input. */
export function convertVroid(
  input: unknown,
  { id, description, camera, schema }: VroidOptions,
): Record<string, unknown> {
  const source = vroidSchema.parse(input);
  const limits = loadLimits();
  const bones: Pose['bones'] = {};
  for (const key of vroidBones) {
    const bone = (key[0].toLowerCase() + key.slice(1)) as Bone;
    bones[bone] = toAngles(source.BoneDefinition[key], bone, limits);
  }
  const left = convertHand('left', source.LeftHandAnimationName, source.LeftHandAnimationWeight);
  const right = convertHand('right', source.RightHandAnimationName, source.RightHandAnimationWeight);
  const handPreset = {
    ...(left.preset && { left: left.preset }),
    ...(right.preset && { right: right.preset }),
  };
  return {
    ...(schema && { $schema: schema }),
    schemaVersion: '1.0',
    id,
    description,
    eulerOrder: 'XYZ',
    grounding: 'auto',
    hipsOffset: [0, 0, 0],
    ...(Object.keys(handPreset).length && { handPreset }),
    bones: { ...bones, ...left.bones, ...right.bones },
    camera: structuredClone(camera),
  };
}

/** Pose ID derived from a file name: extension removed, lower case, runs outside [a-z0-9] become '-'. */
export function defaultId(file: string): string {
  const id = basename(file)
    .replace(/\.vroidpose$/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100);
  if (!id) throw Error('無法從檔名產生姿勢 ID，請以 --id 指定');
  return id;
}
