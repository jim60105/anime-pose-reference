// Posing shared by the headless renderer and the studio web page. Runs in browser bundles,
// so it may only import types from ./pose.js, which depends on node:fs.
import * as T from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { VRMLoaderPlugin, VRMUtils, VRMHumanBoneName, type VRM } from '@pixiv/three-vrm';
import type { Bone, Limits, Pose, Vec } from './pose.js';
import type { Joints } from './projection.js';
import { applyIK, localRotation } from './ik.js';
import { checkAngles, fitAngles } from './limits.js';

export type Avatar = {
  vrm: VRM;
  scene: T.Scene;
  legacy: boolean;
  origin: T.Vector3; // vrm.scene.position right after loading
  meshes: T.Mesh[];
  standardLights: T.Light[]; // tuned for MeshStandardMaterial: the dummy and replacement passes
  toonLights: T.Light[] | null; // MToon's reference light, only for models with MToon materials
};
export type Posed = {
  joints: Joints; // raw bones, world space, after grounding
  shift: number;
  box: T.Box3 | null; // null when `ground` is given
  solution?: ReturnType<typeof applyIK>; // bones after clamping
  solvedBones: Pose['bones']; // copy of solution.bones before clamping, {} without IK
  warnings: ReturnType<typeof checkAngles>; // IK angles only
  missingBones: string[];
};

export async function loadAvatar(url: string): Promise<Avatar> {
  const loader = new GLTFLoader().register((p) => new VRMLoaderPlugin(p));
  const gltf = await loader.loadAsync(url);
  const vrm: VRM = gltf.userData.vrm;
  if (!vrm?.humanoid) throw Error('需要 VRM 1.0 或 0.x 人形模型');
  VRMUtils.rotateVRM0(vrm);
  const scene = new T.Scene();
  const hemisphere = new T.HemisphereLight(0xfffaff, 0xd5dbe2, 1.25);
  scene.add(vrm.scene, hemisphere);
  const standardLights: T.Light[] = [hemisphere];
  for (const [x, y, z, power] of [
    [3, 5, 4, 2.1],
    [-4, 2, 2, 0.9],
    [1, 4, -4, 2.3],
  ]) {
    const light = new T.DirectionalLight(0xffffff, power);
    light.position.set(x, y, z);
    scene.add(light);
    standardLights.push(light);
  }
  const meshes: T.Mesh[] = [];
  vrm.scene.traverseVisible((node) => {
    if (node instanceof T.Mesh) {
      node.frustumCulled = false;
      meshes.push(node);
    }
  });
  let toonLights: T.Light[] | null = null;
  if (usesMToon(meshes)) {
    // MToon adds every directional light in full whatever the facing, so it expects one light at PI.
    const light = new T.DirectionalLight(0xffffff, Math.PI);
    light.position.set(1, 1.5, 2);
    scene.add(light);
    toonLights = [light];
  }
  const avatar: Avatar = {
    vrm,
    scene,
    legacy: vrm.meta.metaVersion === '0',
    origin: vrm.scene.position.clone(),
    meshes,
    standardLights,
    toonLights,
  };
  selectLights(avatar, 'model');
  return avatar;
}

/** True when any material of `meshes` is MToon, including VRM 0.x materials converted on load. */
export function usesMToon(meshes: readonly T.Mesh[]): boolean {
  return meshes.some((mesh) =>
    (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).some(
      (material) => 'isMToonMaterial' in material && material.isMToonMaterial === true,
    ),
  );
}

/**
 * Shows the lights for the model's own materials ('model') or for the replacement
 * MeshStandardMaterial passes ('replacement'). The renderer skips hidden lights.
 */
export function selectLights(
  avatar: Pick<Avatar, 'standardLights' | 'toonLights'>,
  materials: 'model' | 'replacement',
): void {
  const toon = materials === 'model' && avatar.toonLights !== null;
  for (const light of avatar.standardLights) light.visible = !toon;
  for (const light of avatar.toonLights ?? []) light.visible = toon;
}

/**
 * Applies a pose whose bones already include hand presets. Safe to call repeatedly: every call
 * starts from the rest pose and the loaded position.
 */
export function poseAvatar(
  avatar: Avatar,
  pose: Pose,
  options: { limits: Limits; clamp: boolean; ground?: number },
): Posed {
  const { vrm, scene, legacy } = avatar;
  const { limits, clamp, ground } = options;
  vrm.humanoid.resetNormalizedPose();
  vrm.scene.position.copy(avatar.origin).add(new T.Vector3(...pose.hipsOffset));
  const missingBones: string[] = [];
  function applyBones(bones: Pose['bones']) {
    for (const [name, angles] of Object.entries(bones)) {
      const node = vrm.humanoid.getNormalizedBoneNode(name as Bone);
      if (!node) {
        missingBones.push(name);
        continue;
      }
      node.quaternion.copy(localRotation(angles, legacy));
    }
  }
  applyBones(pose.bones);
  let solution: ReturnType<typeof applyIK> | undefined;
  let solvedBones: Pose['bones'] = {};
  let warnings: ReturnType<typeof checkAngles> = [];
  if (pose.ikTargets && Object.keys(pose.ikTargets).length) {
    scene.updateMatrixWorld(true);
    solution = applyIK(pose.ikTargets, (name) => vrm.humanoid.getNormalizedBoneNode(name), legacy);
    for (const [bone, angles] of Object.entries(solution.bones))
      solution.bones[bone as Bone] = fitAngles(angles, limits[bone as Bone]);
    // Copied before checkAngles clamps solution.bones in place.
    solvedBones = Object.fromEntries(
      Object.entries(solution.bones).map(([bone, angles]) => [bone, [...angles]]),
    );
    warnings = checkAngles(solution.bones, limits, clamp);
    applyBones(solution.bones);
  }
  vrm.update(0);
  scene.updateMatrixWorld(true);
  for (const mesh of avatar.meshes) if (mesh instanceof T.SkinnedMesh) mesh.skeleton.update();
  let box: T.Box3 | null = null;
  let shift: number;
  if (ground === undefined) {
    box = new T.Box3().setFromObject(vrm.scene, true);
    if (box.isEmpty()) throw Error('模型沒有幾何資料');
    shift = pose.grounding === 'auto' ? -box.min.y : 0;
    if (pose.grounding === 'auto') {
      vrm.scene.position.y -= box.min.y;
      box.translate(new T.Vector3(0, -box.min.y, 0));
      scene.updateMatrixWorld(true);
    }
  } else {
    // A fixed height skips the per-vertex bounds, e.g. while the user drags a limb.
    shift = ground;
    vrm.scene.position.y += ground;
    scene.updateMatrixWorld(true);
  }
  const joints: Joints = {};
  for (const name of Object.values(VRMHumanBoneName)) {
    const node = vrm.humanoid.getRawBoneNode(name);
    if (node) joints[name] = node.getWorldPosition(new T.Vector3()).toArray() as Vec;
  }
  return { joints, shift, box, solution, solvedBones, warnings, missingBones };
}
