import type { Job, Output } from './backend.js';
declare global {
  interface Window {
    renderPose: (params: Omit<Job, 'model'>) => Promise<Output>;
  }
}
import * as T from 'three';
import { assignParts, material, palette, type Pass } from './materials.js';
import { canvas, project, png } from './projection.js';
import { classifyGeometry, handRect, serializeReference } from './reference.js';
import {
  capturePass,
  expandExclusion,
  instanceBounds,
  meshExclusion,
  type Evidence,
} from './occlusion.js';
import { sheet } from './sheet.js';
import type { Pose } from './pose.js';
import { diagnostics } from './ik.js';
import { loadAvatar, poseAvatar, selectLights } from './stage.js';

window.renderPose = async ({
  pose,
  mode,
  style,
  warnings,
  limits,
  clamp,
  normalX,
  normalY,
  svgReference,
  handDetail,
  skeletonOcclusion,
}) => {
  const avatar = await loadAvatar('/avatar.vrm');
  const { vrm, scene } = avatar;
  for (const mesh of avatar.meshes) assignParts(mesh, vrm);
  const posed = poseAvatar(avatar, pose, { limits, clamp });
  warnings.push(...posed.warnings);
  const { joints, shift, solution, missingBones } = posed;
  const box = posed.box!;
  const meshes = new Map<T.Mesh, T.Material | T.Material[]>(
    avatar.meshes.map((mesh) => [mesh, mesh.material]),
  );
  const head = vrm.humanoid.getRawBoneNode('head')!;
  const {
    position,
    target,
    resolution: [w, h],
    focalLengthMm,
    rollDeg,
  } = pose.camera;
  const cam = new T.PerspectiveCamera(45, w / h, 0.01, 1000);
  cam.setFocalLength(focalLengthMm);
  cam.position.set(...position);
  cam.lookAt(...target);
  cam.rotateZ(T.MathUtils.degToRad(rollDeg ?? 0));
  cam.updateMatrixWorld();
  const point = new T.Vector3();
  const screen = new T.Box3();
  const exclusions: T.Box2[] = [];
  let instances: T.Box3[] | undefined;
  let min = Infinity,
    max = -Infinity;
  for (const mesh of meshes.keys()) {
    const exclusion = skeletonOcclusion && style === 'vrm' && meshExclusion(mesh);
    if (exclusion) exclusions.push(exclusion);
    const matrix = new T.Matrix4().multiplyMatrices(cam.matrixWorldInverse, mesh.matrixWorld);
    if (skeletonOcclusion && mesh instanceof T.InstancedMesh && mesh.count)
      (instances ??= []).push(instanceBounds(mesh, matrix, cam, w, h));
    for (let i = 0; i < mesh.geometry.attributes.position.count; i++) {
      mesh.getVertexPosition(i, point).applyMatrix4(matrix);
      const distance = -point.z;
      min = Math.min(min, distance);
      max = Math.max(max, distance);
      screen.expandByPoint(point.applyMatrix4(cam.projectionMatrix));
      if (exclusion) expandExclusion(exclusion, point, distance < cam.near, w, h);
    }
  }
  const lo = screen.min,
    hi = screen.max;
  const clipped =
    lo.x < -1 || lo.y < -1 || lo.z < -1 || hi.x > 1 || hi.y > 1 || hi.z > 1 || min < cam.near;
  const ratio = (a: number, b: number) => Math.max(0, Math.min(1, b) - Math.max(-1, a)) / 2;
  const framing = {
    clipped,
    width: ratio(lo.x, hi.x),
    height: ratio(lo.y, hi.y),
    bboxFraction: ratio(lo.x, hi.x) * ratio(lo.y, hi.y),
  };
  const r = new T.WebGLRenderer({ antialias: mode === 'preview', preserveDrawingBuffer: true });
  function setPass(pass: Pass) {
    // Only the colour pass keeps the model's materials; the others use MeshStandardMaterial.
    selectLights(avatar, pass === 'color' ? 'model' : 'replacement');
    for (const [mesh, original] of meshes) {
      const make = (m: T.Material) => material(m, pass, min, max, normalX, normalY);
      mesh.material = Array.isArray(original) ? original.map(make) : make(original);
    }
  }
  const images: Output['images'] = {};
  const info = {
    id: pose.id,
    model: vrm.meta.metaVersion === '0' ? vrm.meta.title : vrm.meta.name,
    vrmVersion: vrm.meta.metaVersion,
    camera: pose.camera,
    framing,
    depthRangeM: [min, max],
    boundsM: { min: box.min.toArray(), max: box.max.toArray() },
    joints,
    missingBones,
    ...(solution && { ik: diagnostics(solution.measurements, joints, shift) }),
    warnings,
  };
  if (mode === 'preview') {
    setPass('debug');
    images.debug_sheet = sheet(r, scene, cam, box, pose);
    return { images, metadata: info };
  }
  r.setSize(w, h, false);
  const reference = svgReference || handDetail;
  const color = reference ? canvas(w, h) : undefined;
  const evidence: Evidence | undefined = skeletonOcclusion
    ? { min, max, exclusions, instances }
    : undefined;
  const scratch = evidence && canvas(w, h);
  for (const pass of ['color', 'silhouette', 'depth', 'normal', 'part_id'] as const) {
    setPass(pass === 'color' && style === 'mannequin' ? 'mannequin' : pass);
    r.setClearColor(pass === 'color' ? 0xf3f5f6 : 0);
    r.render(scene, cam);
    if (pass === 'color') color?.drawImage(r.domElement, 0, 0);
    if (scratch && evidence) {
      if (pass === 'depth') evidence.depth = capturePass(scratch, r.domElement);
      if (pass === 'part_id') evidence.parts = capturePass(scratch, r.domElement);
    }
    images[pass] = png(r.domElement);
  }
  const skeleton = project(
    joints,
    head.getWorldQuaternion(new T.Quaternion()).toArray(),
    cam,
    w,
    h,
    reference,
  );
  images.openpose = skeleton.image;
  if (evidence && skeleton.geometry) classifyGeometry(skeleton.geometry, evidence);
  const svgs: Output['svgs'] = reference ? {} : undefined;
  const skippedHands: Output['skippedHands'] = handDetail ? {} : undefined;
  if (skippedHands && color && skeleton.geometry && svgs) {
    const detail = canvas(0, 0);
    for (const side of ['left', 'right'] as const) {
      const crop = handRect(skeleton.geometry, side, w, h);
      if (typeof crop === 'string') {
        skippedHands[side] = crop;
        continue;
      }
      const { x, y, width, height, scale } = crop;
      const dest = detail.canvas;
      dest.width = width * scale;
      dest.height = height * scale;
      detail.imageSmoothingEnabled = false;
      detail.drawImage(color.canvas, x, y, width, height, 0, 0, dest.width, dest.height);
      const name = `hand-${side}` as const;
      images[name] = png(dest);
      svgs[name] = serializeReference(skeleton.geometry, dest.width, dest.height, crop);
    }
  }
  if (svgReference && color && skeleton.geometry && svgs) {
    const svg = serializeReference(skeleton.geometry, w, h);
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      color.drawImage(image, 0, 0);
      images['skeleton-overlay'] = png(color.canvas);
      svgs.skeleton = svg;
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  if (r.getContext().isContextLost()) throw Error('WebGL context lost');
  let resolved: Pose | undefined;
  if (solution) {
    const { $schema, extends: base, handPreset, ikTargets, ...fk } = pose;
    resolved = { ...fk, bones: { ...fk.bones, ...solution.bones } };
  }
  return {
    images,
    svgs,
    skippedHands,
    resolved,
    metadata: { ...info, ...skeleton.data, normalY, palette },
  };
};
