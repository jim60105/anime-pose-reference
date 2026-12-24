## ADDED Requirements

### Requirement: 求解診斷與純 FK 重播

有有效目標時，系統 SHALL 在 `report.json` 和 `keypoints.json` 依目標回報 `ik`，僅 `render` 另存 `resolved.json` 並列入 `files`。

#### Scenario: 區分距離與角度限制

- **WHEN** 一腕超出最大距離，另一個幾何可達的腳踝因截斷角度而偏離
- **THEN** 兩者的 `reachable` 依序為假、真；各自提供兩節 `lengthsM`、貼地後世界座標 `targetM`、`actualM` 及兩點距離 `errorM`，`warnings` 包含超限骨、軸與是否截斷

#### Scenario: 重播描線參考圖

- **WHEN** 同一模型以純 FK 重播通過 `validate` 且無 `extends`、`handPreset`、`ikTargets` 的 `resolved.json`
- **THEN** 相機不變，所有關節世界位置誤差不超過 0.0001 公尺，畫面內的骨架投影偏差不超過 0.1 像素，SVG、手部裁圖與遮擋沿用同一份最終投影

#### Scenario: 沒有目標

- **WHEN** 省略 `ikTargets` 或傳入空物件
- **THEN** 不新增 `ik` 或 `resolved.json`，預覽與正式渲染沿用原有 FK 輸出
