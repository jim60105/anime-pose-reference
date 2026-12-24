# Proposal

## Why

使用者手動調整的角度必須回到 AI 使用的同一份 JSON，AI 才能接著修改。儲存時要保留繼承與其他欄位，也不能蓋掉 AI 剛寫入的內容。

## What Changes

- 新增儲存介面，只將指定骨骼的角度寫回姿勢檔，成功後自動重拍四視圖。
- 新增重拍介面，可預覽尚未儲存的調整，不改動姿勢檔。
- 姿勢檔已被改動時拒絕儲存，回傳目前內容供使用者決定。
- 內建姿勢庫不會被覆寫，改為建立繼承原姿勢的新檔。
- 肢體原本由 `ikTargets` 控制時，改動其上下兩節會移除該肢體的目標。

本變更只提供伺服器介面，操作按鈕由 `add-studio-save-controls` 加入。

## Batch: pose-studio

depends-on: add-pose-studio-viewer

- 衝突：與 `add-pose-run-records` 都會修改 `src/pose.ts`、`src/cli.ts`，與 `add-pose-studio-server`、`add-pose-studio-viewer` 都會修改 `src/studio/server.ts`、`src/studio/protocol.ts`，與 `add-studio-joint-rotation`、`add-studio-limb-dragging` 都會修改 `src/ik.ts`，須依序實作。

## Capabilities

### New Capabilities
- 無。

### Modified Capabilities
- `pose-studio`：新增寫回姿勢、衝突處理與重拍。

## Impact

新增 `src/edits.ts`、`src/job.ts`、`test/studio-saving.test.mjs`，修改 `src/pose.ts`、`src/cli.ts`、`src/ik.ts`（只匯出既有的鏈定義）、`src/studio/server.ts`、`src/studio/protocol.ts`。不改變姿勢格式，不新增套件。
