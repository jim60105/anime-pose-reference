# Proposal

## Why

使用者看得到姿勢的問題，卻只能以文字請 AI 修改角度。讓使用者在 3D 畫面中直接點選並旋轉關節，可立即看到調整後的姿勢。

## What Changes

- 點選關節後顯示旋轉控制，並列出目前角度、超限警告與未儲存的變更。
- 加入復原、重做與放棄，離開前確認未儲存的調整。
- 使用者調整期間，AI 的更新不會蓋掉畫面。
- 旋轉手感與提示文字由人工依 `design.md` 的「人工檢視紀錄」審查。

本變更的調整只存在於網頁，儲存按鈕由 `add-studio-save-controls` 加入。

## Batch: pose-studio

depends-on: add-pose-studio-saving

- 衝突：與 `add-pose-studio-viewer`、`add-studio-limb-dragging` 都會修改 `src/studio/viewport.ts`，與最後兩項都會修改 `src/studio/page.ts`，與 `add-pose-studio-saving`、`add-studio-limb-dragging` 都會修改 `src/ik.ts`，須依序實作。

## Capabilities

### New Capabilities
- 無。

### Modified Capabilities
- `pose-studio`：新增關節旋轉與編輯歷程。

## Impact

新增 `src/studio/state.ts`、`test/studio-editing.test.mjs`，修改 `src/ik.ts`、`src/edits.ts`、`src/studio/` 的網頁檔案、`README.md`、`AGENTS.md`。使用 Three.js 內建的 `TransformControls`，不新增套件。
