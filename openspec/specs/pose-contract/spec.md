# pose-contract Specification

## Purpose

定義可在不同模型間共用的數字姿勢、繼承順序、座標、關節限制和左右鏡像行為。讓人與代理可在不啟動瀏覽器時驗證輸入並精確定位錯誤。

## Requirements

### Requirement: 可驗證的姿勢
CLI SHALL 以 Zod v4 驗證 1.0 文件與 VRM 骨名，輸出 Draft 2020-12。單位為公尺、XYZ 角度、35mm 等效焦距與像素。

#### Scenario: 衍生姿勢
- **WHEN** 子文件指定 extends、手勢與單根指骨
- **THEN** 繼承未改相機與骨骼，明確角度優先於手勢

#### Scenario: 無效輸入
- **WHEN** 出現循環繼承、未知骨名或無效相機
- **THEN** validate 不啟動瀏覽器且回傳非零狀態

### Requirement: 姿勢庫與修正
系統 SHALL 提供站、坐、回頭、揮手、叉腰及關節範圍檢查和鏡像。

#### Scenario: 超限
- **WHEN** 膝屈角超過 135 度
- **THEN** 預設警告且保留原值，--clamp 時才截斷至 135 度

#### Scenario: 左右鏡像
- **WHEN** 對揮手姿勢執行 mirror
- **THEN** 左右骨與手勢對調，髖部 X 反號，相機保留
