// Studio page: follows the server state over SSE, lets the user rotate joints in the 3D view and keeps
// those edits in the page. Text is only written through textContent.
import { releasedTargets } from '../edits.js';
import { checkAngles } from '../limits.js';
import type { Bone, Vec } from '../pose.js';
import type { Posed } from '../stage.js';
import type { Current, PublicRun, StudioState } from './protocol.js';
import {
  commit,
  emptyHistory,
  isDirty,
  redo,
  undo,
  type Edits,
  type History as Steps,
} from './state.js';
import {
  bodyJoints,
  createViewport,
  fingerJoints,
  type EditWarnings,
  type Warning,
} from './viewport.js';

const $ = <T extends HTMLElement>(selector: string) => document.querySelector(selector) as T;
const connection = $<HTMLParagraphElement>('#connection');
const empty = $<HTMLParagraphElement>('[data-testid="empty"]');
const details = $<HTMLDivElement>('#details');
const poseId = $<HTMLParagraphElement>('[data-testid="pose-id"]');
const posePath = $<HTMLElement>('[data-testid="pose-path"]');
const model = $<HTMLElement>('#model');
const stale = $<HTMLParagraphElement>('[data-testid="stale"]');
const errorBox = $<HTMLParagraphElement>('[data-testid="error"]');
const zoomButton = $<HTMLButtonElement>('[data-testid="sheet"]');
const shot = $<HTMLImageElement>('#shot-image');
const shotEmpty = $<HTMLSpanElement>('#shot-empty');
const historyTag = $<HTMLSpanElement>('#history-tag');
const caption = $<HTMLSpanElement>('#shot-caption');
const latestButton = $<HTMLButtonElement>('#latest');
const runList = $<HTMLOListElement>('#runs');
const dialog = $<HTMLDialogElement>('#zoom');
const zoomImage = $<HTMLImageElement>('#zoom-image');
const fingersButton = $<HTMLButtonElement>('#fingers');
const pending = $<HTMLParagraphElement>('[data-testid="pending"]');
const jointSelect = $<HTMLSelectElement>('#joint');
const anglesBox = $<HTMLParagraphElement>('[data-testid="angles"]');
const warningList = $<HTMLUListElement>('[data-testid="warnings"]');
const editList = $<HTMLUListElement>('[data-testid="edits"]');
const undoButton = $<HTMLButtonElement>('#undo');
const redoButton = $<HTMLButtonElement>('#redo');
const discardButton = $<HTMLButtonElement>('#discard');

// The token is only needed once; the cookie set with the page authorizes later requests.
if (new URLSearchParams(location.search).has('token'))
  history.replaceState(null, '', location.pathname + location.hash);

const sources: Record<PublicRun['source'], string> = { cli: 'AI 拍攝', studio: '你重拍' };
const modes: Record<PublicRun['mode'], string> = { preview: '四視圖', render: '彩圖' };
const time = new Intl.DateTimeFormat('zh-TW', {
  dateStyle: 'short',
  timeStyle: 'medium',
  hourCycle: 'h23',
});
const describe = (run: PublicRun) =>
  `${run.poseId} · ${sources[run.source]} · ${modes[run.mode]} · ${time.format(new Date(run.createdAt))}`;
const imageUrl = (id: string) => '/runs/' + encodeURIComponent(id) + '/image';

let latest: StudioState | null = null;
let selected: string | null = null; // run picked from the history; null follows the newest sheet
// Editing. `shown` is the base of the 3D view and the edits; it lags behind `latest.current` while
// there are unsaved edits or a drag, so an AI update never replaces what the user is working on.
let shown: Current | null = null;
let steps: Steps = emptyHistory;
let dragging = false;
let liveEdits: Edits | null = null; // temporary edits of the drag in progress
let joint: Bone | null = null;
let posed: Posed | null = null; // result of the newest posing of `shown`
// Limit warnings of the drags that produced each edits snapshot. Undo and redo return the same
// snapshot objects, so the warnings follow them.
type Notes = Partial<Record<Bone, { angles: Vec; warnings: Warning[] }>>;
const notes = new WeakMap<Edits, Notes>();
let listKey = '';
let opener: Element | null = null;

function renderRuns(runs: PublicRun[]) {
  const key = JSON.stringify(runs);
  if (key !== listKey) {
    listKey = key;
    const focused = (document.activeElement as HTMLElement | null)?.dataset.run;
    runList.replaceChildren(
      ...runs.map((run) => {
        const item = document.createElement('li');
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.testid = 'run';
        button.dataset.run = run.id;
        button.dataset.mode = run.mode;
        const title = document.createElement('span');
        title.className = 'run-title';
        title.textContent = `${modes[run.mode]}｜${run.poseId}`;
        const meta = document.createElement('span');
        meta.className = 'run-meta';
        meta.textContent =
          `${sources[run.source]} · ${time.format(new Date(run.createdAt))}` +
          (run.image ? '' : ' · 沒有圖片');
        button.append(title, meta);
        button.disabled = !run.image;
        button.addEventListener('click', () => {
          selected = run.id;
          render();
        });
        item.append(button);
        return item;
      }),
    );
    if (focused)
      runList.querySelector<HTMLButtonElement>(`[data-run="${CSS.escape(focused)}"]`)?.focus();
  }
  for (const button of runList.querySelectorAll<HTMLButtonElement>('button'))
    button.setAttribute('aria-current', String(button.dataset.run === selected));
}

function render() {
  const state = latest;
  if (!state) return;
  const { runs, current } = state;
  if (selected && !runs.some((run) => run.id === selected && run.image)) selected = null;
  // The notices sit above the 3D view and move it; during a drag they wait so the drag cannot jump.
  if (!dragging) {
    empty.hidden = runs.length > 0 || !!current || !!state.error;
    details.hidden = !current;
    stale.hidden = !current?.sheet || current.version === current.sheet.version;
    errorBox.hidden = !state.error;
  }
  if (current) {
    poseId.textContent = current.poseId;
    posePath.textContent = current.path;
    model.textContent = current.model;
    document.title = current.poseId + ' · 姿勢工作室';
  } else document.title = '姿勢工作室';
  errorBox.textContent = state.error ?? '';

  const shownId = selected ?? current?.sheet?.runId ?? null;
  const shown = runs.find((run) => run.id === shownId);
  if (shownId) {
    if (shot.dataset.run !== shownId) {
      shot.dataset.run = shownId;
      shot.src = imageUrl(shownId);
    }
    shot.alt = shown ? describe(shown) : '';
    shot.hidden = false;
    shotEmpty.hidden = true;
    zoomButton.disabled = false;
    zoomButton.setAttribute('aria-label', '放大圖片' + (shown ? '：' + describe(shown) : ''));
  } else {
    delete shot.dataset.run;
    shot.removeAttribute('src');
    shot.hidden = true;
    shotEmpty.hidden = false;
    shotEmpty.textContent = runs.length || current ? '尚無四視圖' : '等待首次出圖';
    zoomButton.disabled = true;
    zoomButton.removeAttribute('aria-label');
  }
  caption.textContent = shown ? describe(shown) : '';
  historyTag.hidden = latestButton.hidden = !selected;
  renderRuns(runs);
}

const sides: Record<string, string> = { left: '左', right: '右' };
const parts: Record<string, string> = {
  hips: '髖部',
  spine: '脊椎',
  chest: '胸部',
  upperChest: '上胸',
  neck: '頸部',
  head: '頭部',
  Shoulder: '肩膀',
  UpperArm: '上臂',
  LowerArm: '前臂',
  Hand: '手掌',
  UpperLeg: '大腿',
  LowerLeg: '小腿',
  Foot: '腳掌',
  Toes: '腳趾',
};
const digits: Record<string, string> = {
  Thumb: '拇指',
  Index: '食指',
  Middle: '中指',
  Ring: '無名指',
  Little: '小指',
};
const segments: Record<string, string> = {
  Metacarpal: '掌骨',
  Proximal: '近節',
  Intermediate: '中節',
  Distal: '遠節',
};
const targetNames: Record<string, string> = {
  leftWrist: '左手腕',
  rightWrist: '右手腕',
  leftAnkle: '左腳踝',
  rightAnkle: '右腳踝',
};
/** Chinese name with the pose-file key, e.g. 左上臂（leftUpperArm）. */
function boneLabel(bone: string) {
  const [, side = '', rest = bone] = /^(left|right)?(.*)$/.exec(bone) ?? [];
  const finger = /^(Thumb|Index|Middle|Ring|Little)(Metacarpal|Proximal|Intermediate|Distal)$/.exec(
    rest,
  );
  const name = parts[rest] ?? (finger ? digits[finger[1]] + segments[finger[2]] : null);
  return name ? `${sides[side] ?? ''}${name}（${bone}）` : bone;
}
const degrees = (value: number) => `${value.toFixed(3)}°`;
// No-break spaces keep each axis next to its value when the line wraps.
const formatAngles = ([x, y, z]: Vec) =>
  `X\u00a0${degrees(x)}　Y\u00a0${degrees(y)}　Z\u00a0${degrees(z)}`;
const jointOrder = [...bodyJoints, ...fingerJoints];
const byJointOrder = (a: string, b: string) => {
  const rank = (name: string) =>
    (jointOrder.indexOf(name) + jointOrder.length + 1) % (jointOrder.length + 1);
  return rank(a) - rank(b);
};

const sameBasis = (a: Current | null, b: Current | null) =>
  a === b ||
  (!!a &&
    !!b &&
    a.path === b.path &&
    a.version === b.version &&
    a.modelKey === b.modelKey &&
    JSON.stringify(a.limits) === JSON.stringify(b.limits) &&
    a.clamp === b.clamp);

/** Applies the newest state unless unsaved edits or a drag are in the way. */
function settle() {
  if (dragging) return;
  const next = latest?.current ?? null;
  if (sameBasis(shown, next)) {
    // Same pose content: take the newer record ID but keep the history, including redo steps.
    shown = next;
  } else if (!isDirty(steps)) {
    if (shown?.path !== next?.path) choose(null);
    shown = next;
    steps = emptyHistory;
  }
  pending.hidden = sameBasis(shown, next);
  if (shown)
    viewport.show(shown, steps.edits).then(
      (result) => {
        posed = result;
        renderEditor();
      },
      () => {}, // the 3D area shows the reason; a superseded call needs nothing
    );
  else if (latest) viewport.clear(latest.runs.length === 0);
  renderEditor();
}

function choose(bone: Bone | null, fromView = false) {
  joint = bone;
  jointSelect.value = bone ?? '';
  if (!fromView) viewport.select(bone);
  renderEditor();
}

/** Angles the 3D view uses for `bone` and the limit warnings that belong to them. */
function describeJoint(bone: Bone, edits: Edits): { angles: Vec; warnings: Warning[] } | null {
  const current = shown;
  if (!current) return null;
  const { limits, clamp } = current;
  const edited = edits[bone];
  if (edited) {
    const note = notes.get(edits)?.[bone];
    if (note && note.angles.every((v, i) => v === edited[i]))
      return { angles: edited, warnings: note.warnings };
    return { angles: edited, warnings: checkAngles({ [bone]: [...edited] }, limits, false) };
  }
  const solved = posed?.solution?.bones[bone];
  if (solved) return { angles: solved, warnings: posed!.warnings.filter((w) => w.bone === bone) };
  const explicit = current.pose.bones[bone];
  if (explicit) {
    const bones = { [bone]: [...explicit] as Vec };
    const warnings = checkAngles(bones, limits, clamp);
    return { angles: bones[bone]!, warnings };
  }
  // Hand presets are never clamped or reported, like the CLI.
  return { angles: current.presetBones[bone] ?? [0, 0, 0], warnings: [] };
}

let optionsKey = '';
let guarded = false;
function guard(event: BeforeUnloadEvent) {
  event.preventDefault();
  event.returnValue = '';
}

function renderEditor() {
  const edits = liveEdits ?? steps.edits;
  const dirty = isDirty(steps) || (dragging && Object.keys(edits).length > 0);
  if (dirty !== guarded) {
    guarded = dirty;
    if (dirty) addEventListener('beforeunload', guard);
    else removeEventListener('beforeunload', guard);
  }
  undoButton.disabled = dragging || !steps.past.length;
  redoButton.disabled = dragging || !steps.future.length;
  discardButton.disabled = dragging || !isDirty(steps);

  const names = posed && shown ? jointOrder.filter((name) => name in posed!.joints) : [];
  const key = names.join();
  if (key !== optionsKey) {
    optionsKey = key;
    jointSelect.replaceChildren(new Option('未選取', ''));
    const groups = [
      ['身體', names.filter((name) => bodyJoints.includes(name))],
      ['手指', names.filter((name) => fingerJoints.includes(name))],
    ] as const;
    for (const [title, list] of groups) {
      if (!list.length) continue;
      const group = document.createElement('optgroup');
      group.label = title;
      group.append(...list.map((name) => new Option(boneLabel(name), name)));
      jointSelect.append(group);
    }
  }
  jointSelect.value = joint ?? '';
  jointSelect.disabled = dragging || !names.length;

  const info = joint ? describeJoint(joint, edits) : null;
  anglesBox.dataset.bone = joint ?? '';
  anglesBox.textContent =
    joint && info
      ? `${boneLabel(joint)}：${formatAngles(info.angles)}`
      : '點選 3D 畫面中的圓點，或從清單選取關節，再拖曳彩色圓環旋轉。';
  const warnings = info?.warnings ?? [];
  warningList.hidden = !warnings.length;
  warningList.replaceChildren(
    ...warnings.map((w) => {
      const item = document.createElement('li');
      item.dataset.bone = w.bone;
      item.dataset.axis = w.axis;
      const [lo, hi] = w.bounds;
      item.textContent =
        `${boneLabel(w.bone)} 的 ${w.axis.toUpperCase()} 軸為 ${degrees(w.value)}，` +
        `超出允許範圍 ${degrees(lo)} 至 ${degrees(hi)}` +
        (w.clamped ? '，已截斷為邊界值' : '');
      return item;
    }),
  );

  const items = (Object.keys(edits) as Bone[]).sort(byJointOrder).map((bone) => {
    const item = document.createElement('li');
    item.dataset.bone = bone;
    item.textContent = `${boneLabel(bone)}：${formatAngles(edits[bone]!)}`;
    return item;
  });
  for (const key of shown ? releasedTargets(shown.pose.ikTargets, edits) : []) {
    const item = document.createElement('li');
    item.dataset.target = key;
    item.className = 'release';
    item.textContent = `將解除 IK 目標：${targetNames[key] ?? key}（${key}）`;
    items.push(item);
  }
  if (!items.length) {
    const item = document.createElement('li');
    item.className = 'none';
    item.textContent = '尚無調整';
    items.push(item);
  }
  editList.replaceChildren(...items);
}

/** Remembers the warnings of a drag for the snapshot it produced, on top of the earlier ones. */
function note(edits: Edits, base: Edits, warnings: EditWarnings) {
  const merged: Notes = { ...notes.get(base) };
  for (const [bone, list] of Object.entries(warnings) as [Bone, Warning[]][]) {
    const angles = edits[bone];
    if (angles) merged[bone] = { angles, warnings: list };
  }
  notes.set(edits, merged);
}

// Failures are shown inside the 3D area only; the rest of the page keeps working.
const viewport = createViewport($<HTMLDivElement>('#stage'), {
  onSelect: (bone) => choose(bone, true),
  onEditStart() {
    dragging = true;
    liveEdits = steps.edits;
    renderEditor();
  },
  onEdit(edits, result, warnings) {
    note(edits, steps.edits, warnings);
    liveEdits = edits;
    posed = result;
    renderEditor();
  },
  onEditEnd(edits, result, warnings) {
    dragging = false;
    liveEdits = null;
    if (result) posed = result;
    if (edits) {
      note(edits, steps.edits, warnings);
      steps = commit(steps, edits);
    }
    render();
    settle();
  },
});

function step(change: (steps: Steps) => Steps) {
  if (dragging) return;
  steps = change(steps);
  settle();
}
undoButton.addEventListener('click', () => step(undo));
redoButton.addEventListener('click', () => step(redo));
discardButton.addEventListener('click', () => step(() => emptyHistory));
jointSelect.addEventListener('change', () => choose((jointSelect.value || null) as Bone | null));
document.addEventListener('keydown', (event) => {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || event.key.toLowerCase() !== 'z') return;
  const target = event.target as HTMLElement | null;
  if (target?.closest('input, textarea, [contenteditable]:not([contenteditable="false"])')) return;
  if (dialog.open || dragging) return;
  event.preventDefault();
  step(event.shiftKey ? redo : undo);
});

fingersButton.addEventListener('click', () => {
  const visible = fingersButton.getAttribute('aria-pressed') !== 'true';
  fingersButton.setAttribute('aria-pressed', String(visible));
  viewport.setFingers(visible);
});

// A failed image load is retried on the next state, which arrives at least on every reconnect.
shot.addEventListener('error', () => delete shot.dataset.run);
latestButton.addEventListener('click', () => {
  const previous = selected;
  selected = null;
  render();
  // The current sheet may not exist (render-only pose); keep focus on the record that was shown.
  if (!zoomButton.disabled) zoomButton.focus();
  else runList.querySelector<HTMLButtonElement>(`[data-run="${CSS.escape(previous ?? '')}"]`)?.focus();
});
zoomButton.addEventListener('click', () => {
  if (!shot.src) return;
  opener = document.activeElement;
  zoomImage.src = shot.src;
  zoomImage.alt = shot.alt;
  dialog.showModal();
});
dialog.addEventListener('click', (event) => {
  if (event.target === dialog) dialog.close();
});
dialog.addEventListener('close', () => {
  if (opener instanceof HTMLElement) opener.focus();
  opener = null;
});

const statuses = {
  open: '已連線，自動跟隨最新出圖',
  lost: '連線中斷，重新連線中',
  closed:
    '需要新網址：伺服器可能已重新啟動。請在新分頁開啟終端機顯示的新網址，授權後這個分頁會自動恢復。',
};
function status(kind: keyof typeof statuses) {
  connection.dataset.state = kind;
  connection.textContent = statuses[kind];
}

let source: EventSource | null = null;
let retry: number | undefined;
function connect() {
  source?.close();
  const events = new EventSource('/events');
  source = events;
  events.addEventListener('open', () => status('open'));
  events.addEventListener('state', (event) => {
    const state = JSON.parse((event as MessageEvent<string>).data) as StudioState;
    // A restarted server counts again from the start, so only compare within one instance.
    if (latest && state.instance === latest.instance && state.revision < latest.revision) return;
    latest = state;
    render();
    settle();
  });
  events.addEventListener('error', () => {
    if (events !== source) return;
    if (events.readyState !== EventSource.CLOSED) return status('lost');
    // EventSource never retries after an HTTP error such as 401, so keep one timer that does.
    status('closed');
    retry ??= window.setTimeout(() => {
      retry = undefined;
      connect();
    }, 3000);
  });
}
connect();
