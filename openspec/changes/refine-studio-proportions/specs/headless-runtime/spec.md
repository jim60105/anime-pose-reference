# Spec Delta

## ADDED Requirements

### Requirement: 內建人偶

系統 SHALL 由專案程式重建內建人偶，產生內嵌資源的 VRM 1.0，具有軀幹、四肢與雙手手指骨骼，並包含 `upperChest`。重建 SHALL 不讀取其他模型檔。

#### Scenario: 重建結果一致

- **WHEN** 在兩個空白的工作目錄重建人偶，其中一個另有 `characters/` 模型檔
- **THEN** 兩份人偶的位元組相同

#### Scenario: 上胸獨立旋轉

- **WHEN** 以內建人偶套用 `upperChest` 繞 X 軸旋轉的姿勢，且不自動貼地
- **THEN** 頭部與左右手的位置改變，髖部、`chest` 與雙腳的位置不變
