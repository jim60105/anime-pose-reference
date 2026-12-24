## ADDED Requirements

### Requirement: 彩圖與可編輯的骨架圖層

`render --svg-reference` SHALL 從同一組關節投影輸出透明、可編輯的 skeleton.svg 與疊在 color.png 上的 skeleton-overlay.png。

#### Scenario: 翻轉姿勢與滾轉相機
- **WHEN** 對 wave-casual 及其鏡像分別使用 640 × 384 像素、rollDeg 為 23 的相機
- **THEN** 兩圖尺寸與彩圖相同，SVG viewBox 為 `0 0 640 384`，原點在左上，X 向右、Y 向下；關節中心與 keypoints.json 相差不超過 0.01 像素，連線端點與對應中心重合
- **AND** SVG 疊在彩圖上與合成圖的筆畫位置一致，筆畫外像素不變；骨段在關節下方

#### Scenario: 解剖側與缺點
- **WHEN** 左腕投影到畫面右方，部分指骨缺失、部分點出框，仍有估算指尖
- **THEN** `joint-leftHand` 唯一且沿用角色左側，`edge-leftLowerArm-leftHand` 以起終點命名；缺失、深度無效或畫外點及其相連骨段不繪製，估算點保留並以 `data-estimated="true"` 標記

#### Scenario: 選項隔離
- **WHEN** 固定輸入，比對啟用與省略 `--svg-reference` 的合法正式輸出
- **THEN** 六張原圖像素與 keypoints.json 相同，省略時維持原有行為，成功 JSON 的 files 只列本次寫出的檔名

#### Scenario: 預覽拒絕選項
- **WHEN** 執行 `preview wave-casual --svg-reference`
- **THEN** CLI 指出該選項，以非零狀態退出且不寫檔
