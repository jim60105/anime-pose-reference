# Design

## Context

`src/cli.ts` 的 `preview`／`render` 動作先以 `loadPose` 解析姿勢，呼叫 `run`，再用區域函式 `save` 寫檔，最後由 `print` 輸出 JSON。`src/pose.ts` 的 `readPose` 同時負責找路徑、讀檔與合併繼承鏈，呼叫端拿不到實際路徑。動機見 `proposal.md`。

## Goals / Non-Goals

**Goals:** 提供後續變更可直接使用的 `src/runs.ts` 與 `PoseSource`。

**Non-Goals:** 不建立伺服器或網頁，不記錄 `validate`、`mirror`、`doctor`、`gallery`，不保存姿勢內容的歷史版本，不改 `src/worker.ts` 的協定。

## Decisions

### 姿勢來源

在 `src/pose.ts` 新增並匯出下列契約，`loadPose` 改為 `readSource(locatePose(file)).pose`，對外行為不變。

```ts
export type PoseSource = {
  path: string; // realpath
  raw: Record<string, unknown>; // JSON.parse result, never reordered by Zod
  pose: Pose; // same value loadPose returns
  version: string; // sha256 hex of text + '\0' + JSON.stringify(pose)
};
export function locatePose(file: string, dir = process.cwd()): string;
export function parseSource(path: string, text: string): PoseSource;
export const readSource = (path: string) => parseSource(path, readFileSync(path, 'utf8'));
```

- `locatePose` 沿用 `readPose` 目前的規則：先找相對路徑，再比對姿勢庫 ID，最後取 `realpathSync`。
- `readPose` 改為 `readPose(path, seen, text = readFileSync(path, 'utf8'))`，父姿勢以 `locatePose(child.extends, dirname(path))` 取得。保留循環與 32 層檢查及現有錯誤訊息。
- `parseSource` 接受尚未寫入磁碟的文字，供 `add-pose-studio-saving` 在寫檔前驗證。
- `raw` 必須取自 `JSON.parse`。已實測 `documentSchema.parse` 會依 schema 重排欄位，用它寫回會打亂 AI 的檔案。
- 版本同時涵蓋檔案文字與解析結果，父姿勢改變時也會更新。

### 紀錄格式

新增 `src/runs.ts`：

```ts
export type RunRecord = {
  id: string;
  createdAt: string; // ISO 8601 UTC
  source: 'cli' | 'studio';
  mode: 'preview' | 'render';
  poseId: string;
  poseFile: string; // PoseSource.path
  version: string; // PoseSource.version
  model: string; // absolute path
  style: 'vrm' | 'mannequin';
  clamp: boolean;
  limitsFile: string | null; // absolute path
  image: 'debug_sheet' | 'color' | null;
};
export const studioDirectory = () => process.env.ANIME_POSE_STUDIO_DIR || join(root, 'out/.studio');
export function newRun(fields: Omit<RunRecord, 'id' | 'createdAt'>): RunRecord; // no I/O
export function recordRun(run: RunRecord, image: Buffer | null): void;
export function listRuns(): RunRecord[]; // newest first
export function readRunImage(id: string): Buffer;
```

- `studioDirectory` 每次呼叫才讀環境變數。預設位置以 `root` 計算，不受工作目錄與 `TMPDIR` 影響，並已由 `.gitignore` 的 `out/` 涵蓋。不沿用 worker 的暫存目錄，因為沙箱中的 AI 與使用者終端機可能有不同的 `TMPDIR`。
- ID 為 `createdAt` 將 `:` 與 `.` 換成 `-`，再接 `-` 與 `randomBytes(4).toString('hex')`。合法格式為 `/^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z-[0-9a-f]{8}$/`，`readRunImage` 先檢查格式，不符就拋錯。
- 每筆紀錄是 `runs/<id>/`，內含 `run.json` 與選用的 `image.png`。先寫到 `runs/.tmp-<id>/`，再以 `renameSync` 改名。目錄權限為 `0700`，檔案為 `0600`。
- `image` 為 `null` 表示沒有圖片，供儲存成功但重拍失敗時使用。`recordRun` 的 `image` 參數與該欄位不一致時拋錯。
- `listRuns` 只讀符合 ID 格式的目錄，以 `z.strictObject` 驗證，略過失敗項目，依 ID 遞減排序。目錄不存在時回傳空陣列。
- 清理在改名後執行，依 `mode` 分組移除各組第 21 筆起的合法目錄，以及修改時間超過一小時的 `.tmp-*`。使用 `rmSync(path, { recursive: true, force: true })`，容許多個行程同時清理。分組可避免連續 `render` 擠掉四視圖。
- `newRun` 與寫檔分開，讓伺服器在寫入紀錄失敗時仍能以記憶體中的紀錄繼續運作。

### CLI 接入

動作開頭以 `readSource(locatePose(file))` 取代 `loadPose(file)`。所有輸出檔寫完、`print` 之前呼叫 `recordRun(newRun({ … }), image)`，`source` 為 `cli`。`preview` 傳 `output.images.debug_sheet`，`render` 傳 `output.images.color`。只在此呼叫外包 `try/catch`，失敗時執行 `console.error('執行紀錄寫入失敗：' + error.message)`。stdout JSON 不新增欄位。

`test/render.test.mjs` 的共用 `env` 加入 `ANIME_POSE_STUDIO_DIR: file('studio')`，讓測試不碰使用者的紀錄。

## Risks / Trade-offs

- [紀錄含私人模型路徑與畫面] → 只存在 Git 忽略的 `out/`，目錄僅限本人存取。
- [多個 AI 同時操作] → 以最新完成的一筆為準，不辨識執行者。
- [系統時鐘倒退] → 順序可能錯置，下次出圖後恢復，不另加鎖或計數器。
