# Proposal

## Why

將手或腳移到指定位置時，逐一旋轉肩、肘、髖、膝很費時。讓使用者直接拖曳手腕與腳踝，由既有 IK 計算彎曲，並可限制在兩個維度內，避免前後位置意外改變。

## What Changes

- 手腕與腳踝可直接拖曳，手肘與膝蓋依現有兩節 IK 彎曲。
- 新增 3D、正面 XY、側面 YZ、俯視 XZ 四種視角。2D 視角中的拖曳只改變該平面的兩個座標。
- 新增移動與旋轉工具的切換。3D 視角另提供單軸移動。
- 拖曳手感與肢體彎曲是否自然由人工依 `design.md` 的「人工檢視紀錄」審查。

## Batch: pose-studio

depends-on: add-studio-save-controls

- 衝突：與 `add-studio-joint-rotation` 都會修改 `src/ik.ts`、`src/studio/viewport.ts`、`src/studio/page.ts`，與 `add-studio-save-controls` 都會修改 `src/studio/page.ts`，須依序實作。

## Capabilities

### New Capabilities
- 無。

### Modified Capabilities
- `pose-studio`：新增肢體末端的 3D 與 2D 拖曳。

## Impact

新增 `test/studio-dragging.test.mjs`，修改 `src/ik.ts`、`src/studio/viewport.ts`、`src/studio/page.ts`、`src/studio/index.html`、`src/studio/studio.css`、`README.md`。不改變姿勢格式、伺服器介面或 CLI 輸出。
