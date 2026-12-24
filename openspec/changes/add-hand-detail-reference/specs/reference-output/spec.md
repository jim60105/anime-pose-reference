## ADDED Requirements

### Requirement: 手部放大圖與可逆座標

`render --hand-detail` SHALL 依角色左右手分別輸出放大四倍的原彩圖裁切與同尺寸透明骨架 SVG，提供可還原全圖像素座標的裁切資訊。此選項可單獨使用或與 `--svg-reference` 合用。

#### Scenario: 手靠近邊界
- **WHEN** 左腕與至少一個相鄰真實指根在畫面內且位置不同，左手有效點的水平範圍為 2 至 20.5 像素，右手完全出框
- **THEN** 只新增 hand-left.png 與 hand-left.svg；各軸從最小值向下取整減 8 至最大值向下取整加 9，裁至全圖邊界，左閉右開，故水平取 [0,29)，放大後寬 116 像素
- **AND** SVG 根節點以 data-x、data-y、data-width、data-height 記錄全圖來源矩形，data-scale 為 4；局部座標除以 4 加來源原點即為全圖座標，只含左手有效點與相鄰骨段，保留名稱與估算標記

#### Scenario: 資料不足
- **WHEN** 一側缺有效腕點，另一側沒有與腕點位置不同的有效實測指根
- **THEN** 仍成功輸出原通道，兩側均不產生手部檔案，成功 JSON 的 skippedHands 分側列出原因，不以估算點補足資格

#### Scenario: 過大裁切
- **WHEN** 某側裁切後任一邊超過 1024 像素
- **THEN** skippedHands 對該側回報 too-large，略過該對檔案，另一側獨立處理

#### Scenario: 選項隔離
- **WHEN** 固定輸入，比對啟用與省略 `--hand-detail` 的合法正式輸出
- **THEN** 六張原圖像素與 keypoints.json 相同，省略時維持原有行為，成功 JSON 的 files 只列本次寫出的檔名

#### Scenario: 預覽拒絕選項
- **WHEN** 執行 `preview wave-casual --hand-detail`
- **THEN** CLI 指出該選項，以非零狀態退出且不寫檔
