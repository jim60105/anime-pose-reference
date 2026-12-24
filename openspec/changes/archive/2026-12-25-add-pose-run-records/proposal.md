# Proposal

## Why

Pose Studio 網頁要自動跟隨 AI 最近一次出圖，但 `preview` 和 `render` 結束後不會留下姿勢檔路徑、模型與圖片的對應關係。先讓 CLI 留下可查詢的執行紀錄，後續的網頁才有資料來源。

## What Changes

- `preview` 與 `render` 成功後，在專案的 `out/.studio/runs/` 寫入一筆紀錄與一張圖，兩種指令各保留最近 20 筆。
- 紀錄失敗時只在 stderr 警告，不改變結束狀態與 stdout。
- 新增環境變數 `ANIME_POSE_STUDIO_DIR`，讓測試使用獨立目錄，避免擠掉使用者的紀錄。
- `src/pose.ts` 拆出姿勢來源讀取函式，回傳實際路徑、原始 JSON 與版本雜湊。

## Batch: pose-studio

本變更是批次的第一項，沒有前置變更。後續依序為 `add-pose-studio-server`、`add-pose-studio-viewer`、`add-pose-studio-saving`、`add-studio-joint-rotation`、`add-studio-save-controls`、`add-studio-limb-dragging`。

- 衝突：與 `add-pose-studio-server`、`add-pose-studio-saving` 都會修改 `src/cli.ts`，與 `add-pose-studio-saving` 都會修改 `src/pose.ts`，須依序實作。

## Capabilities

### New Capabilities
- 無。

### Modified Capabilities
- `headless-runtime`：新增成功出圖後的執行紀錄。
- `reference-output`：釐清 `preview` 的兩個檔案限制只適用於輸出目錄。

## Impact

新增 `src/runs.ts` 與 `test/runs.test.mjs`，修改 `src/pose.ts`、`src/cli.ts`、`test/render.test.mjs`、`README.md`、`AGENTS.md`。不新增套件，不改變姿勢格式與圖片內容。
