import * as T from 'three';
import { bodyNames, buildGeometry, handNames, handParent } from './reference.js';
import type { Bone, Vec } from './pose.js';
export type Joints = Partial<Record<Bone, Vec>>;
export function canvas(w: number, h: number) {
  const el = document.createElement('canvas');
  el.width = w;
  el.height = h;
  return el.getContext('2d')!;
}
export const png = (el: HTMLCanvasElement) => el.toDataURL('image/png').split(',')[1];

export function project(
  joints: Joints,
  jointsRotation: number[],
  camera: T.Camera,
  width: number,
  height: number,
  reference = false,
) {
  const ctx = canvas(width, height);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, width, height);
  const point = (name: string) =>
    joints[name as Bone] ? new T.Vector3(...joints[name as Bone]!) : null;
  const depths = reference ? new Map<string, number>() : undefined;
  const projectPoint = (v: T.Vector3 | null, name: string): Vec => {
    if (!v) return [0, 0, 0];
    if (depths) depths.set(name, -v.clone().applyMatrix4(camera.matrixWorldInverse).z);
    const { x, y, z } = v.clone().project(camera);
    if (!Number.isFinite(x + y + z) || Math.abs(z) > 1) return [0, 0, 0];
    return [((x + 1) * width) / 2, ((1 - y) * height) / 2, Math.abs(x) <= 1 && Math.abs(y) <= 1 ? 1 : 0];
  };
  const head = point('head')!,
    neck = point('neck') ?? point('leftUpperArm')!.lerp(point('rightUpperArm')!, 0.5);
  const size = Math.max(0.05, neck.distanceTo(head));
  const estimated: string[] = [];
  function face(name: string, x: number, y: number, z: number) {
    const v = point(name);
    if (v) return v;
    estimated.push(name);
    return head.clone().add(new T.Vector3(x, y, z).multiplyScalar(size).applyQuaternion(headRotation));
  }
  const headRotation = new T.Quaternion().fromArray(jointsRotation);
  const body = [
    face('nose', 0, 0.95, 1.7),
    neck,
    ...bodyNames.slice(2, 14).map(point),
    face('rightEye', -0.55, 1.32, 1.3),
    face('leftEye', 0.55, 1.32, 1.3),
    face('rightEar', -1.5, 1, 0),
    face('leftEar', 1.5, 1, 0),
  ].map((v, i) => projectPoint(v, bodyNames[i]));
  const radius = Math.max(1.25, Math.min(width, height) / 150);
  function line(a: Vec, b: Vec, c: string, t: number) {
    if (!a[2] || !b[2]) return;
    ctx.strokeStyle = c;
    ctx.lineWidth = t;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
    ctx.stroke();
  }
  function dot(p: Vec, c: string, r: number) {
    if (!p[2]) return;
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.arc(p[0], p[1], r, 0, Math.PI * 2);
    ctx.fill();
  }
  const hue = (i: number) => 'hsl(' + i + ' 100% 50%)';
  const edges = [
    [1, 2],
    [1, 5],
    [2, 3],
    [3, 4],
    [5, 6],
    [6, 7],
    [1, 8],
    [8, 9],
    [9, 10],
    [1, 11],
    [11, 12],
    [12, 13],
    [1, 0],
    [0, 14],
    [14, 16],
    [0, 15],
    [15, 17],
  ];
  ctx.globalAlpha = 0.68;
  edges.forEach(([a, b], i) => line(body[a], body[b], hue(i * 20), radius * 1.55));
  ctx.globalAlpha = 1;
  body.forEach((p, i) => dot(p, hue(i * 20), radius));
  function hand(side: 'left' | 'right') {
    const all = [point(side + 'Hand')];
    const names = handNames[side];
    for (let i = 1; i < names.length; i += 4) {
      const parts = names.slice(i, i + 3).map(point);
      const [, p, d] = parts;
      all.push(...parts, d && p ? d.clone().lerp(p, -0.78) : null);
      if (p && d) estimated.push(names[i + 3]);
    }
    const points = all.map((v, i) => projectPoint(v, names[i]));
    for (let i = 1; i <= 20; i++)
      line(points[handParent(i)], points[i], hue((i - 1) * 18), radius * 0.46);
    points.forEach((p) => dot(p, '#ff3737', radius * 0.4));
    return points;
  }
  const left = hand('left'),
    right = hand('right');
  const geometry = depths
    ? buildGeometry(body, edges, left, right, depths, estimated, !joints.neck, radius)
    : undefined;
  const person = {
    pose_keypoints_2d: body.flat(),
    hand_left_keypoints_2d: left.flat(),
    hand_right_keypoints_2d: right.flat(),
    face_keypoints_2d: [],
  };
  return {
    geometry,
    image: png(ctx.canvas),
    data: { canvas_width: width, canvas_height: height, people: [person], estimated },
  };
}
