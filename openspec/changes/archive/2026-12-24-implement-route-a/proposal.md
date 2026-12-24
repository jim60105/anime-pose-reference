## Why

讓繪圖者與代理只改數字就能重現姿勢，利用同一個 VRM 骨架和相機同時校對構圖與輸出控制圖。減少每次重新設定視角造成的構圖誤差，並讓跨模型重用姿勢時能找出缺骨或裁切問題。

## What Changes

- 以 Zod 定義可繼承的姿勢、手勢、關節檢核與鏡像。
- 採 A 方案，提供 Linux 無頭、可常駐的 Chromium 渲染服務與診斷指令。
- 提供原創測試素體、五種姿勢、除錯表、正式控制圖與操作指引。

## Capabilities

### New Capabilities

- `pose-contract` — 數值姿勢與姿勢庫
- `headless-runtime` — 本機無頭渲染與環境診斷
- `reference-output` — 四視圖與多通道輸出

### Modified Capabilities

無。

## Impact

需要 Node 24、Chromium 與 WebGL2。第三方模型不隨專案散布。外部偵測器校準、專屬模型與下游生成留在本機驗收。
