# pose-import Specification

## Purpose
把其他工具的姿勢檔轉成 1.0 版姿勢檔，讓預覽、渲染與 Pose Studio 只需讀取單一格式，並能離線檢查轉換結果是否有效。

## Requirements

### Requirement: 匯入 VRoid 姿勢檔
CLI SHALL 提供 `import <file>`，把 `Version` 為 1 的 VRoid Studio `.vroidpose` 轉成 1.0 版姿勢檔。輸出 SHALL 通過 `validate`，不含 `extends`，並寫入內建 `standing-neutral` 的完整相機、`grounding: "auto"` 與 `hipsOffset: [0, 0, 0]`。轉換不載入模型、不啟動瀏覽器。

#### Scenario: 獨立的姿勢檔
- **WHEN** 使用者對含 22 根身體骨骼的有效檔案 `seated-02.vroidpose` 執行 `import seated-02.vroidpose -o out/seated.json`
- **THEN** 指令以零狀態結束並印出含 `id`、`file`、`warnings` 的 JSON；輸出檔的 `id` 為 `seated-02`，沒有 `extends`，`camera` 等於 `standing-neutral` 的五個相機欄位，`bones` 含 22 根骨骼

#### Scenario: 印到標準輸出
- **WHEN** 使用者執行 `import seated-02.vroidpose --id my-pose`，未指定 `--out`
- **THEN** stdout 只含姿勢 JSON，其 `id` 為 `my-pose` 且不含 `$schema`，指令不寫入任何檔案

#### Scenario: 拒絕覆寫
- **WHEN** `--out` 指向的檔案已存在
- **THEN** 指令以非零狀態結束，既有檔案內容不變

### Requirement: 身體骨骼的旋轉換算
系統 SHALL 把每根骨骼的 Unity 四元數 `(x, y, z, w)` 換成 `(x, -y, -z, w)`，再轉成以 T 姿勢為基準的局部 XYZ 角度（度），在等價的角度組合中選用最符合預設角度限制的一組，再四捨五入到小數三位。骨骼名稱取 Unity 名稱並把首字改為小寫，例如 `LeftUpperArm` 對應 `leftUpperArm`。

#### Scenario: 已知角度
- **WHEN** `LeftUpperArm` 為 `(0, 0, 0.5, 0.8660254)`、`RightUpperArm` 為 `(0, 0, -0.5, 0.8660254)`、`Head` 為 `(0, 0.258819, 0, 0.9659258)`
- **THEN** 輸出依序為 `leftUpperArm: [0, 0, -60]`、`rightUpperArm: [0, 0, 60]`、`head: [0, -30, 0]`

#### Scenario: 四肢方向與來源一致
- **WHEN** 匯入檔案的 `VRoidCustomData.Positions` 記錄了擺姿後的關節位置
- **THEN** 依輸出角度從 `hips` 逐層組合旋轉後，左右上臂、前臂、大腿與小腿的方向和來源關節位置（X 取相反數）相差不到 2 度

### Requirement: 手勢與權重的對應
系統 SHALL 依 `L_`/`R_` 之後的名稱對應手勢：`Natural`→`relaxed`、`Grip`→`fist`、`V`→`peace`、`Open`→`open`、`Index`→`point`。權重 1 時寫入 `handPreset`；權重介於 0 與 1 時不寫該側 `handPreset`，改寫 15 根指骨，角度為手勢角度乘以權重；權重 0 時該側兩者都不寫。`Good` 寫成 `fist` 加上比讚專用的三根拇指角度。

#### Scenario: 完整手勢
- **WHEN** 左手為 `L_V`、權重 1
- **THEN** `handPreset.left` 為 `peace`，`bones` 沒有左手指骨

#### Scenario: 部分權重
- **WHEN** 左手為 `L_Natural`、權重 0.5
- **THEN** 輸出沒有 `handPreset.left`，左手 15 根指骨都已寫入，其中 `leftIndexProximal` 等於 `relaxed` 手勢的左手 `leftIndexProximal` 每個分量乘以 0.5 後四捨五入到小數三位

#### Scenario: 比讚
- **WHEN** 右手為 `R_Good`、權重 1
- **THEN** `handPreset.right` 為 `fist`，`bones` 寫入三根右手拇指骨且沒有右手四指的指骨，三根拇指骨的角度和同一份手勢的 `fist` 拇指不同

### Requirement: 拒絕無法轉換的檔案
系統 SHALL 在檔案不是 JSON、`Version` 不是 1、缺少任一根身體骨骼、四元數含非有限值或長度為零、手勢名稱不在對照表或前綴與左右不符、權重超出 0 到 1 時，以非零狀態結束並在 stderr 說明原因，欄位錯誤時含欄位名稱，且不寫入輸出檔。

#### Scenario: 缺少骨骼
- **WHEN** 檔案的 `BoneDefinition` 缺少 `LeftLowerLeg`，且指定了 `--out`
- **THEN** 指令以非零狀態結束，stderr 含 `LeftLowerLeg`，輸出檔不存在

#### Scenario: 未知手勢
- **WHEN** `RightHandAnimationName` 為 `R_Wave` 或 `L_Open`
- **THEN** 指令以非零狀態結束，stderr 含 `RightHandAnimationName`
