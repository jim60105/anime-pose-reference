// Read-only studio page: follows the server state over SSE and only writes text through textContent.
import type { PublicRun, StudioState } from './protocol.js';
import { createViewport } from './viewport.js';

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
// Failures are shown inside the 3D area only; the rest of the page keeps working.
const viewport = createViewport($<HTMLDivElement>('#stage'));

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
  empty.hidden = runs.length > 0 || !!current || !!state.error;
  details.hidden = !current;
  if (current) {
    poseId.textContent = current.poseId;
    posePath.textContent = current.path;
    model.textContent = current.model;
    document.title = current.poseId + ' · 姿勢工作室';
  } else document.title = '姿勢工作室';
  stale.hidden = !current?.sheet || current.version === current.sheet.version;
  errorBox.hidden = !state.error;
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
    if (state.current) viewport.show(state.current).catch(() => {});
    else viewport.clear(state.runs.length === 0);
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
