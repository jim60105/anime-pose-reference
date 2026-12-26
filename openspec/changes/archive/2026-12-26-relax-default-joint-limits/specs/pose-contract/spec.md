## MODIFIED Requirements

### Requirement: 姿勢庫、角度限制與鏡像
系統 SHALL 提供站姿、坐姿、回頭、揮手與叉腰等內建姿勢，並能檢查關節角度是否超出限制、產生左右鏡像的姿勢。

#### Scenario: 角度超出限制
- **WHEN** 未指定 `--limits`，姿勢的 `leftLowerLeg` 為 `[160, 0, 0]`（度）
- **THEN** `validate` 預設發出一筆 `bone` 為 `leftLowerLeg`、`axis` 為 `x`、`value` 為 160、`bounds` 為 `[0, 155]` 的警告並保留原值，加上 `--clamp` 時才截斷至 155 度

#### Scenario: 小腿扭轉與側彎的預設限制
- **WHEN** 未指定 `--limits`，姿勢的 `leftLowerLeg` 為 `[90, 30, 0]`、`rightLowerLeg` 為 `[90, -30, 0]`，再以只含 `leftLowerLeg` 的姿勢依序檢查 `[90, 35, 0]` 與 `[90, 0, 15]`（各自單獨檢查）
- **THEN** 第一組沒有小腿警告；`[90, 35, 0]` 產生 `bone` 為 `leftLowerLeg`、`axis` 為 `y`、`bounds` 為 `[-30, 30]` 的警告，加上 `--clamp` 時 Y 截斷為 30；`[90, 0, 15]` 產生 `bone` 為 `leftLowerLeg`、`axis` 為 `z`、`bounds` 為 `[-10, 10]` 的警告

#### Scenario: 手肘彎曲的預設限制
- **WHEN** 未指定 `--limits`，姿勢的 `leftLowerArm` 為 `[0, -165, 0]`、`rightLowerArm` 為 `[0, 165, 0]`，再將 `leftLowerArm` 改為 `[0, -170, 0]`
- **THEN** 第一組沒有前臂警告；`[0, -170, 0]` 產生 `bone` 為 `leftLowerArm`、`axis` 為 `y`、`bounds` 為 `[-165, 5]` 的警告

#### Scenario: 左右鏡像
- **WHEN** 使用者對揮手姿勢執行 `mirror`
- **THEN** 左右骨骼的角度與手勢對調，髖部位移的 X 值正負相反，相機設定不變
