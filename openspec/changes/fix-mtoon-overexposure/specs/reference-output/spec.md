## MODIFIED Requirements

### Requirement: 正式參考圖
render SHALL 以同一相機與解析度提供彩圖、黑白剪影、線性深度、視角法線、骨架與部位圖。模型的可見網格只要有一個材質是 MToon，包括 VRM 0.x 載入時轉換的 MToon，`--style vrm` 彩圖 SHALL 只用一盞方向光照明。其他彩圖與通道 SHALL 沿用三點光源。

#### Scenario: 資料輸出
- **WHEN** 執行 render
- **THEN** 遮罩只有黑白，深度前景由遠至近映射至 0.15 到 1，背景黑，法線朝相機為正 Z

#### Scenario: 關節投影
- **WHEN** 完整手指骨架遭遮擋
- **THEN** keypoints.json 保留身體與雙手各 21 個投影點，openpose.png 使用同一組座標

#### Scenario: MToon 彩圖不過曝
- **WHEN** 將內建人偶的全部材質改為 MToon，主色設為線性 RGB (0.87, 0.72, 0.65)，陰影色設為 (0.6, 0.45, 0.42)，分別存成 VRM 1.0 與 0.x 模型，以 standing-neutral 姿勢及 300 × 400 像素相機執行 `render --style vrm`
- **THEN** 在 `silhouette.png` 的前景範圍內，`color.png` 三個通道都達 254 以上的像素少於 1%，紅色通道平均值介於 200 到 250，且比藍色通道平均值高出 15 以上

#### Scenario: 替代材質沿用三點光源
- **WHEN** 以同一姿勢與相機，分別對內建人偶及其全部材質改為 MToon 的 VRM 1.0 版本執行 `render --style mannequin` 與 `preview`
- **THEN** 兩個模型的 `color.png`、`silhouette.png`、`depth.png`、`normal.png`、`part_id.png` 與 `debug_sheet.png` 解碼後逐像素相同

#### Scenario: 判定含 MToon 材質
- **WHEN** 載入內建人偶、只把第一個材質改為 MToon 的 VRM 1.0 版本，以及全部材質改為 MToon 的 VRM 0.x 版本
- **THEN** 內建人偶判定為不含 MToon 材質，後兩者判定為含 MToon 材質
