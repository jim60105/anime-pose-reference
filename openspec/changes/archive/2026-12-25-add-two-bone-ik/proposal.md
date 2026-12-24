# Proposal

## Why

叉腰時，換一個手臂較短的模型，沿用相同關節角度就可能讓手腕離開腰側。指定手腕或腳踝相對髖部的位置，讓工具依模型比例計算角度，可減少反覆試調，也能量出差距。

## What Changes

- 姿勢 1.0 新增選填 `ikTargets`，支援離線驗證、繼承與鏡像。
- 預覽與正式渲染先套用正向運動學（FK），再以兩節逆向運動學（IK）求解，回報可達範圍、關節限制與末端誤差。
- 正式渲染有目標時另存 `resolved.json`，可用同一模型重播純 FK。保留四視圖、彩圖與 SVG 共用投影。叉腰外觀與描線便利性由人工依 `design.md` 的「人工檢視紀錄」審查。

## Capabilities

### New Capabilities
- 無。

### Modified Capabilities
- `pose-contract`：定義目標輸入、合併與反射規則。
- `headless-runtime`：依正規化骨骼長度求解，處理退化情形與角度限制。
- `reference-output`：輸出求解診斷與可重播姿勢。

## Impact

修改姿勢結構、CLI 與既有 Chromium 工作流程、生成的 Schema、測試及使用說明。沿用 TypeScript 和 Three.js，不新增執行環境，也不改內建姿勢、私人模型或描線格式。
