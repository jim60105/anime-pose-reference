// Orbitable 3D view of the current pose. Loads the run's model, poses it with the same code as the
// headless renderer and marks the joints with an SVG overlay. A selected joint gets a rotation control
// whose drags become bone edits. Text is only written through textContent.
import * as T from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { VRMHumanBoneName, VRMUtils } from '@pixiv/three-vrm';
import { editedAngles, releasedTargets, type TargetKey } from '../edits.js';
import { chains, localAngles } from '../ik.js';
import { checkAngles } from '../limits.js';
import type { Bone, Limits, Vec } from '../pose.js';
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
export const fingerJoints: string[] = Object.values(VRMHumanBoneName).filter(isFinger);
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
type Drag = {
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
// One pointer gesture on the stage; `gizmo` when it started on the rotation control.
type Gesture = { id: number; type: string; x: number; y: number; gizmo: boolean; moved: boolean };

const clickSlop = 4; // px a press may move and still count as a click
const pickRadius = 14; // px around a marker that selects it
const overlapSlop = 2; // px within the nearest distance that count as the same spot

const sameAngles = (a: Vec | undefined, b: Vec | undefined) =>
  !!a && !!b && a.every((v, i) => v === b[i]);
/** Warnings of an edit, judged on the unclamped value so clamping still reports the limit. */
function limitWarnings(bone: Bone, angles: Vec, previous: Vec, limits: Limits, clamp: boolean) {
  return checkAngles({ [bone]: editedAngles(bone, angles, previous, limits, false) }, limits, clamp);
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
  let transform: TransformControls | null = null;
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
    transform = new TransformControls(camera, renderer.domElement);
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
        // The bone nodes of the old model go away with it.
        cancelDrag();
        setSelected(null, true);
        if (installed) VRMUtils.deepDispose(installed.avatar.vrm.scene);
        installed = { key, avatar, frame: true };
        applied = '';
        last = null;
        lastCurrent = null;
        avatar.scene.add(grid);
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
      const bones = structuredClone({ ...current.pose.bones, ...edits });
      checkAngles(bones, limits, clamp);
      const released: string[] = releasedTargets(current.pose.ikTargets, edits);
      const ikTargets =
        current.pose.ikTargets &&
        Object.fromEntries(
          Object.entries(current.pose.ikTargets).filter(([key]) => !released.includes(key)),
        );
      const pose = { ...current.pose, ikTargets, bones: { ...current.presetBones, ...bones } };
      let posed: Posed;
      try {
        posed = poseAvatar(target.avatar, pose, { limits, clamp, ground });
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
    lastCurrent = current;
    lastEdits = edits;
    container.dataset.poseVersion = current.version;
    setMessage(null);
    return last;
  }

  // Editing is only offered while the installed model is the one last asked for and visible, so a
  // drag can never be computed on a model that is about to be replaced.
  const interactive = () =>
    editable && !!installed && !!transform && requested === installed.key && message.hidden && !disposed;

  function setSelected(bone: Bone | null, notify = false) {
    cancelDrag();
    const node =
      bone && interactive() ? installed!.avatar.vrm.humanoid.getNormalizedBoneNode(bone) : null;
    const changed = selected !== (node ? bone : null);
    selected = node ? bone : null;
    if (node) transform?.attach(node);
    else transform?.detach();
    for (const [name, { circle }] of markers) circle.classList.toggle('selected', name === selected);
    requestRender();
    if (notify && changed) handlers.onSelect(selected);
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

  function pointerOnCanvas(event: PointerEvent) {
    const rect = renderer!.domElement.getBoundingClientRect();
    const x = event.clientX - rect.left,
      y = event.clientY - rect.top;
    return { x, y, width: rect.width, height: rect.height };
  }

  /** Selects the visible marker under the pointer; overlapping markers keep the selection first. */
  function pick(event: PointerEvent, keepOnMiss: boolean) {
    if (!interactive()) return;
    const { x, y, width, height } = pointerOnCanvas(event);
    camera.updateMatrixWorld();
    const eye = camera.getWorldPosition(new T.Vector3());
    const fingersShown = fingers.style.display !== 'none';
    const hits: { name: Bone; distance: number; depth: number }[] = [];
    for (const [name, { world }] of markers) {
      if (!world || (isFinger(name) && !fingersShown)) continue;
      if (point.copy(world).applyMatrix4(camera.matrixWorldInverse).z > -camera.near) continue;
      point.copy(world).project(camera);
      const distance = Math.hypot(((point.x + 1) / 2) * width - x, ((1 - point.y) / 2) * height - y);
      if (distance <= pickRadius)
        hits.push({ name: name as Bone, distance, depth: world.distanceTo(eye) });
    }
    if (!hits.length) {
      if (!keepOnMiss) setSelected(null, true);
      return;
    }
    const nearest = Math.min(...hits.map((hit) => hit.distance));
    const same = hits.filter((hit) => hit.distance - nearest <= overlapSlop);
    const choice =
      same.find((hit) => hit.name === selected) ?? same.sort((a, b) => a.depth - b.depth)[0];
    setSelected(choice.name, true);
  }

  // Pointer routing. The capture phase on the stage runs before the canvas listeners of OrbitControls
  // and TransformControls, so a press on the rotation control can switch the camera off first; this
  // also works for touch, where no hover precedes the press.
  function onPointerDown(event: PointerEvent) {
    // A primary press means no other pointer of its type is down, so an open gesture of that type
    // lost its release. Primary is per pointer type: a palm touch must not end a pen drag.
    if (event.isPrimary && gesture && event.pointerType === gesture.type) {
      if (gesture.gizmo) {
        cancelDrag();
        if (controls) controls.enabled = true;
      }
      gesture = null;
      pointers.clear();
    }
    pointers.add(event.pointerId);
    if (gesture) {
      // A second pointer never joins a control drag; during camera gestures it may pinch. Either
      // way the gesture is no longer a click.
      gesture.moved = true;
      if (gesture.gizmo) event.stopPropagation();
      return;
    }
    gesture = {
      id: event.pointerId,
      type: event.pointerType,
      x: event.clientX,
      y: event.clientY,
      gizmo: false,
      moved: false,
    };
    committed = false;
    if (!transform || !controls) return;
    // Pointers left over from a camera gesture keep it a camera gesture, so OrbitControls always
    // sees their release.
    if (event.button === 0 && pointers.size === 1 && transform.object && interactive()) {
      const { x, y, width, height } = pointerOnCanvas(event);
      transform.enabled = true;
      transform.getHelper().updateMatrixWorld(true);
      // pointerHover takes normalized device coordinates, not pixels.
      transform.pointerHover({
        x: (x / width) * 2 - 1,
        y: -(y / height) * 2 + 1,
        button: 0,
      } as unknown as PointerEvent);
      if (transform.axis !== null) {
        gesture.gizmo = true;
        controls.enabled = false;
        return;
      }
    }
    // Camera gesture: a later finger landing on the control must not start a drag.
    transform.enabled = false;
  }
  function onPointerMove(event: PointerEvent) {
    if (!gesture) return;
    if (event.pointerId !== gesture.id) {
      if (gesture.gizmo) event.stopPropagation();
      return;
    }
    if (Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) > clickSlop)
      gesture.moved = true;
    // A chorded release of the left button arrives as a move; finish the drag there.
    if (gesture.gizmo && event.pointerType === 'mouse' && !(event.buttons & 1) && transform?.dragging)
      transform.pointerUp({ x: 0, y: 0, button: 0 } as unknown as PointerEvent);
  }
  function onPointerUpCapture(event: PointerEvent) {
    pointers.delete(event.pointerId);
    if (gesture?.gizmo && event.pointerId !== gesture.id) event.stopPropagation();
  }
  // Bubble phase: TransformControls has handled the release by now.
  function onPointerUp(event: PointerEvent) {
    const ended = gesture;
    if (ended && event.pointerId === ended.id) {
      gesture = null;
      if (ended.gizmo) {
        if (transform?.dragging)
          transform.pointerUp({ x: 0, y: 0, button: 0 } as unknown as PointerEvent);
        if (controls) controls.enabled = true;
      }
      // A click on the control that changed nothing may still pick a marker underneath it.
      if (!ended.moved && event.button === 0 && !(ended.gizmo && committed)) pick(event, ended.gizmo);
    }
    if (!pointers.size && transform) transform.enabled = true;
  }
  function onPointerCancel(event: PointerEvent) {
    pointers.delete(event.pointerId);
    if (gesture && event.pointerId === gesture.id) {
      if (gesture.gizmo) {
        cancelDrag();
        if (controls) controls.enabled = true;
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
    if (gesture?.gizmo) event.preventDefault();
  };
  stage.addEventListener('wheel', ownedByDrag, { capture: true, passive: false });
  stage.addEventListener('contextmenu', ownedByDrag, true);
  // Safety net: losing the capture of the dragging pointer without a matching release ends the drag
  // without keeping it. Other pointers (a second finger) lose their own implicit capture too.
  renderer?.domElement.addEventListener('lostpointercapture', (event) => {
    if (!gesture?.gizmo || event.pointerId !== gesture.id) return;
    if (transform?.dragging) cancelDrag();
    if (controls) controls.enabled = true;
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
        transform?.detach();
        requestRender();
      } else {
        editable = true;
        // Re-attaches the control; tells the page when the joint can no longer be selected.
        setSelected(selected, true);
      }
    },
    dispose() {
      cancelDrag();
      disposed = true;
      seq++;
      loading = null;
      cancelAnimationFrame(frameRequest);
      observer.disconnect();
      controls?.dispose();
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
