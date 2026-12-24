# Proposal

## Why

本機用 NormalBaeDetector 比對兩種姿勢，反轉法線圖紅色通道後，X 軸平均誤差都下降。現有 `--normal-y` 只能調整綠色通道，使用者若要配合相反的 X 軸方向，還得另外處理前景遮罩。

## What Changes

- `render` 新增 `--normal-x right|left`，預設 `right` 沿用現有輸出。`left` 只反轉前景法線的 X 分量，可搭配 `--normal-y up|down`。
- 以內建人偶測試方向組合、錯誤輸入及其他輸出是否維持原狀。
- 在 `README.md` 和 `HANDOFF.md` 第 3 節補充 NormalBae 比對方法。依 `design.md` 的人工審閱清單檢查指引，本機比對可略過。

## Capabilities

### New Capabilities

### Modified Capabilities

- `reference-output`：讓使用者獨立選擇視角法線的 X 軸正向。

## Impact

變更範圍涵蓋 CLI、渲染工作參數、法線著色器及渲染測試。保留現有 JSON 與其他影像輸出。CI 不需私人模型、偵測器或權重。比對結果只供診斷方向，不代表下游生成品質。
