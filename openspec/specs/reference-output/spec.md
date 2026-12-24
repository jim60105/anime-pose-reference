# reference-output Specification

## Purpose

區分供修姿檢查的四視圖與正式控制圖，確保後者共用相機、解析度和可追溯的關節投影。用於檢查姿勢結構、重現視角並對接繪圖工作流程。

## Requirements

### Requirement: 試姿輸出
preview SHALL 僅產生 debug_sheet.png 與 report.json。

#### Scenario: 構圖檢查
- **WHEN** 主相機裁切人物
- **THEN** 報告包含裁切、佔比、3D 關節與警告，並顯示主視、正面、角色右側與 45 度俯視

### Requirement: 正式參考圖
render SHALL 以同一相機與解析度提供三點光源彩圖、黑白剪影、線性深度、視角法線、骨架與部位圖。

#### Scenario: 資料輸出
- **WHEN** 執行 render
- **THEN** 遮罩只有黑白，深度前景由遠至近映射至 0.15 到 1，背景黑，法線朝相機為正 Z

#### Scenario: 關節投影
- **WHEN** 完整手指骨架遭遮擋
- **THEN** keypoints.json 保留身體與雙手各 21 個投影點，openpose.png 使用同一組座標

### Requirement: 自訂模型圖庫輸出目錄

圖庫指令 SHALL 支援為自訂模型指定全新的輸出目錄，並保留原有預設路徑。

#### Scenario: 為自訂模型指定新目錄
- **WHEN** 以第一個位置參數或 `ANIME_POSE_MODEL` 選用自訂模型，並以第二個位置參數指定尚不存在且上層已存在的目錄；若使用環境變數，第一個位置參數傳空字串
- **THEN** 只在指定目錄為每項內建姿勢輸出同名 PNG 與 JSON，不另寫入預設目錄

#### Scenario: 拒絕重複使用指定目錄
- **WHEN** 自訂模型的第二個位置參數指向已存在的路徑
- **THEN** 指令以非零狀態退出，不改動該路徑內容

#### Scenario: 維持圖庫預設路徑
- **WHEN** 未傳第二個位置參數
- **THEN** 自訂模型仍寫入 `out/model-check/`，未選用自訂模型時使用內建人偶並寫入 `previews/`

#### Scenario: 內建圖庫不接受自訂輸出目錄
- **WHEN** 未選用自訂模型卻傳入第二個位置參數
- **THEN** 指令以非零狀態退出，不建立指定目錄或寫入 `previews/`

### Requirement: 本機角色目錄

專案簽出後 SHALL 提供 `characters/`，其中新增的使用者內容受 Git 忽略。

#### Scenario: 簽出專案並新增私人內容
- **WHEN** 簽出專案並在 `characters/` 放入模型、隱藏檔或子目錄中的檔案
- **THEN** 目錄中只有 `.gitignore` 受追蹤，新增內容均符合 Git 忽略規則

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
