# Design

## Context

`src/pose.ts` 已有 `parseSource(path, text)`，能驗證尚未寫入的文字，`PoseSource.raw` 保留原始欄位順序。`src/worker.ts` 的 `run(job)` 會重用常駐瀏覽器，沒有時自行啟動。`src/ik.ts` 的 `chains` 定義四條肢鏈。伺服器的 `Current` 已含 `pose`、`limits`、`clamp`。

## Goals / Non-Goals

**Goals:** 提供可由網頁呼叫的寫回與重拍介面，並以自動測試證明不遺失 AI 的修改。

**Non-Goals:** 不加入按鈕或 3D 操作，不調整相機、手勢、`hipsOffset` 或 `grounding`，不提供任意路徑的另存新檔，不合併兩個版本。

## Decisions

### 調整的格式

調整只有 `Pose['bones']`，值為完整的三軸角度，沿用姿勢格式「新向量取代全部三軸」的規則。新增瀏覽器可用的 `src/edits.ts`，只能以 `import type` 匯入 `src/pose.ts`：

```ts
export type TargetKey = keyof typeof chains;
export function releasedTargets(targets: Pose['ikTargets'], bones: Pose['bones']): TargetKey[];
export function applyEdits(
  raw: Record<string, unknown>,
  pose: Pose, // resolved pose of the same source
  bones: Pose['bones'],
): Record<string, unknown>;
```

- `src/ik.ts` 匯出既有的 `chains`，不改內容。
- `releasedTargets` 回傳目前存在，且 `chains[key]` 前兩節任一出現在 `bones` 的目標。末端骨骼不算。
- `applyEdits` 不修改輸入。結果的 `bones` 為 `{ ...raw.bones, ...bones }`。只有 `releasedTargets` 非空時才設定 `ikTargets`，值為解析後全部目標減去已解除的項目，因為子姿勢的 `ikTargets` 會整組取代父姿勢。
- 網頁與伺服器共用 `releasedTargets`，請求不另傳解除清單。

在 `src/pose.ts` 匯出 `bones` 的 Zod 結構供伺服器驗證，並新增 `documentJson(raw)`：以兩格縮排輸出，再將純數字陣列收成一行，減少 AI 檔案的差異。下式已確認不影響字串內容與混合型別的陣列：

```ts
JSON.stringify(raw, null, 2).replace(
  /\[\n\s+(-?[\d.eE+-]+(?:,\n\s+-?[\d.eE+-]+)*)\n\s+\]/g,
  (_, items) => '[' + items.replace(/,\n\s+/g, ', ') + ']',
) + '\n';
```

既有的 `json()` 不變。

### 工作內容

新增 `src/job.ts`，將 `src/cli.ts` 組成 `Job` 的程式抽成 `poseJob`，CLI 與伺服器共用：

```ts
export type JobOptions = Omit<Job, 'pose' | 'warnings'>;
export function poseJob(pose: Pose, options: JobOptions): Job;
```

它呼叫 `check(pose, options.clamp, options.limits)`，再以 `expand` 展開手勢。伺服器使用 `mode: 'preview'`、紀錄中的 `model` 與 `style`，`normalX: 'right'`、`normalY: 'up'`。

### 介面

```ts
export type EditRequest = { runId: string; version: string; bones: Pose['bones'] };
export type SaveReply = { path: string; previewError: string | null; state: StudioState };
export type ConflictReply = { error: string; current: Current };
export type ErrorReply = { error: string };
```

| 路徑 | 成功 | 說明 |
| --- | --- | --- |
| `POST /preview` | 200 `image/png` | `bones` 可為空物件 |
| `POST /save` | 200 `SaveReply` | `bones` 至少一項 |

檢查順序為權杖 401、`Origin` 403、內容類型 415、大小 413、JSON 與結構 400、紀錄 404、版本 409、套用後驗證 422。`Origin` 必須等於 `'http://' + req.headers.host`。渲染失敗時 `/preview` 回傳 500 與 `ErrorReply`。

伺服器在記憶體保留啟動後看過的 `RunRecord`，以 `Map` 依 ID 查詢，圖片路由除外。如此使用者編輯較久、紀錄已被清理時仍可儲存。

所有 `POST` 經由同一條 Promise 佇列依序執行。兩個介面都以 `parseSource(path, documentJson(applyEdits(raw, pose, bones)))` 取得要拍攝的姿勢，不可直接合併骨骼，否則未解除的 IK 目標會蓋掉調整。`/save` 在佇列內同步完成讀檔、比對版本、上述轉換與寫檔，中間不使用 `await`。

### 寫檔

一般姿勢檔寫到同目錄的 `.<檔名>.<隨機字串>.tmp`，沿用原檔權限，再以 `renameSync` 取代 `PoseSource.path`。路徑已是 `realpath`，符號連結會保留。失敗時移除暫存檔。

`dirname(path)` 等於姿勢庫實際路徑時，改在 `studioDirectory()/poses/` 建立新檔。基底文件如下，再套用 `applyEdits`：

```json
{ "schemaVersion": "1.0", "id": "<id 前 95 字元>-edit", "extends": "<姿勢檔名去除 .json>" }
```

檔名為 `<原檔名>-edit.json`，已存在時依序使用 `-edit-2`、`-edit-3`。以 `writeFileSync` 的 `wx` 旗標建立，遇到 `EEXIST` 才換下一個名稱。

### 儲存後重拍

寫檔後以新內容執行 `poseJob` 與 `run`，成功時呼叫 `recordRun(newRun({ source: 'studio', mode: 'preview', image: 'debug_sheet', … }), sheet)`。渲染失敗時以 `image: null` 記錄，錯誤放入 `previewError`。寫入紀錄本身失敗時也放入 `previewError`，不回報儲存失敗。

伺服器另在記憶體保留最後一筆由 `newRun` 產生的紀錄，`refresh()` 取它與 `listRuns()[0]` 中 ID 較大者作為最新紀錄。因此不論重拍或寫入紀錄是否成功，新建的檔案都會成為目前姿勢，再次儲存不會從內建姿勢重新分支。回應前呼叫 `refresh()`，將最新的 `StudioState` 放入 `state`。

`startStudio` 的選項增加 `render?: typeof run`，預設為 `run`，供測試模擬失敗。

## Risks / Trade-offs

- [其他行程在比對版本後、改名前寫檔] → 同步區段將空窗縮到數毫秒，無法完全排除，因為 AI 的編輯工具不使用共同的鎖。
- [解除 IK 目標後，換模型不再依比例求解] → 只解除使用者實際調整的肢體，網頁會在儲存前列出。
- [重拍需數秒] → 使用者可先啟動 worker 重用瀏覽器。
