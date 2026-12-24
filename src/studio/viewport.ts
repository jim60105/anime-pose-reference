// Orbitable 3D view of the current pose. Loads the run's model, poses it with the same code as the
// headless renderer and marks the joints with an SVG overlay. Text is only written through textContent.
import * as T from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { VRMHumanBoneName, VRMUtils } from '@pixiv/three-vrm';
import { checkAngles } from '../limits.js';
import { loadAvatar, poseAvatar, type Avatar, type Posed } from '../stage.js';
import type { Current } from './protocol.js';

export type Viewport = {
  show(current: Current): Promise<Posed>;
  /**
   * Cancels pending work for states without a current pose. `waiting` tells the first run apart
   * from runs whose pose cannot be shown.
   */
  clear(waiting: boolean): void;
  setFingers(visible: boolean): void;
  dispose(): void;
};

/** Rejection of a show() call that a newer call replaced; callers ignore it. */
export class Superseded extends Error {
  constructor() {
    super('superseded');
  }
}

const limbs = ['Shoulder', 'UpperArm', 'LowerArm', 'Hand', 'UpperLeg', 'LowerLeg', 'Foot', 'Toes'];
export const bodyJoints = [
  'hips',
  'spine',
  'chest',
  'upperChest',
  'neck',
  'head',
  ...['left', 'right'].flatMap((side) => limbs.map((limb) => side + limb)),
];
export const isFinger = (name: string) => /Thumb|Index|Middle|Ring|Little/.test(name);
const fingerJoints = Object.values(VRMHumanBoneName).filter(isFinger);
const messages = {
  waiting: '等待首次出圖後顯示 3D 姿勢',
  none: '目前沒有可顯示的姿勢',
  loading: '模型載入中…',
  missing: '找不到模型檔',
  webgl: '無法建立 WebGL2，這個瀏覽器無法顯示 3D 畫面。',
};
const svgNS = 'http://www.w3.org/2000/svg';
const describe = (error: unknown) =>
  (error instanceof Error ? error.message : String(error)).slice(0, 300);

type Marker = { circle: SVGCircleElement; world: T.Vector3 | null };
type Installed = { key: string; avatar: Avatar; frame: boolean };

export function createViewport(container: HTMLElement): Viewport {
  const stage = document.createElement('div');
  stage.className = 'stage';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.classList.add('markers');
  svg.setAttribute('aria-hidden', 'true');
  const body = document.createElementNS(svgNS, 'g');
  body.dataset.group = 'body';
  const fingers = document.createElementNS(svgNS, 'g');
  fingers.dataset.group = 'fingers';
  fingers.style.display = 'none';
  svg.append(fingers, body);
  const message = document.createElement('p');
  message.className = 'stage-message';
  message.dataset.testid = 'viewport-message';
  message.setAttribute('role', 'status');
  stage.append(svg, message);
  container.append(stage);

  let installed: Installed | null = null;
  let loading: { key: string; promise: Promise<Avatar> } | null = null;
  let applied = ''; // pose inputs currently applied to the installed avatar; '' when unknown
  let last: Posed | null = null;
  let seq = 0;
  let frameRequest = 0;
  let disposed = false;
  const markers = new Map<string, Marker>();

  let renderer: T.WebGLRenderer | null = null;
  try {
    renderer = new T.WebGLRenderer({ antialias: true });
  } catch {
    // Reported by setMessage below and by every show() call.
  }
  const camera = new T.PerspectiveCamera(35, 1, 0.01, 100);
  camera.position.set(0.9, 1.3, 3.2);
  const grid = new T.GridHelper(12, 60, 0x96a5ac, 0xd5dfdf);
  grid.material.transparent = true;
  grid.material.opacity = 0.65;
  let controls: OrbitControls | null = null;
  if (renderer) {
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setClearColor(0xf4f7f6);
    renderer.domElement.dataset.testid = 'viewport-canvas';
    stage.prepend(renderer.domElement);
    controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 0.85, 0);
    controls.addEventListener('change', requestRender);
    controls.update();
    // Rendering is on demand, so a restored context needs one explicit frame.
    renderer.domElement.addEventListener('webglcontextrestored', requestRender);
  }

  function setMessage(text: string | null) {
    message.textContent = text ?? '';
    message.hidden = !text;
    const visible = !text && !!installed;
    if (renderer) renderer.domElement.hidden = !visible;
    svg.style.display = visible ? '' : 'none';
    if (visible) requestRender();
  }
  setMessage(renderer ? messages.waiting : messages.webgl);

  function requestRender() {
    if (!renderer || frameRequest || disposed) return;
    frameRequest = requestAnimationFrame(draw);
  }

  const point = new T.Vector3();
  function draw() {
    frameRequest = 0;
    const width = stage.clientWidth,
      height = stage.clientHeight;
    if (!renderer || !installed || !width || !height) return;
    renderer.render(installed.avatar.scene, camera);
    camera.updateMatrixWorld();
    for (const { circle, world } of markers.values()) {
      // Points behind the camera would project mirrored, so they are hidden instead.
      if (!world || point.copy(world).applyMatrix4(camera.matrixWorldInverse).z > -camera.near) {
        circle.style.display = 'none';
        continue;
      }
      point.copy(world).project(camera);
      circle.setAttribute('cx', (((point.x + 1) / 2) * width).toFixed(2));
      circle.setAttribute('cy', (((1 - point.y) / 2) * height).toFixed(2));
      circle.style.display = '';
    }
  }

  function resize() {
    const width = stage.clientWidth,
      height = stage.clientHeight;
    if (!renderer || !width || !height) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    requestRender();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(stage);

  function buildMarkers(avatar: Avatar) {
    markers.clear();
    body.replaceChildren();
    fingers.replaceChildren();
    for (const name of [...bodyJoints, ...fingerJoints]) {
      if (!avatar.vrm.humanoid.getRawBoneNode(name as VRMHumanBoneName)) continue;
      const circle = document.createElementNS(svgNS, 'circle');
      circle.dataset.joint = name;
      circle.setAttribute(
        'class',
        name.startsWith('left') ? 'left' : name.startsWith('right') ? 'right' : 'center',
      );
      circle.setAttribute('r', isFinger(name) ? '3' : '5');
      circle.style.display = 'none';
      (isFinger(name) ? fingers : body).append(circle);
      markers.set(name, { circle, world: null });
    }
  }

  // Each load owns its result: only the most recently requested load may install it.
  function startLoad(key: string, runId: string) {
    // The key in the query keeps FileLoader from joining an older request for the same run.
    const url = `/runs/${encodeURIComponent(runId)}/model?k=${encodeURIComponent(key)}`;
    const entry = { key, promise: loadAvatar(url) };
    loading = entry;
    entry.promise.then(
      (avatar) => {
        if (loading !== entry || disposed) return VRMUtils.deepDispose(avatar.vrm.scene);
        loading = null;
        if (installed) VRMUtils.deepDispose(installed.avatar.vrm.scene);
        installed = { key, avatar, frame: true };
        applied = '';
        last = null;
        avatar.scene.add(grid);
        buildMarkers(avatar);
        container.dataset.modelKey = key;
      },
      () => {
        if (loading === entry) loading = null;
      },
    );
    return entry.promise;
  }

  function frame(box: T.Box3) {
    const center = box.getCenter(new T.Vector3());
    const size = box.getSize(new T.Vector3());
    const radius = Math.max(size.length() / 2, 0.1);
    // Fit the height and the wider horizontal extent separately, so tall views keep the body large.
    const tangent = Math.tan(T.MathUtils.degToRad(camera.fov) / 2);
    const depth = Math.max(size.x, size.z, 0.1);
    const distance =
      Math.max(size.y / 2 / tangent, depth / 2 / (tangent * camera.aspect)) * 1.12 + depth / 2;
    // The character faces +Z; look from slightly right of the front and above.
    camera.position.copy(center).addScaledVector(new T.Vector3(0.3, 0.12, 1).normalize(), distance);
    camera.near = Math.max(0.005, distance / 200);
    camera.far = distance * 30;
    camera.updateProjectionMatrix();
    if (controls) {
      controls.minDistance = radius * 0.1;
      controls.maxDistance = distance * 8;
      controls.target.copy(center);
      controls.update();
    }
  }

  /** Poses the installed avatar like the CLI: clamp the explicit bones, then add hand presets. */
  function apply(current: Current): Posed {
    const target = installed!;
    const { limits, clamp } = current;
    const inputs = JSON.stringify([target.key, current.pose, current.presetBones, limits, clamp]);
    if (inputs !== applied || !last) {
      // Cleared first: a failure part-way leaves the avatar in an unknown pose.
      applied = '';
      last = null;
      const bones = structuredClone(current.pose.bones);
      checkAngles(bones, limits, clamp);
      const pose = { ...current.pose, bones: { ...current.presetBones, ...bones } };
      let posed: Posed;
      try {
        posed = poseAvatar(target.avatar, pose, { limits, clamp });
      } catch (error) {
        const text = '無法套用姿勢：' + describe(error);
        setMessage(text);
        throw Error(text);
      }
      if (target.frame && posed.box) {
        frame(posed.box);
        target.frame = false;
      }
      for (const [name, marker] of markers) {
        const world = posed.joints[name as keyof Posed['joints']];
        marker.world = world ? new T.Vector3(...world) : null;
        marker.circle.dataset.world = world ? world.map((v) => v.toFixed(6)).join(' ') : '';
      }
      applied = inputs;
      last = posed;
    }
    container.dataset.poseVersion = current.version;
    setMessage(null);
    return last;
  }

  async function show(current: Current): Promise<Posed> {
    const id = ++seq;
    const key = current.modelKey;
    // A pending load for another model can no longer install itself.
    if (loading && loading.key !== key) loading = null;
    if (disposed) throw new Superseded();
    if (!renderer) throw Error(messages.webgl);
    if (key === null) {
      setMessage(messages.missing);
      throw Error(messages.missing);
    }
    if (installed?.key !== key) {
      // Keep a visible character on screen while the next model loads.
      if (!installed || !message.hidden) setMessage(messages.loading);
      try {
        await (loading?.key === key ? loading.promise : startLoad(key, current.runId));
      } catch (error) {
        if (id !== seq) throw new Superseded();
        const status = (error as { response?: Response }).response?.status;
        const text = status === 404 ? messages.missing : '模型載入失敗：' + describe(error);
        setMessage(text);
        throw Error(text);
      }
      if (id !== seq || installed?.key !== key) throw new Superseded();
    }
    return apply(current);
  }

  return {
    show,
    clear(waiting) {
      seq++;
      loading = null;
      setMessage(renderer ? (waiting ? messages.waiting : messages.none) : messages.webgl);
    },
    setFingers(visible) {
      fingers.style.display = visible ? '' : 'none';
      requestRender();
    },
    dispose() {
      disposed = true;
      seq++;
      loading = null;
      cancelAnimationFrame(frameRequest);
      observer.disconnect();
      controls?.dispose();
      if (installed) VRMUtils.deepDispose(installed.avatar.vrm.scene);
      installed = null;
      grid.geometry.dispose();
      grid.material.dispose();
      renderer?.dispose();
      stage.remove();
    },
  };
}
