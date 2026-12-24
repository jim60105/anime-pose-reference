# Proposal

## Why

四視圖只提供固定角度，看不清前後距離與遮住的關節。在 Pose Studio 顯示可自由環視的角色，讓使用者在 AI 改寫姿勢檔時立即看到 3D 結果。

## What Changes

- 網頁載入最近一次出圖使用的 VRM，套用目前姿勢並顯示關節圓點。
- 使用者可旋轉、平移與縮放視角，也可切換手指圓點。
- 將擺姿計算從 `src/browser.ts` 抽成無頭渲染與網頁共用的模組，現有輸出不變。
- 畫面清晰度與操作手感由人工依 `design.md` 的「人工檢視紀錄」審查。

## Batch: pose-studio

depends-on: add-pose-studio-server

- 衝突：與 `add-pose-studio-saving` 都會修改 `src/studio/server.ts`、`src/studio/protocol.ts`，與最後三項都會修改 `src/studio/page.ts`，與 `add-studio-joint-rotation`、`add-studio-limb-dragging` 都會修改 `src/studio/viewport.ts`，須依序實作。
- 衝突：`refine-studio-proportions` 會改變內建人偶的輸出，不可與本變更的重構前後比對同時實作。

## Capabilities

### New Capabilities
- 無。

### Modified Capabilities
- `pose-studio`：新增 3D 檢視與模型提供方式。

## Impact

新增 `src/stage.ts`、`src/studio/viewport.ts`、`test/studio-viewer.test.mjs`、`test/vrm0-fixture.mjs`，修改 `src/browser.ts`、`src/studio/` 的伺服器、協定與網頁、`README.md`、`AGENTS.md`。沿用 Three.js 與 `@pixiv/three-vrm`，不新增套件。
