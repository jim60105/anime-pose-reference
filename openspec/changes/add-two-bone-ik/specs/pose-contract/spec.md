## ADDED Requirements

### Requirement: 身體相對目標

姿勢 1.0 SHALL 接受選填物件 `ikTargets`，僅允許 `leftWrist`、`rightWrist`、`leftAnkle`、`rightAnkle`。每項必填 `relativeTo`（`hips` 或 `chest`）、`offset`（公尺）、`poleDirection`（無單位）。兩向量各含三個有限數值，方向不得為零。

#### Scenario: 離線驗證

- **WHEN** 對有效 FK 文件加入 `{"leftWrist":{"relativeTo":"hips","offset":[5,0,0],"poleDirection":[1,0,0]}}` 作為 `ikTargets`
- **THEN** `validate` 不載入模型即接受，不判斷能否到達；生成的 Draft 2020-12 結構描述列出目標與必填欄位

#### Scenario: 拒絕非法欄位

- **WHEN** 目標鍵、參照骨、向量格式不符，方向為零或目標內有額外欄位
- **THEN** `validate` 不啟動瀏覽器，以非零狀態指出 `ikTargets` 下的錯誤

#### Scenario: 繼承與清除

- **WHEN** 父姿勢指定雙腕，子姿勢省略 `ikTargets`、只指定左踝或指定空物件
- **THEN** 三種結果依序為繼承雙腕、僅保留左踝、清除全部目標，骨骼仍逐骨合併

#### Scenario: 左右交換

- **WHEN** 鏡像左腕和右踝目標
- **THEN** 變成右腕和左踝，兩向量各只反轉 X，參照骨與相機不變，再鏡像可還原目標
