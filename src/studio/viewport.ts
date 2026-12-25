// Orbitable 3D view of the current pose. Loads the run's model, poses it with the same code as the
// headless renderer and marks the joints with an SVG overlay. A selected joint gets a rotation control
// whose drags become bone edits; with the move tool, wrists and ankles are dragged and the limb is
// solved with the CLI's two-bone IK. A perspective view and three orthographic views are offered.
// Text is only written through textContent.
import * as T from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { VRMHumanBoneName, VRMUtils } from '@pixiv/three-vrm';
import { editedAngles, releasedTargets, solvedReference, type TargetKey } from '../edits.js';
import {
  bendDirection,
  chains,
  clampToPlane,
  localAngles,
  targetFromWorld,
  type Axis,
  type ChainKey,
} from '../ik.js';
import { checkAngles } from '../limits.js';
import type { Bone, Limits, Pose, Vec } from '../pose.js';
import { loadAvatar, poseAvatar, type Avatar, type Posed } from '../stage.js';
import type { Current } from './protocol.js';
import type { Edits } from './state.js';

export type Warning = ReturnType<typeof checkAngles>[number];
/** Limit warnings of the bones a drag wrote, judged before clamping so a clamped drag still warns. */
export type EditWarnings = Partial<Record<Bone, Warning[]>>;
export type ViewportHandlers = {
  /** The user picked a joint in the 3D view, or the selection was dropped (null). */
  onSelect(bone: Bone | null): void;
  onEditStart(): void;
  /** Temporary edits while dragging; the view already shows them. */
  onEdit(edits: Edits, posed: Posed, warnings: EditWarnings): void;
  /** `edits` is null when the drag changed nothing or was cancelled; `posed` is null if posing failed. */
  onEditEnd(edits: Edits | null, posed: Posed | null, warnings: EditWarnings): void;
};

export type Viewport = {
  /** Loads the model when needed, then poses `current` with `edits`. */
  show(current: Current, edits?: Edits): Promise<Posed>;
  /**
   * Poses the installed model: edits replace `pose.bones`, released IK targets are dropped, then the
   * angles are checked and hand presets added like the CLI. `ground` fixes the height instead of
   * grounding the posed model again.
   */
  pose(current: Current, edits: Edits, options?: { ground?: number }): Posed;
  /** Returns the joint actually selected: null while editing is paused or the bone is missing. */
  select(bone: Bone | null): Bone | null;
  /**
   * Cancels pending work for states without a current pose. `waiting` tells the first run apart
   * from runs whose pose cannot be shown.
   */
  clear(waiting: boolean): void;
  setFingers(visible: boolean): void;
  /**
   * Turns editing off and on, e.g. while a save is in flight. Off cancels a drag and hides the
   * rotation control but remembers the joint; on shows the control again.
   */
  setEditable(editable: boolean): void;
  /** Switches the camera; a drag in progress is cancelled. Pose and edits stay as they are. */
  setView(view: ViewName): void;
  /** Move drags wrists and ankles; other joints, and every joint with rotate, get the rings. */
  setTool(tool: Tool): void;
  dispose(): void;
};
export type ViewName = '3d' | 'front' | 'side' | 'top';
export type Tool = 'move' | 'rotate';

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
export const fingerJoints: string[] = Object.values(VRMHumanBoneName).filter(isFinger);
const messages = {
  waiting: '等待首次出圖，出圖後會顯示 3D 姿勢',
  none: '目前沒有可顯示的姿勢',
  loading: '模型載入中…',
  missing: '找不到模型檔',
  webgl: '無法建立 WebGL2，因此這個瀏覽器無法顯示 3D 畫面。',
};
const svgNS = 'http://www.w3.org/2000/svg';
const describe = (error: unknown) =>
  (error instanceof Error ? error.message : String(error)).slice(0, 300);

type Marker = { circle: SVGCircleElement; world: T.Vector3 | null };
type Installed = { key: string; avatar: Avatar; frame: boolean };
type RotateDrag = {
  kind: 'rotate';
  bone: Bone;
  node: T.Object3D;
  current: Current;
  start: Edits; // edits before the drag
  temp: Edits; // start plus everything this drag wrote
  previous: Vec; // branch reference for editedAngles, fixed for the whole drag
  initial: Vec; // the bone's shown angles at the start, in editedAngles form
  ground: number;
  warnings: EditWarnings;
  changed: boolean;
  cancelled: boolean;
};
/** A drag of a wrist or ankle, on its marker (`direct`) or on a single-axis arrow (`axis`). */
type MoveDrag = {
  kind: 'move';
  source: 'direct' | 'axis';
  key: ChainKey;
  bone: Bone; // the end bone
  pair: [Bone, Bone]; // upper and middle bone, the only ones written
  current: Current;
  start: Edits; // edits before the drag
  base: Edits; // start plus the solved angles of an IK-driven limb: the posing the solve starts from
  temp: Edits;
  initial: Partial<Record<Bone, Vec>>; // the pair's shown angles at the start, in editedAngles form
  previous: Partial<Record<Bone, Vec>>; // branch reference of each pair bone, fixed for the drag
  ground: number;
  origin: T.Vector3; // end position at the press (normalized bones, world space)
  plane: T.Plane; // drag plane through `origin`
  anchor: T.Vector3 | null; // pointer on the plane at the press; null for arrow drags
  root: T.Vector3;
  lengths: [number, number];
  pole: Vec; // bend direction in hips space, fixed for the drag
  axis: Axis | null; // fixed axis of a 2D view
  desired: T.Vector3 | null; // newest end position not solved yet
  warnings: EditWarnings;
  changed: boolean;
  cancelled: boolean;
};
type Drag = RotateDrag | MoveDrag;
// One pointer gesture on the stage; `gizmo` when it started on the control, `direct` when it drags a
// wrist or ankle marker.
type Gesture = {
  id: number;
  type: string;
  x: number;
  y: number;
  gizmo: boolean;
  direct: boolean;
  moved: boolean;
};
type View = {
  camera: T.PerspectiveCamera | T.OrthographicCamera;
  controls: OrbitControls | null;
  axis: Axis | null; // fixed world axis of a 2D view
  direction: T.Vector3; // from the target towards the camera
  half: number; // half the visible height of an orthographic view at zoom 1
  fitted: boolean;
};

/** End bone of each limb that the move tool drags, with its IK chain. */
const ends: Partial<Record<string, ChainKey>> = {
  leftHand: 'leftWrist',
  rightHand: 'rightWrist',
  leftFoot: 'leftAnkle',
  rightFoot: 'rightAnkle',
};
const axisVectors: Record<Axis, T.Vector3> = {
  x: new T.Vector3(1, 0, 0),
  y: new T.Vector3(0, 1, 0),
  z: new T.Vector3(0, 0, 1),
};

const clickSlop = 4; // px a press may move and still count as a click
const pickRadius = 14; // px around a marker that selects it
const overlapSlop = 2; // px within the nearest distance that count as the same spot

const sameAngles = (a: Vec | undefined, b: Vec | undefined) =>
  !!a && !!b && a.every((v, i) => v === b[i]);
/** Warnings of an edit, judged on the unclamped value so clamping still reports the limit. */
function limitWarnings(bone: Bone, angles: Vec, previous: Vec, limits: Limits, clamp: boolean) {
  return checkAngles({ [bone]: editedAngles(bone, angles, previous, limits, false) }, limits, clamp);
}
/** Angles the 3D view shows for an explicit or preset bone: edits, else the checked file value. */
function shownAngles(current: Current, edits: Edits, bone: Bone): Vec {
  const edited = edits[bone];
  if (edited) return edited;
  const explicit = current.pose.bones[bone];
  if (explicit) {
    const bones = { [bone]: [...explicit] as Vec };
    checkAngles(bones, current.limits, current.clamp);
    return bones[bone]!;
  }
  return current.presetBones[bone] ?? [0, 0, 0];
}
/** The pose to solve: edits replace `pose.bones`, released targets are dropped, `extra` is added. */
function posing(current: Current, edits: Edits, extra: Pose['ikTargets'] = {}): Pose {
  const { limits, clamp } = current;
  const bones = structuredClone({ ...current.pose.bones, ...edits });
  checkAngles(bones, limits, clamp);
  const released: string[] = releasedTargets(current.pose.ikTargets, edits);
  const kept =
    current.pose.ikTargets &&
    Object.fromEntries(
      Object.entries(current.pose.ikTargets).filter(([key]) => !released.includes(key)),
    );
  const ikTargets = Object.keys(extra).length ? { ...kept, ...extra } : kept;
  return { ...current.pose, ikTargets, bones: { ...current.presetBones, ...bones } };
}

export function createViewport(container: HTMLElement, handlers: ViewportHandlers): Viewport {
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
  container.dataset.view = '3d';

  let installed: Installed | null = null;
  let loading: { key: string; promise: Promise<Avatar> } | null = null;
  let requested: string | null = null; // model key of the newest show() call
  let applied = ''; // pose inputs currently applied to the installed avatar; '' when unknown
  let last: Posed | null = null;
  let lastCurrent: Current | null = null;
  let lastEdits: Edits = {};
  let selected: Bone | null = null;
  let drag: Drag | null = null;
  let gesture: Gesture | null = null;
  let committed = false; // the last gizmo drag wrote an edit
  const pointers = new Set<number>();
  let seq = 0;
  let frameRequest = 0;
  let disposed = false;
  let editable = true;
  let tool: Tool = 'move';
  const markers = new Map<string, Marker>();

  let renderer: T.WebGLRenderer | null = null;
  try {
    renderer = new T.WebGLRenderer({ antialias: true });
  } catch {
    // Reported by setMessage below and by every show() call.
  }
  const perspective = new T.PerspectiveCamera(35, 1, 0.01, 100);
  perspective.position.set(0.9, 1.3, 3.2);
  const views: Record<ViewName, View> = {
    '3d': {
      camera: perspective,
      controls: null,
      axis: null,
      direction: new T.Vector3(),
      half: 1,
      fitted: true,
    },
    // The side view looks at the character's right side, like the four-view sheet.
    front: ortho('z', [0, 0, 1], [0, 1, 0]),
    side: ortho('x', [-1, 0, 0], [0, 1, 0]),
    top: ortho('y', [0, 1, 0], [0, 0, -1]),
  };
  function ortho(axis: Axis, direction: Vec, up: Vec): View {
    const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.01, 100);
    // OrbitControls reads the up direction once, when it is created.
    camera.up.set(...up);
    camera.position
      .set(...direction)
      .multiplyScalar(3)
      .add(new T.Vector3(0, 0.85, 0));
    return {
      camera,
      controls: null,
      axis,
      direction: new T.Vector3(...direction),
      half: 1,
      fitted: false,
    };
  }
  let view = views['3d'];
  let aspect = 1;
  let lastBox: T.Box3 | null = null; // newest grounded bounds, for fitting the 2D views
  const grid = new T.GridHelper(12, 60, 0x96a5ac, 0xd5dfdf);
  grid.material.transparent = true;
  grid.material.opacity = 0.65;
  // Empty object at the selected wrist or ankle that the single-axis arrows move.
  const proxy = new T.Object3D();
  let transform: TransformControls | null = null;
  if (renderer) {
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setClearColor(0xf4f7f6);
    renderer.domElement.dataset.testid = 'viewport-canvas';
    stage.prepend(renderer.domElement);
    for (const each of Object.values(views)) {
      const controls = new OrbitControls(each.camera, renderer.domElement);
      controls.target.set(0, 0.85, 0);
      controls.addEventListener('change', requestRender);
      if (each.axis) {
        // 2D views never rotate; a drag on empty space pans instead.
        controls.enableRotate = false;
        controls.mouseButtons.LEFT = T.MOUSE.PAN;
        controls.touches.ONE = T.TOUCH.PAN;
        controls.minZoom = 0.2;
        controls.maxZoom = 40;
      }
      controls.enabled = each === view;
      controls.update();
      each.controls = controls;
    }
    // Rendering is on demand, so a restored context needs one explicit frame.
    renderer.domElement.addEventListener('webglcontextrestored', requestRender);
    transform = new TransformControls(perspective, renderer.domElement);
    transform.setMode('rotate');
    transform.setSpace('local');
    transform.setSize(0.8);
    // The invisible centre sphere would swallow clicks on markers next to the selected joint.
    transform.showXYZE = false;
    // The handles and their hit areas only move when a frame is drawn.
    transform.addEventListener('change', requestRender);
    transform.addEventListener('mouseDown', startDrag);
    transform.addEventListener('objectChange', moveDrag);
    transform.addEventListener('mouseUp', endDrag);
  }

  function setMessage(text: string | null) {
    if (text) cancelDrag();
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
    const camera = view.camera;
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
    aspect = width / height;
    for (const each of Object.values(views)) project(each);
    requestRender();
  }
  function project({ camera, half }: View) {
    if (camera instanceof T.PerspectiveCamera) camera.aspect = aspect;
    else {
      camera.left = -half * aspect;
      camera.right = half * aspect;
      camera.top = half;
      camera.bottom = -half;
    }
    camera.updateProjectionMatrix();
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
        // The bone nodes of the old model go away with it.
        cancelDrag();
        setSelected(null, true);
        if (installed) VRMUtils.deepDispose(installed.avatar.vrm.scene);
        installed = { key, avatar, frame: true };
        applied = '';
        last = null;
        lastCurrent = null;
        avatar.scene.add(grid, proxy);
        if (transform) avatar.scene.add(transform.getHelper());
        buildMarkers(avatar);
        container.dataset.modelKey = key;
      },
      () => {
        if (loading === entry) loading = null;
      },
    );
    return entry.promise;
  }

  /** Distance at which the perspective camera shows the whole box. */
  function fitDistance(size: T.Vector3) {
    // Fit the height and the wider horizontal extent separately, so tall views keep the body large.
    const tangent = Math.tan(T.MathUtils.degToRad(perspective.fov) / 2);
    const depth = Math.max(size.x, size.z, 0.1);
    return Math.max(size.y / 2 / tangent, depth / 2 / (tangent * perspective.aspect)) * 1.12 + depth / 2;
  }
  function frame(box: T.Box3) {
    const camera = perspective;
    const center = box.getCenter(new T.Vector3());
    const size = box.getSize(new T.Vector3());
    const radius = Math.max(size.length() / 2, 0.1);
    const distance = fitDistance(size);
    // The character faces +Z; look from slightly right of the front and above.
    camera.position.copy(center).addScaledVector(new T.Vector3(0.3, 0.12, 1).normalize(), distance);
    camera.near = Math.max(0.005, distance / 200);
    camera.far = distance * 30;
    camera.updateProjectionMatrix();
    const controls = views['3d'].controls;
    if (controls) {
      controls.minDistance = radius * 0.1;
      controls.maxDistance = distance * 8;
      controls.target.copy(center);
      controls.update();
    }
  }
  /** Fits an orthographic view to the box; later pans and zooms are the user's. */
  function fit(each: View, box: T.Box3) {
    const camera = each.camera as T.OrthographicCamera;
    const center = box.getCenter(new T.Vector3());
    const size = box.getSize(new T.Vector3());
    const [across, upward] = { x: [size.z, size.y], y: [size.x, size.z], z: [size.x, size.y] }[
      each.axis!
    ];
    each.half = Math.max(upward / 2, across / 2 / aspect, 0.1) * 1.12;
    // About the 3D framing distance: TransformControls turns rings at a speed that depends on it.
    const distance = fitDistance(size);
    camera.position.copy(center).addScaledVector(each.direction, distance);
    camera.near = 0.01;
    camera.far = distance * 30;
    camera.zoom = 1;
    project(each);
    each.controls?.target.copy(center);
    each.controls?.update();
    each.fitted = true;
  }

  /** Poses the installed avatar like the CLI: clamp the explicit bones, then add hand presets. */
  function apply(current: Current, edits: Edits = {}, ground?: number): Posed {
    const target = installed;
    if (!target || target.key !== current.modelKey) throw Error('模型尚未載入');
    const { limits, clamp } = current;
    const inputs = JSON.stringify([
      target.key,
      current.pose,
      current.presetBones,
      limits,
      clamp,
      edits,
      ground ?? null,
    ]);
    if (inputs !== applied || !last) {
      // Cleared first: a failure part-way leaves the avatar in an unknown pose.
      applied = '';
      last = null;
      const pose = posing(current, edits);
      let posed: Posed;
      try {
        posed = poseAvatar(target.avatar, pose, { limits, clamp, ground });
      } catch (error) {
        const text = '無法套用姿勢：' + describe(error);
        setMessage(text);
        throw Error(text);
      }
      if (posed.box) {
        lastBox = posed.box.clone();
        if (target.frame) {
          frame(posed.box);
          // A new model is fitted again in each 2D view, the next time it is shown.
          for (const each of Object.values(views)) if (each.axis) each.fitted = false;
          target.frame = false;
        }
        if (view.axis && !view.fitted) fit(view, posed.box);
      }
      for (const [name, marker] of markers) {
        const world = posed.joints[name as keyof Posed['joints']];
        marker.world = world ? new T.Vector3(...world) : null;
        marker.circle.dataset.world = world ? world.map((v) => v.toFixed(6)).join(' ') : '';
      }
      applied = inputs;
      last = posed;
    }
    lastCurrent = current;
    lastEdits = edits;
    container.dataset.poseVersion = current.version;
    // The arrows follow the limb, except while they are the ones being dragged.
    if (!transform?.dragging) placeProxy();
    setMessage(null);
    return last;
  }

  const normalized = (bone: string) =>
    installed?.avatar.vrm.humanoid.getNormalizedBoneNode(bone as VRMHumanBoneName) ?? null;
  function placeProxy() {
    const node = selected && ends[selected] ? normalized(selected) : null;
    if (!node) return;
    node.getWorldPosition(proxy.position);
    proxy.updateMatrixWorld();
  }

  // Editing is only offered while the installed model is the one last asked for and visible, so a
  // drag can never be computed on a model that is about to be replaced.
  const interactive = () =>
    editable && !!installed && !!transform && requested === installed.key && message.hidden && !disposed;

  function setSelected(bone: Bone | null, notify = false) {
    cancelDrag();
    const node = bone && interactive() ? normalized(bone) : null;
    const changed = selected !== (node ? bone : null);
    selected = node ? bone : null;
    configureControl();
    for (const [name, { circle }] of markers) circle.classList.toggle('selected', name === selected);
    requestRender();
    if (notify && changed) handlers.onSelect(selected);
  }

  /**
   * Attaches the control for the selected joint: single-axis arrows for a wrist or ankle with the
   * move tool, rotation rings otherwise. `data-control` on the stage names the mode and the axes.
   */
  function configureControl() {
    if (!transform) return;
    const node = selected && editable ? normalized(selected) : null;
    if (!node) {
      transform.detach();
      stage.dataset.control = '';
      requestRender();
      return;
    }
    if (tool === 'move' && ends[selected!]) {
      transform.setMode('translate');
      transform.setSpace('world');
      // Free movement comes from dragging the marker. Hiding the plane handles also hides the central
      // XYZ handle, whose name contains XY.
      transform.showXY = transform.showYZ = transform.showXZ = false;
      // A 2D view never offers its fixed axis.
      transform.showX = view.axis !== 'x';
      transform.showY = view.axis !== 'y';
      transform.showZ = view.axis !== 'z';
      placeProxy();
      transform.attach(proxy);
    } else {
      // Hidden axes would hide their rings too.
      transform.showX = transform.showY = transform.showZ = true;
      transform.showXY = transform.showYZ = transform.showXZ = true;
      transform.setMode('rotate');
      transform.setSpace('local');
      transform.attach(node);
    }
    const shown = (['x', 'y', 'z'] as const).filter(
      (axis) => transform![`show${axis.toUpperCase() as 'X' | 'Y' | 'Z'}`],
    );
    stage.dataset.control = [transform.mode, ...shown].join(' ');
    requestRender();
  }

  /** Ends a drag without keeping its edits. Safe to call at any time. */
  function cancelDrag() {
    if (!drag) return;
    drag.cancelled = true;
    // pointerUp dispatches mouseUp, which restores the pose and reports the end.
    if (transform?.dragging) transform.pointerUp({ x: 0, y: 0, button: 0 } as unknown as PointerEvent);
    // Without an axis pointerUp skips mouseUp; finish here so the page never stays in a drag.
    endDrag();
  }

  function startDrag() {
    if (transform?.mode === 'translate') {
      if (selected) startMove(selected, 'axis');
      return;
    }
    const node = transform?.object;
    const bone = selected;
    const current = lastCurrent;
    if (!node || !bone || !current || !last || !installed || !interactive()) return;
    const { limits, clamp } = current;
    const start = lastEdits;
    const temp: Edits = { ...start };
    const warnings: EditWarnings = {};
    // An IK-driven limb starts from its solved angles, so the arm does not jump. solvedBones holds
    // the fitted but unclamped angles; each is its own branch reference.
    const targets = current.pose.ikTargets ?? {};
    const released = releasedTargets(targets, start);
    for (const key of Object.keys(chains) as TargetKey[]) {
      const pair: readonly Bone[] = chains[key].slice(0, 2);
      if (!targets[key] || released.includes(key) || !pair.includes(bone)) continue;
      for (const name of pair) {
        const solved = last.solvedBones[name];
        if (!solved) continue;
        temp[name] = editedAngles(name, solved, solved, limits, clamp);
        warnings[name] = limitWarnings(name, solved, solved, limits, clamp);
      }
    }
    const previous = temp[bone] ?? current.pose.bones[bone] ?? current.presetBones[bone] ?? [0, 0, 0];
    const legacy = installed.avatar.legacy;
    drag = {
      kind: 'rotate',
      bone,
      node,
      current,
      start,
      temp,
      previous,
      initial: editedAngles(bone, localAngles(node.quaternion, legacy), previous, limits, clamp),
      ground: last.shift,
      warnings,
      changed: false,
      cancelled: false,
    };
    handlers.onEditStart();
  }

  function moveDrag() {
    const active = drag;
    if (active?.kind === 'move') {
      // A press within the click slop solves nothing, so a click never shows a temporary edit.
      if (gesture?.moved) queueMove(active, proxy.position.clone());
      return;
    }
    if (!active || active.cancelled || !installed) return;
    const { bone, previous, current } = active;
    const { limits, clamp } = current;
    const raw = localAngles(active.node.quaternion, installed.avatar.legacy);
    // A new object per step, so snapshots handed out earlier never change.
    active.temp = { ...active.temp, [bone]: editedAngles(bone, raw, previous, limits, clamp) };
    active.warnings = { ...active.warnings, [bone]: limitWarnings(bone, raw, previous, limits, clamp) };
    active.changed = true;
    let posed: Posed;
    try {
      // The height stays fixed while dragging; grounding runs once on release.
      posed = apply(current, active.temp, active.ground);
    } catch {
      return; // apply already shows the reason
    }
    handlers.onEdit(active.temp, posed, active.warnings);
  }

  function endDrag() {
    const ended = drag;
    if (ended?.kind === 'move') return endMove(ended);
    drag = null;
    if (!ended) return;
    // A press that stayed within the click slop is a click, even if jitter turned the bone a little.
    const keep =
      !ended.cancelled &&
      ended.changed &&
      !!gesture?.moved &&
      !sameAngles(ended.temp[ended.bone], ended.initial);
    committed = keep;
    let posed: Posed | null = null;
    try {
      posed = installed ? apply(ended.current, keep ? ended.temp : ended.start) : null;
    } catch {
      // apply already shows the reason
    }
    handlers.onEditEnd(keep ? ended.temp : null, posed, keep ? ended.warnings : {});
  }

  // ---- Move drags ----------------------------------------------------------------------------

  const raycaster = new T.Raycaster();
  /** Where the pointer's ray meets `plane`, or null when it runs parallel or the plane is behind. */
  function onPlane(event: PointerEvent, plane: T.Plane) {
    const { x, y, width, height } = pointerOnCanvas(event);
    view.camera.updateMatrixWorld();
    raycaster.setFromCamera(new T.Vector2((x / width) * 2 - 1, -(y / height) * 2 + 1), view.camera);
    return raycaster.ray.intersectPlane(plane, new T.Vector3());
  }

  /**
   * Starts dragging the end of a limb. The drag plane goes through the end, normal to the fixed axis
   * of a 2D view or to the viewing direction in 3D. Returns false when the drag cannot start.
   */
  function startMove(bone: Bone, source: MoveDrag['source'], event?: PointerEvent): boolean {
    const key = ends[bone];
    const current = lastCurrent;
    if (!key || !current || !last || !installed || !interactive()) return false;
    const [upperName, lowerName] = chains[key];
    const [upper, lower, end, hips] = [upperName, lowerName, bone, 'hips'].map(normalized);
    if (!upper || !lower || !end || !hips) return false;
    const { limits, clamp } = current;
    const legacy = installed.avatar.legacy;
    const start = lastEdits;
    const base: Edits = { ...start };
    const initial: MoveDrag['initial'] = {};
    const previous: MoveDrag['previous'] = {};
    // An IK-driven limb starts from its solved angles, like a rotation, so the press does not jump.
    const targets = current.pose.ikTargets ?? {};
    const driven = !!targets[key] && !releasedTargets(targets, start).includes(key);
    for (const name of [upperName, lowerName]) {
      const solved = driven ? last.solvedBones[name] : undefined;
      const shown = solved ?? shownAngles(current, start, name);
      initial[name] = editedAngles(name, shown, shown, limits, clamp);
      previous[name] = shown;
      if (solved) base[name] = initial[name];
    }
    const at = (node: T.Object3D) => node.getWorldPosition(new T.Vector3());
    const root = at(upper),
      middle = at(lower),
      origin = at(end);
    const toHips = (direction: T.Vector3) =>
      new T.Vector3(...targetFromWorld(hips, origin, direction, legacy).poleDirection);
    // The current bend is kept for the whole drag, so jitter never flips the elbow or knee.
    const bend = bendDirection(root, middle, origin);
    let pole = bend ? toHips(bend) : null;
    if (!pole) {
      // A straight limb bends the elbow backwards and the knee forwards. When the limb itself points
      // that way, the elbow goes down and the knee up, or down for a leg stretched backwards.
      const along = toHips(origin.clone().sub(root)).normalize();
      const arm = key.endsWith('Wrist');
      pole = new T.Vector3(0, 0, arm ? -1 : 1);
      if (pole.clone().cross(along).length() < 0.25) pole.set(0, arm ? -1 : along.z >= 0 ? 1 : -1, 0);
    }
    const axis = view.axis;
    const normal = axis ? axisVectors[axis].clone() : view.camera.getWorldDirection(new T.Vector3());
    const plane = new T.Plane().setFromNormalAndCoplanarPoint(normal, origin);
    const anchor = event ? onPlane(event, plane) : null;
    if (event && !anchor) return false;
    drag = {
      kind: 'move',
      source,
      key,
      bone,
      pair: [upperName, lowerName],
      current,
      start,
      base,
      temp: { ...base },
      initial,
      previous,
      ground: last.shift,
      origin,
      plane,
      anchor,
      root,
      lengths: [root.distanceTo(middle), middle.distanceTo(origin)],
      pole: pole.toArray() as Vec,
      axis,
      desired: null,
      warnings: {},
      changed: false,
      cancelled: false,
    };
    handlers.onEditStart();
    return true;
  }

  let moveFrame = 0;
  /** Solves at most once per animation frame, with the newest position. */
  function queueMove(active: MoveDrag, desired: T.Vector3) {
    if (drag !== active || active.cancelled) return;
    active.desired = desired;
    if (!moveFrame) moveFrame = requestAnimationFrame(runMove);
  }
  function runMove() {
    moveFrame = 0;
    const active = drag;
    if (active?.kind === 'move' && !active.cancelled && active.desired) solveMove(active);
  }

  /** Solves the limb for the pending end position and shows the rounded, checked angles. */
  function solveMove(active: MoveDrag) {
    const desired = active.desired;
    active.desired = null;
    const hips = normalized('hips');
    if (!desired || !installed || !hips) return;
    const { current, axis, origin } = active;
    const { limits, clamp } = current;
    let target = desired;
    if (axis) {
      // Only the two in-plane coordinates may change; the end stops where the limb still reaches.
      target.setComponent('xyz'.indexOf(axis), origin.getComponent('xyz'.indexOf(axis)));
      target = clampToPlane(active.root, active.lengths, target, axis);
    }
    // The hips and the target both include the fixed ground shift, so the offset is unaffected.
    const { offset } = targetFromWorld(hips, target, new T.Vector3(), installed.avatar.legacy);
    const goal = { relativeTo: 'hips' as const, offset, poleDirection: active.pole };
    let posed: Posed;
    // The avatar no longer shows what apply() remembers.
    applied = '';
    last = null;
    try {
      // Unclamped, so solvedBones is the exact solution; clamping happens in editedAngles.
      posed = poseAvatar(installed.avatar, posing(current, active.base, { [active.key]: goal }), {
        limits,
        clamp: false,
        ground: active.ground,
      });
    } catch {
      // Restores the pose of the press; the limb could not be solved.
      cancelDrag();
      return;
    }
    const temp: Edits = { ...active.temp };
    const warnings: EditWarnings = { ...active.warnings };
    for (const name of active.pair) {
      const solved = posed.solvedBones[name];
      if (!solved) continue;
      const previous = solvedReference(name, solved, active.previous[name]!, limits);
      temp[name] = editedAngles(name, solved, previous, limits, clamp);
      warnings[name] = limitWarnings(name, solved, previous, limits, clamp);
    }
    active.temp = temp;
    active.warnings = warnings;
    active.changed = true;
    let shown: Posed;
    try {
      // The view poses the stored angles, so it matches the saved file.
      shown = apply(current, temp, active.ground);
    } catch {
      return; // apply already shows the reason
    }
    handlers.onEdit(temp, shown, warnings);
  }

  function endMove(ended: MoveDrag) {
    cancelAnimationFrame(moveFrame);
    moveFrame = 0;
    // The last pointer position counts, even when its frame has not come yet.
    if (!ended.cancelled && ended.desired) solveMove(ended);
    if (drag !== ended) return; // the solve failed and cancelled the drag
    drag = null;
    const keep =
      !ended.cancelled &&
      ended.changed &&
      !!gesture?.moved &&
      ended.pair.some((name) => !sameAngles(ended.temp[name], ended.initial[name]));
    committed = keep;
    let posed: Posed | null = null;
    try {
      // Grounding runs again only now.
      posed = installed ? apply(ended.current, keep ? ended.temp : ended.start) : null;
    } catch {
      // apply already shows the reason
    }
    // TransformControls still counts as dragging while it reports the release of an arrow.
    placeProxy();
    handlers.onEditEnd(keep ? ended.temp : null, posed, keep ? ended.warnings : {});
  }

  function pointerOnCanvas(event: PointerEvent) {
    const rect = renderer!.domElement.getBoundingClientRect();
    const x = event.clientX - rect.left,
      y = event.clientY - rect.top;
    return { x, y, width: rect.width, height: rect.height };
  }

  /** The visible marker under the pointer; overlapping markers keep the selection first. */
  function markerAt(event: PointerEvent): Bone | null {
    const { x, y, width, height } = pointerOnCanvas(event);
    const camera = view.camera;
    camera.updateMatrixWorld();
    const eye = camera.getWorldPosition(new T.Vector3());
    const fingersShown = fingers.style.display !== 'none';
    const hits: { name: Bone; distance: number; depth: number }[] = [];
    for (const [name, { world }] of markers) {
      if (!world || (isFinger(name) && !fingersShown)) continue;
      const z = point.copy(world).applyMatrix4(camera.matrixWorldInverse).z;
      if (z > -camera.near) continue;
      point.copy(world).project(camera);
      const distance = Math.hypot(((point.x + 1) / 2) * width - x, ((1 - point.y) / 2) * height - y);
      // An orthographic view has no eye point; the depth along the view decides there.
      const depth = camera instanceof T.OrthographicCamera ? -z : world.distanceTo(eye);
      if (distance <= pickRadius) hits.push({ name: name as Bone, distance, depth });
    }
    if (!hits.length) return null;
    const nearest = Math.min(...hits.map((hit) => hit.distance));
    const same = hits.filter((hit) => hit.distance - nearest <= overlapSlop);
    return (same.find((hit) => hit.name === selected) ?? same.sort((a, b) => a.depth - b.depth)[0]).name;
  }
  /** Selects the marker under the pointer; a miss drops the selection unless `keepOnMiss`. */
  function pick(event: PointerEvent, keepOnMiss: boolean) {
    if (!interactive()) return;
    const choice = markerAt(event);
    if (choice || !keepOnMiss) setSelected(choice, true);
  }
  const owned = (g: Gesture | null) => !!g && (g.gizmo || g.direct);

  // Pointer routing. The capture phase on the stage runs before the canvas listeners of OrbitControls
  // and TransformControls, so a press on the rotation control can switch the camera off first; this
  // also works for touch, where no hover precedes the press.
  function onPointerDown(event: PointerEvent) {
    // A primary press means no other pointer of its type is down, so an open gesture of that type
    // lost its release. Primary is per pointer type: a palm touch must not end a pen drag.
    if (event.isPrimary && gesture && event.pointerType === gesture.type) {
      if (owned(gesture)) {
        cancelDrag();
        if (view.controls) view.controls.enabled = true;
      }
      gesture = null;
      pointers.clear();
    }
    pointers.add(event.pointerId);
    if (gesture) {
      // A second pointer never joins a control drag; during camera gestures it may pinch. Either
      // way the gesture is no longer a click.
      gesture.moved = true;
      if (owned(gesture)) event.stopPropagation();
      return;
    }
    gesture = {
      id: event.pointerId,
      type: event.pointerType,
      x: event.clientX,
      y: event.clientY,
      gizmo: false,
      direct: false,
      moved: false,
    };
    committed = false;
    const controls = view.controls;
    if (!transform || !controls || !renderer) return;
    const press = event.button === 0 && pointers.size === 1 && interactive();
    // Rotation rings keep their priority over the markers under them, as before.
    const ring = press && transform.mode === 'rotate' && !!transform.object && hover(event);
    // With the move tool a wrist or ankle marker is dragged directly. It wins over the arrows, whose
    // hit areas start right at the marker and reach well beyond it.
    if (press && !ring && tool === 'move') {
      const choice = markerAt(event);
      if (choice && ends[choice]) {
        setSelected(choice, true);
        if (startMove(choice, 'direct', event)) {
          gesture.direct = true;
          controls.enabled = false;
          transform.enabled = false;
          // Keeps the drag going when the pointer leaves the canvas.
          try {
            renderer.domElement.setPointerCapture(event.pointerId);
          } catch {
            // The pointer is already gone; its cancel or release ends the drag.
          }
          return;
        }
      }
    }
    // Pointers left over from a camera gesture keep it a camera gesture, so OrbitControls always
    // sees their release.
    if (press && transform.object && (ring || hover(event))) {
      gesture.gizmo = true;
      controls.enabled = false;
      return;
    }
    // Camera gesture: a later finger landing on the control must not start a drag.
    transform.enabled = false;
  }
  /** Whether the pointer is on a handle of the control; leaves the control enabled. */
  function hover(event: PointerEvent) {
    if (!transform) return false;
    const { x, y, width, height } = pointerOnCanvas(event);
    transform.enabled = true;
    transform.getHelper().updateMatrixWorld(true);
    // pointerHover takes normalized device coordinates, not pixels.
    transform.pointerHover({
      x: (x / width) * 2 - 1,
      y: -(y / height) * 2 + 1,
      button: 0,
    } as unknown as PointerEvent);
    return transform.axis !== null;
  }
  function onPointerMove(event: PointerEvent) {
    if (!gesture) return;
    if (event.pointerId !== gesture.id) {
      if (owned(gesture)) event.stopPropagation();
      return;
    }
    if (Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) > clickSlop)
      gesture.moved = true;
    if (gesture.direct) {
      const active = drag;
      if (active?.kind !== 'move' || active.source !== 'direct') return;
      // A chorded release of the left button arrives as a move; finish the drag there.
      if (event.pointerType === 'mouse' && !(event.buttons & 1)) return endDrag();
      if (!gesture.moved) return;
      // The end follows the pointer's offset on the drag plane; a parallel ray keeps the last spot.
      const hit = onPlane(event, active.plane);
      if (hit) queueMove(active, active.origin.clone().add(hit.sub(active.anchor!)));
      return;
    }
    // A chorded release of the left button arrives as a move; finish the drag there.
    if (gesture.gizmo && event.pointerType === 'mouse' && !(event.buttons & 1) && transform?.dragging)
      transform.pointerUp({ x: 0, y: 0, button: 0 } as unknown as PointerEvent);
  }
  function onPointerUpCapture(event: PointerEvent) {
    pointers.delete(event.pointerId);
    if (owned(gesture) && event.pointerId !== gesture!.id) event.stopPropagation();
  }
  // Bubble phase: TransformControls has handled the release by now.
  function onPointerUp(event: PointerEvent) {
    const ended = gesture;
    if (ended && event.pointerId === ended.id) {
      // Ended while the gesture still tells whether the pointer moved.
      if (ended.direct) endDrag();
      gesture = null;
      if (ended.gizmo && transform?.dragging)
        transform.pointerUp({ x: 0, y: 0, button: 0 } as unknown as PointerEvent);
      if (owned(ended) && view.controls) view.controls.enabled = true;
      // A click on the control that changed nothing may still pick a marker underneath it. A marker
      // press of the move tool has already selected.
      if (!ended.moved && event.button === 0 && !ended.direct && !(ended.gizmo && committed))
        pick(event, ended.gizmo);
    }
    if (!pointers.size && transform) transform.enabled = true;
  }
  function onPointerCancel(event: PointerEvent) {
    pointers.delete(event.pointerId);
    if (gesture && event.pointerId === gesture.id) {
      if (owned(gesture)) {
        cancelDrag();
        if (view.controls) view.controls.enabled = true;
      }
      gesture = null;
    }
    if (!pointers.size && transform) transform.enabled = true;
  }
  stage.addEventListener('pointerdown', onPointerDown, true);
  stage.addEventListener('pointermove', onPointerMove, true);
  stage.addEventListener('pointerup', onPointerUpCapture, true);
  stage.addEventListener('pointerup', onPointerUp);
  stage.addEventListener('pointercancel', onPointerCancel, true);
  // A drag on the control owns the wheel and the context menu, so neither scrolls the page nor
  // opens a menu under the pointer mid-drag.
  const ownedByDrag = (event: Event) => {
    if (owned(gesture)) event.preventDefault();
  };
  stage.addEventListener('wheel', ownedByDrag, { capture: true, passive: false });
  stage.addEventListener('contextmenu', ownedByDrag, true);
  // Safety net: losing the capture of the dragging pointer without a matching release ends the drag
  // without keeping it. Other pointers (a second finger) lose their own implicit capture too.
  renderer?.domElement.addEventListener('lostpointercapture', (event) => {
    if (!owned(gesture) || event.pointerId !== gesture!.id) return;
    if (gesture!.direct || transform?.dragging) cancelDrag();
    if (view.controls) view.controls.enabled = true;
  });

  async function show(current: Current, edits: Edits = {}): Promise<Posed> {
    const id = ++seq;
    const key = current.modelKey;
    requested = key;
    // Editing pauses until the requested model is the installed one.
    if (installed?.key !== key) setSelected(null, true);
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
    return apply(current, edits);
  }

  return {
    show,
    pose: (current, edits, options = {}) => apply(current, edits, options.ground),
    select(bone) {
      setSelected(bone);
      return selected;
    },
    clear(waiting) {
      seq++;
      loading = null;
      requested = null;
      setMessage(renderer ? (waiting ? messages.waiting : messages.none) : messages.webgl);
    },
    setFingers(visible) {
      fingers.style.display = visible ? '' : 'none';
      requestRender();
    },
    setEditable(on) {
      if (editable === on) return;
      if (!on) {
        cancelDrag();
        editable = false;
        configureControl();
      } else {
        editable = true;
        // Re-attaches the control; tells the page when the joint can no longer be selected.
        setSelected(selected, true);
      }
    },
    setView(name) {
      const next = views[name];
      if (next === view) return;
      cancelDrag();
      if (view.controls) view.controls.enabled = false;
      view = next;
      if (view.controls) view.controls.enabled = true;
      if (transform) transform.camera = view.camera;
      if (view.axis && !view.fitted && lastBox) fit(view, lastBox);
      container.dataset.view = name;
      configureControl();
      requestRender();
    },
    setTool(next) {
      if (next === tool) return;
      cancelDrag();
      tool = next;
      configureControl();
    },
    dispose() {
      cancelDrag();
      disposed = true;
      seq++;
      loading = null;
      cancelAnimationFrame(frameRequest);
      cancelAnimationFrame(moveFrame);
      observer.disconnect();
      for (const each of Object.values(views)) each.controls?.dispose();
      transform?.detach();
      transform?.dispose();
      if (installed) VRMUtils.deepDispose(installed.avatar.vrm.scene);
      installed = null;
      grid.geometry.dispose();
      grid.material.dispose();
      renderer?.dispose();
      stage.remove();
    },
  };
}
