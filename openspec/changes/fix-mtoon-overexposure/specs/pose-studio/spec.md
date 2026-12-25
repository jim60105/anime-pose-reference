## ADDED Requirements

### Requirement: 3D 畫面的光源

網頁的 3D 畫面 SHALL 以與 `render --style vrm` 彩圖相同的光源規則照明模型。模型含 MToon 材質時只用一盞方向光，否則沿用三點光源。

#### Scenario: MToon 模型不過曝

- **WHEN** 最近一次出圖使用的模型，是將內建人偶全部材質改為 MToon、主色為線性 RGB (0.87, 0.72, 0.65) 的 VRM 1.0 版本，網頁載入該模型並顯示 standing-neutral 姿勢
- **THEN** 隱藏關節標記後，3D 畫布中紅色通道比藍色通道高出 15 以上的模型像素至少占畫布的 1%，三個通道都達 254 以上的像素少於模型像素的 1%
