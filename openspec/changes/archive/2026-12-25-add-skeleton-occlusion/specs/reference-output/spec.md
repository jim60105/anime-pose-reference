## ADDED Requirements

### Requirement: 骨段遮擋判讀

`render --skeleton-occlusion` SHALL 在選用的骨架參考圖中依原生深度與部位證據分段，保留骨段 ID。SVG 以 data-visibility 區分 visible（實線）、occluded（虛線）與 unknown（半透明實線），合成圖使用同一筆畫。

#### Scenario: 局部交叉
- **WHEN** 前臂中心線在相機前方 2 公尺，兩端區域為自身表面，中段連續 20 像素為距離 1.6 公尺的對側前臂，深度範圍 1 至 3 公尺
- **THEN** 自身表面比骨頭近仍為實線，中段內部為虛線，分段無幾何缺口，交叉處可見線蓋住遮擋線

#### Scenario: 證據不足
- **WHEN** 取樣處為關節交界混色、背景、深度缺失或異部位深度差不足量化容差
- **THEN** 對應區間為 unknown，保留畫面內關節，缺少整組證據時全段為 unknown

#### Scenario: 共用部位或材質不一致
- **WHEN** 同手不同指骨交叉且取樣只辨識出同側手部，或 VRM 彩圖透明材質與資料通道的遮罩規則不同
- **THEN** 共用部位的重疊區或無法確認材質覆蓋的範圍標為 unknown

#### Scenario: 編輯分段
- **WHEN** 依 data-edge 選取同一骨段的所有繪製實例並隱藏
- **THEN** 該段所有狀態的筆畫消失，其他骨段與關節仍保留

#### Scenario: 手部與全圖共用判讀
- **WHEN** 同時選用 `--hand-detail --svg-reference` 且左手指骨部分遭軀幹遮擋
- **THEN** 手部 SVG 逆映射後的分段位置與狀態和全圖相同，手部 PNG 仍是原彩圖裁切

#### Scenario: 缺少輸出目標
- **WHEN** 未選 `--svg-reference` 或 `--hand-detail` 中的任何一項就要求遮擋判讀
- **THEN** CLI 指出缺少目標，以非零狀態退出且不寫檔

#### Scenario: 選項隔離
- **WHEN** 固定輸入，比對啟用與省略 `--skeleton-occlusion` 的合法正式輸出
- **THEN** 六張原圖像素與 keypoints.json 相同，省略時維持原有行為，成功 JSON 的 files 只列本次寫出的檔名

#### Scenario: 預覽拒絕選項
- **WHEN** 執行 `preview wave-casual --skeleton-occlusion`
- **THEN** CLI 指出該選項，以非零狀態退出且不寫檔
