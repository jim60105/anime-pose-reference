# Proposal

## Why

使用者看得到姿勢的問題，卻只能以文字請 AI 修改角度。讓使用者直接點選關節並旋轉，確認後存回同一份姿勢檔，可減少來回描述。

## What Changes

- 點選關節後顯示旋轉控制，並列出目前角度與超限警告。
- 加入復原、重做、放棄、重拍與儲存。
- 有未儲存的調整時，AI 的更新不會蓋掉畫面，由使用者選擇採用哪一方。
- 更新 `SKILL.md`，要求 AI 修改前重新讀取姿勢檔並保留手動調整。
- 旋轉手感與提示文字由人工依 `design.md` 的「人工檢視紀錄」審查。

## Batch: pose-studio

depends-on: add-pose-studio-saving

- 衝突：與 `add-pose-studio-viewer`、`add-studio-limb-dragging` 都會修改 `src/studio/page.ts`、`src/studio/viewport.ts`，與 `add-pose-studio-saving`、`add-studio-limb-dragging` 都會修改 `src/ik.ts`，須依序實作。

## Capabilities

### New Capabilities
- 無。

### Modified Capabilities
- `pose-studio`：新增關節旋轉、編輯歷程與衝突選擇。

## Impact

新增 `src/studio/state.ts`、`test/studio-editing.test.mjs`，修改 `src/ik.ts`、`src/studio/` 的網頁檔案、`README.md`、`SKILL.md`、`AGENTS.md`。使用 Three.js 內建的 `TransformControls`，不新增套件。
