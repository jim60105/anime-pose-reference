# Spec Delta

## MODIFIED Requirements

### Requirement: 內建人偶

系統 SHALL 由專案程式重建內建人偶，產生內嵌資源的 VRM 1.0，具有軀幹、四肢與雙手的手指骨骼，並包含 `upperChest`。重建 SHALL 不讀取其他模型檔。拇指的 `Metacarpal`、`Proximal`、`Distal` 骨骼節點在 T 姿勢 SHALL 依 VRM 1.0 規範依序排列：左手沿 +X 與 +Z 的夾角平分線，右手沿 −X 與 +Z 的夾角平分線。

#### Scenario: 重建結果一致

- **WHEN** 在兩個空白的工作目錄重建人偶，其中一個另有 `characters/` 模型檔
- **THEN** 兩份人偶的位元組相同

#### Scenario: 上胸獨立旋轉

- **WHEN** 以內建人偶套用 `upperChest` 繞 X 軸旋轉的姿勢，且不自動貼地
- **THEN** 頭部與左右手的位置改變，髖部、`chest` 與雙腳的位置不變

#### Scenario: 拇指的靜止方向

- **WHEN** 讀取重建後模型檔中 `leftThumbProximal`、`leftThumbDistal`、`rightThumbProximal`、`rightThumbDistal` 節點相對於父節點的位移
- **THEN** 左手兩節的方向與 `(1, 0, 1)` 相差不到 1 度，右手兩節的方向與 `(−1, 0, 1)` 相差不到 1 度
