// Studio page: follows the server state over SSE, lets the user rotate joints and drag wrists and
// ankles in the 3D view, and saves or re-shoots those edits. Text is only written through textContent.
import { chains, type TargetKey } from '../chains.js';
import { editedAngles, releasedTargets } from '../edits.js';
import { checkAngles } from '../limits.js';
import type { Bone, Vec } from '../pose.js';
import type { Posed } from '../stage.js';
import type {
  ConflictReply,
  Current,
  EditRequest,
  PublicRun,
  SaveReply,
  StudioState,
} from './protocol.js';
import {
  classify,
  commit,
  emptyHistory,
  isDirty,
  mapHistory,
  overlaps,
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
  type Tool,
  type ViewName,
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
const reshootTag = $<HTMLSpanElement>('#reshoot-tag');
const conflictBox = $<HTMLDivElement>('[data-testid="conflict"]');
const conflictText = $<HTMLParagraphElement>('#conflict-text');
const loadButton = $<HTMLButtonElement>('[data-testid="conflict-load"]');
const keepButton = $<HTMLButtonElement>('[data-testid="conflict-keep"]');
const sidePanel = $<HTMLElement>('.side');
const switchBox = $<HTMLDivElement>('[data-testid="switch"]');
const switchText = $<HTMLParagraphElement>('#switch-text');
const switchButton = $<HTMLButtonElement>('[data-testid="switch-confirm"]');
const saveTarget = $<HTMLElement>('[data-testid="save-target"]');
const saveButton = $<HTMLButtonElement>('[data-testid="save"]');
const reshootButton = $<HTMLButtonElement>('[data-testid="reshoot"]');
const notice = $<HTMLDivElement>('[data-testid="notice"]');
const noticeText = $<HTMLParagraphElement>('#notice-text');
const savedBox = $<HTMLParagraphElement>('#saved');
const savedPath = $<HTMLElement>('[data-testid="saved-path"]');
const copyButton = $<HTMLButtonElement>('#copy-path');
const jointSelect = $<HTMLSelectElement>('#joint');
const jointSide = $<HTMLSpanElement>('#joint-side');
const anglesBox = $<HTMLDivElement>('[data-testid="angles"]');
const warningList = $<HTMLUListElement>('[data-testid="warnings"]');
const editList = $<HTMLUListElement>('[data-testid="edits"]');
const undoButton = $<HTMLButtonElement>('#undo');
const redoButton = $<HTMLButtonElement>('#redo');
const discardButton = $<HTMLButtonElement>('#discard');
const hint = $<HTMLParagraphElement>('#hint');
const viewButtons = [...document.querySelectorAll<HTMLButtonElement>('button[data-view]')];
const toolButtons = [...document.querySelectorAll<HTMLButtonElement>('button[data-tool]')];

// The token is only needed once; the cookie set with the page authorizes later requests.
if (new URLSearchParams(location.search).has('token'))
  history.replaceState(null, '', location.pathname + location.hash);

const sources: Record<PublicRun['source'], string> = { cli: 'AI 拍攝', studio: '手動重拍' };
const modes: Record<PublicRun['mode'], string> = { preview: '四視圖', render: '彩圖' };
const time = new Intl.DateTimeFormat('zh-TW', {
  dateStyle: 'short',
  timeStyle: 'medium',
  hourCycle: 'h23',
});
/** Compact time for the history list; the caption of the shown image keeps the full one. */
const shortTime = new Intl.DateTimeFormat('zh-TW', {
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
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
// Saving. `pendingConflict` is the file content a 409 reported; while there are edits it keeps the
// conflict prompt up even if the AI has moved on to another pose meanwhile.
let pendingConflict: Current | null = null;
let busy: 'save' | 'preview' | null = null; // request in flight; editing and settle() wait for it
let prompt: { kind: 'conflict' | 'switch'; target: Current } | null = null;
// The newest re-shoot of unsaved edits, with the snapshot and version it shows.
let reshoot: {
  url: string;
  edits: Edits;
  version: string;
  path: string;
  modelKey: string | null;
} | null = null;
let keepJointFor: string | null = null; // path a save moved to; the joint stays selected there
const requestTimeout = 180000; // ms; a save waits for its re-shoot, which may launch a browser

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
        title.textContent = run.poseId;
        const created = new Date(run.createdAt);
        const when = document.createElement('time');
        when.className = 'run-time';
        when.dateTime = created.toISOString();
        when.textContent = shortTime.format(created);
        const meta = document.createElement('span');
        meta.className = 'run-meta';
        meta.textContent =
          `${modes[run.mode]} · ${sources[run.source]}` + (run.image ? '' : ' · 沒有圖片');
        button.append(title, when, meta);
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
    errorBox.textContent = state.error ?? '';
    if (current) {
      poseId.textContent = current.poseId;
      posePath.textContent = current.path;
      model.textContent = current.model;
    }
  }
  document.title = current ? current.poseId + ' · 姿勢工作室' : '姿勢工作室';
  renderShot();
  renderRuns(runs);
}

/** Shows the picked record, else the re-shoot of unsaved edits, else the newest sheet. */
function renderShot() {
  if (!latest) return;
  const { runs, current } = latest;
  const edits = liveEdits ?? steps.edits;
  // Without edits the newest sheet shows; redo brings the re-shoot back.
  const own = !selected && reshoot && Object.keys(edits).length ? reshoot : null;
  const outdated =
    !!own && (own.edits !== edits || own.version !== shown?.version || own.modelKey !== shown?.modelKey);
  reshootTag.hidden = !own;
  reshootTag.dataset.state = own ? (outdated ? 'stale' : 'fresh') : '';
  reshootTag.textContent = outdated ? '手動重拍，已過期' : '手動重拍，尚未儲存';
  if (own) {
    const key = 'reshoot:' + own.url;
    if (shot.dataset.run !== key) {
      shot.dataset.run = key;
      shot.src = own.url;
    }
    shot.alt = '手動重拍的四視圖，尚未儲存';
    shot.hidden = false;
    shotEmpty.hidden = true;
    zoomButton.disabled = false;
    zoomButton.setAttribute('aria-label', '放大圖片：手動重拍的四視圖');
    caption.textContent = outdated
      ? '重拍後又有調整，這張圖片與目前姿勢不同'
      : '目前的調整尚未寫入姿勢檔';
    historyTag.hidden = latestButton.hidden = true;
    return;
  }
  const shownId = selected ?? current?.sheet?.runId ?? null;
  const picked = runs.find((run) => run.id === shownId);
  if (shownId) {
    if (shot.dataset.run !== shownId) {
      shot.dataset.run = shownId;
      shot.src = imageUrl(shownId);
    }
    shot.alt = picked ? describe(picked) : '';
    shot.hidden = false;
    shotEmpty.hidden = true;
    zoomButton.disabled = false;
    zoomButton.setAttribute('aria-label', '放大圖片' + (picked ? '：' + describe(picked) : ''));
  } else {
    delete shot.dataset.run;
    shot.removeAttribute('src');
    shot.hidden = true;
    shotEmpty.hidden = false;
    shotEmpty.textContent = runs.length || current ? '尚無四視圖' : '等待首次出圖';
    zoomButton.disabled = true;
    zoomButton.removeAttribute('aria-label');
  }
  caption.textContent = picked ? describe(picked) : '';
  historyTag.hidden = latestButton.hidden = !selected;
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
/** IK chain whose upper two bones a drag of this wrist or ankle edits. */
const limbOf: Partial<Record<string, TargetKey>> = {
  leftHand: 'leftWrist',
  rightHand: 'rightWrist',
  leftFoot: 'leftAnkle',
  rightFoot: 'rightAnkle',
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
/** Same color as the marker in the 3D view. Color is never the only cue: names carry 左 or 右 too. */
const sideOf = (name: string) => /^(left|right)/.exec(name)?.[0] ?? 'center';
function sideDot(name: string) {
  const dot = document.createElement('span');
  dot.className = 'swatch ' + sideOf(name);
  dot.setAttribute('aria-hidden', 'true');
  return dot;
}
/** The three angles in fixed columns, so values line up between rows and while dragging. */
function angleCells(angles: Vec) {
  const row = document.createElement('span');
  row.className = 'axes';
  angles.forEach((value, i) => {
    const cell = document.createElement('span');
    const axis = document.createElement('span');
    axis.className = 'axis';
    axis.textContent = 'XYZ'[i];
    cell.append(axis, ' ' + degrees(value));
    row.append(cell, ' ');
  });
  return row;
}
/** List row with the side dot in its own column. */
function dotted(name: string, ...content: (string | Node)[]) {
  const item = document.createElement('li');
  const text = document.createElement('div');
  text.append(...content);
  item.append(sideDot(name), text);
  return item;
}
const jointOrder = [...bodyJoints, ...fingerJoints];
const byJointOrder = (a: string, b: string) => {
  const rank = (name: string) =>
    (jointOrder.indexOf(name) + jointOrder.length + 1) % (jointOrder.length + 1);
  return rank(a) - rank(b);
};

/**
 * Applies the newest state unless unsaved edits, a drag or a request are in the way; with edits, a
 * changed pose raises the conflict or switch prompt instead.
 */
function settle() {
  if (dragging || busy) return;
  const dirty = isDirty(steps);
  if (pendingConflict && (!dirty || classify(shown, true, pendingConflict) === 'refresh'))
    pendingConflict = null;
  const next = latest?.current ?? null;
  const target = pendingConflict ?? next;
  const kind = pendingConflict ? 'conflict' : classify(shown, dirty, next);
  prompt = null;
  if (kind === 'apply') {
    if (shown?.path !== target?.path && target?.path !== keepJointFor) choose(null);
    keepJointFor = null;
    shown = target;
    steps = emptyHistory;
    dropReshoot();
    // Messages about edits that are gone now; a save result stays readable.
    if (!['saved', 'preview-error'].includes(notice.dataset.kind ?? '')) setNotice(null);
  } else if (kind === 'refresh') {
    // Same pose content: take the newer record ID but keep the history, including redo steps.
    shown = target;
  } else if (kind === 'conflict' || kind === 'switch') prompt = { kind, target: target! };
  if (reshoot && reshoot.path !== shown?.path) dropReshoot();
  renderPrompt();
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
  joint = fromView ? bone : viewport.select(bone);
  jointSelect.value = joint ?? '';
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
  const locked = dragging || !!busy;
  undoButton.disabled = locked || !steps.past.length;
  redoButton.disabled = locked || !steps.future.length;
  discardButton.disabled = locked || !isDirty(steps);
  loadButton.disabled = keepButton.disabled = switchButton.disabled = locked;
  // A conflict has to be answered first: saving against the old version would only fail again.
  saveButton.disabled = reshootButton.disabled =
    locked || !shown || !isDirty(steps) || prompt?.kind === 'conflict';
  saveButton.textContent = busy === 'save' ? '儲存中…' : '儲存';
  reshootButton.textContent = busy === 'preview' ? '重拍中…' : '重拍';
  saveTarget.textContent = shown?.path ?? '';
  renderShot();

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
  jointSelect.disabled = locked || !names.length;

  const info = joint ? describeJoint(joint, edits) : null;
  jointSide.hidden = !joint;
  jointSide.className = 'swatch ' + sideOf(joint ?? '');
  anglesBox.dataset.bone = joint ?? '';
  anglesBox.replaceChildren(
    joint && info ? angleCells(info.angles) : '點選 3D 畫面中的圓點，或從清單選取關節。',
  );
  // A drag of a wrist or ankle edits the two bones above it, so their warnings are listed too.
  const limb = joint ? limbOf[joint] : undefined;
  const warnings = [
    ...(info?.warnings ?? []),
    ...(limb
      ? chains[limb].slice(0, 2).flatMap((bone) => describeJoint(bone, edits)?.warnings ?? [])
      : []),
  ];
  warningList.hidden = !warnings.length;
  warningList.replaceChildren(
    ...warnings.map((w) => {
      const [lo, hi] = w.bounds;
      const label = boneLabel(w.bone);
      const item = dotted(
        w.bone,
        `${label}${/[A-Za-z0-9]$/.test(label) ? ' ' : ''}的 ${w.axis.toUpperCase()} 軸為 ${degrees(w.value)}，` +
          `超出允許範圍 ${degrees(lo)} 至 ${degrees(hi)}` +
          (w.clamped ? '，已截斷為邊界值' : ''),
      );
      item.dataset.bone = w.bone;
      item.dataset.axis = w.axis;
      return item;
    }),
  );

  const items = (Object.keys(edits) as Bone[]).sort(byJointOrder).map((bone) => {
    const item = dotted(bone, boneLabel(bone), angleCells(edits[bone]!));
    item.dataset.bone = bone;
    return item;
  });
  for (const key of shown ? releasedTargets(shown.pose.ikTargets, edits) : []) {
    const item = dotted(key, `儲存時將移除 IK 目標：${targetNames[key] ?? key}（${key}）`);
    item.dataset.target = key;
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

function renderPrompt() {
  const appeared = !!prompt && conflictBox.hidden && switchBox.hidden;
  conflictBox.hidden = prompt?.kind !== 'conflict';
  switchBox.hidden = prompt?.kind !== 'switch';
  // The panel scrolls on its own in wide windows and may be showing the history. In narrow ones the
  // page scrolls instead, and this leaves it where it is.
  if (appeared) sidePanel.scrollTop = 0;
  if (!prompt || !shown) return;
  const { target } = prompt;
  if (prompt.kind === 'conflict')
    conflictText.textContent =
      (target.version !== shown.version
        ? 'AI 已改寫這份姿勢檔，但你還有未儲存的調整。'
        : 'AI 已改用不同的模型、角度限制或截斷設定重新出圖，但你還有未儲存的調整。') +
      '按「載入 AI 版本」會放棄你的調整；按「保留我的調整」則以你調整過的骨骼為準，其餘骨骼採用 AI 的版本。';
  else
    switchText.textContent =
      `AI 已改用另一份姿勢 ${target.poseId}（${target.path}）。` +
      `3D 畫面仍顯示你調整中的 ${shown.poseId}，你可以先儲存到原檔再切換。`;
}

type NoticeKind =
  'busy' | 'saved' | 'preview-error' | 'save-error' | 'reshot' | 'reshoot-error' | 'kept';
/** One message about the latest request or choice; `path` adds the copyable path of a new file. */
function setNotice(kind: NoticeKind | null, text = '', path: string | null = null) {
  notice.hidden = !kind;
  notice.dataset.kind = kind ?? '';
  notice.classList.toggle('failed', !!kind && /error/.test(kind));
  noticeText.textContent = text;
  savedBox.hidden = !path;
  savedPath.textContent = path ?? '';
  copyButton.textContent = '複製路徑';
}

function dropReshoot() {
  if (!reshoot) return;
  URL.revokeObjectURL(reshoot.url);
  reshoot = null;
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
      // A success message describes edits that are gone now; failures and the kept list still apply.
      if (['saved', 'preview-error', 'reshot'].includes(notice.dataset.kind ?? '')) setNotice(null);
    }
    render();
    settle();
  },
});

function step(change: (steps: Steps) => Steps) {
  if (dragging || busy) return;
  steps = change(steps);
  settle();
}
undoButton.addEventListener('click', () => step(undo));
redoButton.addEventListener('click', () => step(redo));
discardButton.addEventListener('click', () => step(() => emptyHistory));
jointSelect.addEventListener('change', () => choose((jointSelect.value || null) as Bone | null));

// ---- Conflict and switch prompts ------------------------------------------------------------

loadButton.addEventListener('click', () => {
  if (busy || dragging || prompt?.kind !== 'conflict') return;
  shown = prompt.target;
  steps = emptyHistory;
  pendingConflict = null;
  dropReshoot();
  setNotice(null);
  settle();
});

keepButton.addEventListener('click', () => {
  if (busy || dragging || prompt?.kind !== 'conflict' || !shown) return;
  const before = shown;
  const { target } = prompt;
  const kept = steps.edits;
  const both = overlaps(kept, before, target).sort(byJointOrder);
  const changed: string[] = [];
  // Other limits or clamping: every step is checked again, so the 3D view, the list and the saved
  // file keep agreeing, and the stored warnings follow the new limits.
  if (JSON.stringify(before.limits) !== JSON.stringify(target.limits) || before.clamp !== target.clamp) {
    const { limits, clamp } = target;
    steps = mapHistory(steps, (edits) => {
      const next: Edits = {};
      const note: Notes = {};
      for (const [bone, value] of Object.entries(edits) as [Bone, Vec][]) {
        const angles = editedAngles(bone, value, value, limits, clamp);
        next[bone] = angles;
        note[bone] = { angles, warnings: checkAngles({ [bone]: [...value] as Vec }, limits, clamp) };
        if (edits === kept && angles.some((v, i) => v !== value[i]))
          changed.push(`${boneLabel(bone)}：${formatAngles(value)} → ${formatAngles(angles)}`);
      }
      notes.set(next, note);
      return next;
    });
  }
  shown = target;
  pendingConflict = null;
  const joined = both.map(boneLabel).join('、');
  setNotice(
    'kept',
    '已保留你的調整，其餘骨骼採用 AI 的版本。' +
      (both.length
        ? `雙方都改過${/^[A-Za-z0-9]/.test(joined) ? ' ' : ''}${joined}，目前先採用你的角度，請在儲存前確認。`
        : '沒有雙方都改過的骨骼。') +
      (changed.length ? '\n新的角度限制截斷了下列調整：\n' + changed.join('\n') : ''),
  );
  settle();
});

switchButton.addEventListener('click', () => {
  if (busy || dragging || prompt?.kind !== 'switch') return;
  steps = emptyHistory;
  pendingConflict = null;
  settle();
});

// ---- Save and re-shoot ----------------------------------------------------------------------

/** Sends the edits; editing, prompts and AI updates wait until the reply is handled. */
async function send(kind: 'save' | 'preview') {
  if (busy || dragging || !shown || !isDirty(steps) || prompt?.kind === 'conflict') return;
  const base = shown;
  const edits = steps.edits;
  const verb = kind === 'save' ? '儲存' : '重拍';
  busy = kind;
  viewport.setEditable(false);
  setNotice('busy', verb + '中…');
  renderEditor();
  try {
    let response: Response;
    let body: unknown;
    try {
      response = await fetch('/' + kind, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          runId: base.runId,
          version: base.version,
          bones: edits,
        } satisfies EditRequest),
        signal: AbortSignal.timeout(requestTimeout),
      });
      // Read inside the try: a reply cut short counts as no reply.
      const type = response.headers.get('content-type') ?? '';
      body =
        response.ok && kind === 'preview'
          ? await response.blob()
          : type.startsWith('application/json')
            ? await response.json()
            : await response.text();
      // Checked before the edits are dropped: an unexpected body counts as no reply.
      const reply = body as Partial<SaveReply> | null;
      if (
        response.ok &&
        kind === 'save' &&
        (typeof reply?.path !== 'string' || typeof reply.state?.instance !== 'string')
      )
        throw Error('unexpected save reply');
    } catch {
      if (kind === 'save')
        setNotice(
          'save-error',
          '儲存結果不明：無法連到伺服器或沒有收到回應，但檔案可能已經寫入。調整仍保留在畫面上，' +
            '恢復連線後可再按「儲存」；若檔案已寫入，網頁會改以衝突提示讓你選擇。' +
            '若內建姿勢已另存新檔，網頁會改以切換提示列出新檔；這時再按「儲存」會再建立一份新檔。',
        );
      else setNotice('reshoot-error', '重拍失敗：無法連到伺服器或沒有收到回應。調整仍保留在畫面上。');
      return;
    }
    if (response.ok && kind === 'save') saved(base, body as SaveReply);
    else if (response.ok) reshot(base, edits, body as Blob);
    else failed(kind, base, response.status, body);
  } finally {
    busy = null;
    viewport.setEditable(true);
    settle();
  }
}

function saved(base: Current, reply: SaveReply) {
  steps = emptyHistory;
  pendingConflict = null;
  // Within one instance a newer state that already arrived over SSE wins.
  if (!latest || reply.state.instance !== latest.instance || reply.state.revision >= latest.revision)
    latest = reply.state;
  dropReshoot();
  keepJointFor = reply.path;
  const moved = reply.path !== base.path;
  setNotice(
    reply.previewError ? 'preview-error' : 'saved',
    // The server names the failed step: 重拍失敗 or 執行紀錄寫入失敗.
    (reply.previewError ? `已儲存，但${reply.previewError}` : '已儲存，並重拍四視圖。') +
      (moved ? '\n內建姿勢不會被覆寫，因此調整已另存為新檔，之後的儲存都會寫入這份新檔：' : ''),
    moved ? reply.path : null,
  );
  render();
}

function reshot(base: Current, edits: Edits, image: Blob) {
  dropReshoot();
  reshoot = {
    url: URL.createObjectURL(image),
    edits,
    version: base.version,
    path: base.path,
    modelKey: base.modelKey,
  };
  selected = null; // the new sheet replaces a record picked from the history
  setNotice('reshot', '已依目前的調整重拍，但這些調整尚未寫入姿勢檔。');
  render();
}

function failed(kind: 'save' | 'preview', base: Current, status: number, body: unknown) {
  const prefix = kind === 'save' ? '儲存失敗' : '重拍失敗';
  const verb = kind === 'save' ? '儲存' : '重拍';
  const level = kind === 'save' ? 'save-error' : 'reshoot-error';
  const reason =
    typeof body === 'object' && body && typeof (body as { error?: unknown }).error === 'string'
      ? (body as { error: string }).error
      : `HTTP ${status}`;
  if (status === 409) {
    const reply = body as ConflictReply;
    const now = latest?.current;
    if (latest && now && now.path === reply.current.path) {
      if (now.version === base.version) {
        // The page still holds the version the server just rejected: take the file content from the
        // reply but keep the newer record, model and limits the page already knows.
        const merged: Current = {
          ...now,
          poseId: reply.current.poseId,
          version: reply.current.version,
          pose: reply.current.pose,
          presetBones: reply.current.presetBones,
        };
        latest = { ...latest, current: merged };
        pendingConflict = merged;
      } else pendingConflict = now; // SSE already brought something at least as new
    } else pendingConflict = reply.current;
    setNotice(level, `${prefix}：${reason}`);
  } else if (status === 401)
    setNotice(
      level,
      `${prefix}：伺服器可能已重新啟動，需要重新授權。請在新分頁開啟終端機顯示的新網址，授權後再按「${verb}」。調整仍保留在畫面上。`,
    );
  else if (status === 404)
    setNotice(
      level,
      `${prefix}：伺服器找不到這次出圖的紀錄，可能已重新啟動並清理了舊紀錄。` +
        `請讓 AI 對 ${base.path} 重新執行 preview，收到新紀錄後再按「${verb}」。調整仍保留在畫面上。`,
    );
  // The server already names a failed re-shoot; do not say it twice.
  else
    setNotice(
      level,
      `${reason.startsWith(prefix) ? '' : prefix + '：'}${reason.replace(/[。.]?$/, '。')}調整仍保留在畫面上。`,
    );
}

saveButton.addEventListener('click', () => void send('save'));
reshootButton.addEventListener('click', () => void send('preview'));
copyButton.addEventListener('click', async () => {
  const text = savedPath.textContent ?? '';
  try {
    // Missing on pages opened over plain HTTP from another device.
    if (!navigator.clipboard) throw Error('no clipboard');
    await navigator.clipboard.writeText(text);
    copyButton.textContent = '已複製';
  } catch {
    const range = document.createRange();
    range.selectNodeContents(savedPath);
    const selection = getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    copyButton.textContent = '已選取，請按 Ctrl+C 複製';
  }
});
document.addEventListener('keydown', (event) => {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || event.key.toLowerCase() !== 'z') return;
  const target = event.target as HTMLElement | null;
  if (target?.closest('input, textarea, [contenteditable]:not([contenteditable="false"])')) return;
  if (dialog.open || dragging || busy) return;
  event.preventDefault();
  step(event.shiftKey ? redo : undo);
});

// ---- Views and tools ------------------------------------------------------------------------

let tool: Tool = 'move';
let view: ViewName = '3d';
const toolHints: Record<Tool, string> = {
  move: '拖曳手腕或腳踝，手肘與膝蓋會跟著彎曲；拖曳箭頭只沿單軸移動。其他關節以圓環旋轉。',
  rotate: '點選圓點選取關節，再拖曳圓環旋轉。',
};
// Only drags of wrists and ankles keep the plane; a ring rotation moves children in all three axes.
const planeHints: Record<ViewName, string> = {
  '3d': '',
  front: '在正面圖中拖曳手腕或腳踝只改變 X 與 Y。',
  side: '在側面圖中拖曳手腕或腳踝只改變 Y 與 Z。',
  top: '在俯視圖中拖曳手腕或腳踝只改變 X 與 Z。',
};
const panHint = '空白處：拖曳平移，滾輪或雙指縮放。';
const cameraHints: Record<ViewName, string> = {
  '3d': '空白處：拖曳旋轉視角，右鍵或雙指拖曳平移，滾輪或雙指縮放。',
  front: panHint,
  side: panHint,
  top: panHint,
};
function renderTools() {
  for (const button of viewButtons)
    button.setAttribute('aria-pressed', String(button.dataset.view === view));
  for (const button of toolButtons)
    button.setAttribute('aria-pressed', String(button.dataset.tool === tool));
  hint.textContent = toolHints[tool] + (tool === 'move' ? planeHints[view] : '') + cameraHints[view];
}
function setTool(next: Tool) {
  tool = next;
  viewport.setTool(next);
  renderTools();
}
for (const button of viewButtons)
  button.addEventListener('click', () => {
    view = button.dataset.view as ViewName;
    viewport.setView(view);
    renderTools();
  });
for (const button of toolButtons)
  button.addEventListener('click', () => setTool(button.dataset.tool as Tool));
document.addEventListener('keydown', (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  const key = event.key.toLowerCase();
  if (key !== 'g' && key !== 'r') return;
  const target = event.target as HTMLElement | null;
  if (target?.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])'))
    return;
  if (dialog.open || dragging) return;
  event.preventDefault();
  setTool(key === 'g' ? 'move' : 'rotate');
});
renderTools();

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
    const same = !!latest && state.instance === latest.instance;
    if (same && state.revision < latest!.revision) return;
    // An equal revision has the same content; keeping `latest` keeps a newer 409 result in it. The
    // render still runs, so failed images and models are retried on every reconnect.
    if (!same || state.revision > latest!.revision) {
      latest = state;
      // Newer content of the conflicting file replaces the one the 409 reported; content equal to
      // the edited version may be a late event, so it never clears the conflict.
      const next = state.current;
      if (
        pendingConflict &&
        next?.path === pendingConflict.path &&
        classify(shown, true, next) !== 'refresh'
      )
        pendingConflict = next;
    }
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
