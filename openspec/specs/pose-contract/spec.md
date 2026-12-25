# pose-contract Specification

## Purpose

定義不同模型可共用的姿勢格式，包含繼承順序、座標、角度限制與左右鏡像，讓使用者與 AI 代理不必啟動瀏覽器，就能驗證輸入並找出錯誤位置。

## Requirements

### Requirement: 可驗證的姿勢
CLI SHALL 以 Zod v4 驗證 1.0 版的姿勢檔與 VRM 骨骼名稱，專案 SHALL 由同一套定義產生 JSON Schema（Draft 2020-12）。位置以公尺為單位，旋轉以 XYZ 三軸角度表示，焦距採用 35 mm 等效焦距，解析度以像素為單位。

#### Scenario: 衍生姿勢
- **WHEN** 子姿勢指定 `extends`、內建手勢與單一指骨的角度
- **THEN** 子姿勢沿用父姿勢中未修改的相機與骨骼設定，明確指定的角度優先於內建手勢

#### Scenario: 無效輸入
- **WHEN** 姿勢檔含有循環繼承、未知的骨骼名稱或無效的相機設定
- **THEN** `validate` 不啟動瀏覽器，並以非零狀態結束

### Requirement: 姿勢庫、角度限制與鏡像
系統 SHALL 提供站姿、坐姿、回頭、揮手與叉腰等內建姿勢，並能檢查關節角度是否超出限制、產生左右鏡像的姿勢。

#### Scenario: 角度超出限制
- **WHEN** 膝蓋彎曲角度超過 135 度
- **THEN** 系統預設發出警告並保留原值，加上 `--clamp` 時才截斷至 135 度

#### Scenario: 左右鏡像
- **WHEN** 使用者對揮手姿勢執行 `mirror`
- **THEN** 左右骨骼的角度與手勢對調，髖部位移的 X 值正負相反，相機設定不變

### Requirement: 相對於身體的 IK 目標

1.0 版姿勢格式 SHALL 接受選填物件 `ikTargets`，其中只能使用 `leftWrist`、`rightWrist`、`leftAnkle`、`rightAnkle`。每項必填 `relativeTo`（`hips` 或 `chest`）、`offset`（公尺）、`poleDirection`（無單位）。兩向量各含三個有限數值，方向不得為零。

#### Scenario: 離線驗證

- **WHEN** 使用者在有效的純 FK 姿勢檔中加入 `{"leftWrist":{"relativeTo":"hips","offset":[5,0,0],"poleDirection":[1,0,0]}}` 作為 `ikTargets`
- **THEN** `validate` 不載入模型就接受這份檔案，也不判斷目標是否可達；JSON Schema（Draft 2020-12）列出可用的目標與必填欄位

#### Scenario: 拒絕非法欄位

- **WHEN** 目標名稱、`relativeTo` 或向量格式不符，`poleDirection` 為零向量，或目標含有額外欄位
- **THEN** `validate` 不啟動瀏覽器，指出 `ikTargets` 中的錯誤位置，並以非零狀態結束

#### Scenario: 繼承與清除

- **WHEN** 父姿勢指定雙腕，子姿勢省略 `ikTargets`、只指定左踝或指定空物件
- **THEN** 三種結果依序為沿用雙腕目標、只保留左踝目標、清除全部目標，`bones` 仍依骨骼名稱逐項合併

#### Scenario: 左右交換

- **WHEN** 使用者對含有左腕與右踝目標的姿勢執行 `mirror`
- **THEN** 目標改為右腕與左踝，兩個向量都只反轉 X 分量，`relativeTo` 與相機不變，再執行一次 `mirror` 可還原目標
