# Proposal

## Why

使用者已能在網頁旋轉關節，但調整還無法交回 AI。加入儲存、重拍與衝突選擇，讓使用者和 AI 可以輪流修改同一份姿勢檔。

## What Changes

- 加入儲存與重拍按鈕，分開顯示儲存失敗與重拍失敗。
- AI 同時改寫姿勢時，由使用者選擇載入 AI 版本或保留自己的調整。
- AI 換到另一份姿勢時，讓使用者決定何時切換。
- 更新 `SKILL.md`，要求 AI 修改前重新讀取姿勢檔並保留手動調整。
- 提示是否容易理解由人工依 `design.md` 的「人工檢視紀錄」審查。

## Batch: pose-studio

depends-on: add-studio-joint-rotation

- 衝突：與 `add-studio-joint-rotation`、`add-studio-limb-dragging` 都會修改 `src/studio/page.ts`，與 `add-studio-joint-rotation` 都會修改 `src/studio/state.ts`，須依序實作。

## Capabilities

### New Capabilities
- 無。

### Modified Capabilities
- `pose-studio`：新增網頁的儲存、重拍與衝突選擇。

## Impact

新增 `test/studio-save-controls.test.mjs`，修改 `src/studio/state.ts`、`src/studio/page.ts`、`src/studio/index.html`、`src/studio/studio.css`、`README.md`、`SKILL.md`。不改變伺服器介面，不新增套件。
