# Spec Delta

## ADDED Requirements

### Requirement: 視角法線的 X 軸方向

`render` SHALL 接受 `--normal-x right|left`，以畫面右方為預設正向。選擇 `left` 時，僅反轉 `normal.png` 前景法線的 X 分量，與 `--normal-y up|down` 獨立生效。

#### Scenario: 預設方向

- **WHEN** 固定內建模型、姿勢、相機及樣式，分別省略方向選項及指定 `--normal-x right --normal-y up`
- **THEN** 兩張法線圖逐像素相同，向右的法線分量對應較高的紅色值

#### Scenario: 只切換 X 軸

- **WHEN** 固定其餘輸入，在 Y 軸向上及向下兩種設定中，分別比對 `right` 和 `left` 的輸出
- **THEN** 剪影前景中相同位置的 8 位元紅色值相加為 255，量化誤差至多 1，綠色、藍色及透明度相同
- **AND** 法線圖背景保持黑色且透明度不變，其他 PNG 的尺寸及像素、`keypoints.json` 內容均相同

#### Scenario: 同時反轉兩軸

- **WHEN** 同一輸入分別採用預設方向及 `--normal-x left --normal-y down`
- **THEN** 前景每個像素的紅色與綠色通道各自與原值相加為 255，誤差各至多 1，藍色與透明度不變，背景像素相同

#### Scenario: 拒絕無效方向

- **WHEN** `render` 收到 `--normal-x up` 或 `--normal-x` 缺少引數
- **THEN** CLI 以非零狀態結束，標示出錯選項且不寫入輸出檔
