# Design

## Context

`add-pose-studio-saving` 提供 `POST /save`、`POST /preview` 與 409 的 `ConflictReply`。`add-studio-joint-rotation` 的網頁以 `shown` 保存編輯基準、以 `latest` 保存最近狀態，並由 `settle()` 在沒有未儲存的調整時套用更新。

## Goals / Non-Goals

**Goals:** 每種更新與回應都有明確的處理方式，任何失敗都不遺失調整。

**Non-Goals:** 不修改伺服器介面或寫檔規則，不提供逐骨選擇、三方合併或自動儲存，不處理多人同時編輯。

## Decisions

### 判斷更新

在 `src/studio/state.ts` 新增，仍不得匯入 DOM 或 Three.js：

```ts
export type Incoming = 'apply' | 'refresh' | 'conflict' | 'switch' | 'keep';
export function classify(shown: Current | null, dirty: boolean, incoming: Current | null): Incoming;
export type Basis = Pick<Current, 'pose' | 'presetBones'>;
export function overlaps(edits: Edits, before: Basis, after: Basis): Bone[];
```

- `classify` 依序判斷，取第一個符合的規則：
  1. `shown` 為 `null` 時為 `apply`。
  2. `incoming` 為 `null` 時，有未儲存的調整為 `keep`，否則為 `apply`。
  3. `path`、`version`、`modelKey`、`limits`、`clamp` 都相同時為 `refresh`。`limits` 以 `JSON.stringify` 比較。
  4. 沒有未儲存的調整時為 `apply`。
  5. `path` 不同為 `switch`，其餘為 `conflict`。
- `apply` 更新 `shown` 並清空歷程。`refresh` 更新 `shown` 但保留歷程，讓 `runId` 保持最新，也不會遺失重做步驟。`keep` 不做任何事。
- `settle()` 改用 `classify`，仍在收到狀態、歷程改變與拖曳結束時呼叫。使用者復原全部調整後，提示隨之消失並套用更新。
- 另保存 `pendingConflict: Current | null`，由 409 的 `ConflictReply.current` 設定。它不為 `null` 且仍有未儲存的調整時，`settle()` 一律以它顯示 `conflict`，優先於 `switch`。收到同一 `path` 的較新狀態時，以該狀態的 `current` 取代。內容與 `shown` 相同時清除。使用者選擇載入或保留、歷程變為空白，或切換姿勢時也清除，然後再次呼叫 `settle()`。
- 若不保存 `pendingConflict`，AI 改寫 A 後又對 B 出圖時，儲存 A 所得的衝突會立刻被切換提示蓋掉，使用者就無法選擇保留，每次儲存都會收到 409。
- `overlaps` 比較 `{ ...presetBones, ...pose.bones }`，列出使用者調整過且前後角度不同的骨骼。另對前後姿勢各呼叫 `releasedTargets`，更新後才出現的目標，將其上下兩節中使用者調整過的骨骼一併列出。

提示操作：

| 情形 | 操作 | 結果 |
| --- | --- | --- |
| `conflict` | 載入 AI 版本 | `shown` 改為新版，清空歷程 |
| `conflict` | 保留我的調整 | `shown` 改為新版，歷程不變，列出 `overlaps` |
| `switch` | 放棄調整並切換 | `shown` 改為新姿勢，清空歷程 |

`switch` 提示不阻擋編輯與儲存，也不提供關閉。儲存時一律使用 `shown.runId` 與 `shown.version`。

### 請求流程

- 儲存與重拍期間停用編輯與相關按鈕，暫停 `settle()`。`latest` 仍依 `instance` 與 `revision` 的規則更新。
- 儲存成功時清空歷程，將 `latest` 換成 `SaveReply.state`（同一 `instance` 中較新的狀態優先），再呼叫 `settle()`。`previewError` 不為 `null` 時顯示「已儲存，重拍失敗」。
- `SaveReply.path` 與原路徑不同時顯示新路徑與複製按鈕。`navigator.clipboard` 在以 HTTP 從其他裝置開啟時不可用，此時選取路徑文字供使用者自行複製。
- 409 設定 `pendingConflict`，再呼叫 `settle()` 顯示 `conflict` 提示。
- 404 表示伺服器重新啟動後，原紀錄也已被清理。保留調整並提示對原姿勢檔重新執行 `preview`，收到新紀錄後 `refresh` 或 `conflict` 會更新 `runId`，即可再次儲存。
- 其他錯誤與網路失敗顯示原因並保留調整。401 顯示 `add-pose-studio-server` 的重新授權提示。
- 重拍結果以 `URL.createObjectURL` 顯示，標示「你重拍，尚未儲存」，並記住當時的調整。調整或 `shown.version` 改變時標示過期。替換或儲存後釋放舊網址，改回顯示 `sheet`。

供測試使用的 `data-testid`：`reshoot`、`save`、`notice`、`conflict`、`conflict-load`、`conflict-keep`、`switch`、`saved-path`。

### AI 協作說明

在 `SKILL.md` 以英文新增一節，內容包含：

- 每次修改前重新讀取姿勢檔。檔案中與先前寫入不同的角度是使用者的決定，除非使用者要求，否則不還原。
- `ikTargets` 中消失的項目是手動調整所解除，不自行加回。
- 使用者調整內建姿勢後，結果存於 `out/.studio/poses/`。使用者表示已儲存但原檔沒有變化時，讀取 `out/.studio/runs/` 中 `source` 為 `studio` 的最新 `run.json`，接著使用其中的 `poseFile`。

### 人工檢視紀錄

在 `out/studio-review.md` 記錄衝突與切換提示是否容易理解、按鈕狀態是否清楚，以及 AI 能否依 `SKILL.md` 接續手動調整。

## Risks / Trade-offs

- [保留調整可能與 AI 的新姿勢不協調] → 逐一列出重疊骨骼，並在儲存前顯示結果。
- [AI 未重新讀檔就整份覆寫] → 以 `SKILL.md` 規範，伺服器無法阻止其他行程寫檔。
