# reference-output Specification

## Purpose

`preview` 輸出四視圖供檢查姿勢，`render` 則輸出正式的繪圖參考圖。所有正式參考圖都採用相同的相機、解析度與關節投影，以便核對姿勢、重現視角並銜接後續的繪圖工作。

## Requirements

### Requirement: 預覽輸出
`preview` SHALL 只在輸出目錄寫入 debug_sheet.png 與 report.json。

#### Scenario: 構圖檢查
- **WHEN** 主相機裁切人物
- **THEN** 報告記錄裁切狀況、人物在畫面中的比例、關節的 3D 座標與警告，四視圖則顯示主相機視角、正面、角色右側與 45 度俯視

### Requirement: 正式參考圖
`render` SHALL 以相同的相機與解析度輸出彩圖、黑白剪影、線性深度、視角空間法線、骨架與部位圖。模型的可見網格只要有一個材質是 MToon，包括 VRM 0.x 載入時轉換的 MToon，`--style vrm` 彩圖 SHALL 只用一盞方向光照明。其他彩圖與通道 SHALL 沿用三點光源。

#### Scenario: 資料輸出
- **WHEN** 執行 render
- **THEN** 剪影只含黑白兩色，深度圖的前景由遠至近對應 0.15 到 1，背景為黑色，法線以朝向相機為正 Z

#### Scenario: 關節投影
- **WHEN** 模型具有完整的手指骨骼，但手指遭到遮擋
- **THEN** keypoints.json 仍保留身體關節與左右手各 21 個關節的投影點，openpose.png 使用同一組座標

#### Scenario: MToon 彩圖不過曝
- **WHEN** 將內建人偶的全部材質改為 MToon，主色設為線性 RGB (0.87, 0.72, 0.65)，陰影色設為 (0.6, 0.45, 0.42)，分別存成 VRM 1.0 與 0.x 模型，以 standing-neutral 姿勢及 300 × 400 像素相機執行 `render --style vrm`
- **THEN** 在 `silhouette.png` 的前景範圍內，`color.png` 三個通道都達 254 以上的像素少於 1%，紅色通道平均值介於 200 到 250，且比藍色通道平均值高出 15 以上

#### Scenario: 替代材質沿用三點光源
- **WHEN** 以同一姿勢與相機，分別對內建人偶及其全部材質改為 MToon 的 VRM 1.0 版本執行 `render --style mannequin` 與 `preview`
- **THEN** 兩個模型的 `color.png`、`silhouette.png`、`depth.png`、`normal.png`、`part_id.png` 與 `debug_sheet.png` 解碼後逐像素相同

#### Scenario: 判定含 MToon 材質
- **WHEN** 載入內建人偶、只把第一個材質改為 MToon 的 VRM 1.0 版本，以及全部材質改為 MToon 的 VRM 0.x 版本
- **THEN** 內建人偶判定為不含 MToon 材質，後兩者判定為含 MToon 材質

### Requirement: 自訂模型圖庫輸出目錄

圖庫指令 SHALL 支援為自訂模型指定全新的輸出目錄，並保留原有預設路徑。

#### Scenario: 為自訂模型指定新目錄
- **WHEN** 以第一個位置參數或 `ANIME_POSE_MODEL` 選用自訂模型，並以第二個位置參數指定尚不存在且上層已存在的目錄；若使用環境變數，第一個位置參數傳空字串
- **THEN** 指令在指定目錄為每個內建姿勢輸出同名的 PNG 與 JSON，不寫入預設目錄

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

簽出的專案 SHALL 包含 `characters/` 目錄，Git SHALL 忽略使用者在其中新增的內容。

#### Scenario: 簽出專案並新增私人內容
- **WHEN** 使用者簽出專案，並在 `characters/` 放入模型、隱藏檔或子目錄中的檔案
- **THEN** Git 只追蹤目錄中的 `.gitignore`，並忽略所有新增的內容

### Requirement: 視角法線的 X 軸方向

`render` SHALL 接受 `--normal-x right|left`，並預設以畫面右方為正向。選擇 `left` 時，系統 SHALL 只反轉 `normal.png` 前景法線的 X 分量，不影響 `--normal-y up|down` 的設定。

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

`render --svg-reference` SHALL 依同一組關節投影輸出 skeleton.svg 與 skeleton-overlay.png。前者是背景透明、可編輯的骨架，後者是將骨架疊在 color.png 上的合成圖。

#### Scenario: 翻轉姿勢與滾轉相機
- **WHEN** 對 wave-casual 及其鏡像分別使用 640 × 384 像素、rollDeg 為 23 的相機
- **THEN** 兩圖尺寸與彩圖相同，SVG viewBox 為 `0 0 640 384`，原點在左上，X 向右、Y 向下；關節中心與 keypoints.json 相差不超過 0.01 像素，連線端點與對應中心重合
- **AND** SVG 疊在彩圖上與合成圖的筆畫位置一致，筆畫以外的像素不變；關節畫在連線上層

#### Scenario: 左右命名與缺少的關節點
- **WHEN** 角色左腕投影在畫面右方，模型缺少部分指骨，部分關節點超出畫面，且骨架仍含有估算的指尖
- **THEN** SVG 只有一個 `joint-leftHand`，名稱中的左右以角色為準；`edge-leftLowerArm-leftHand` 以連線的起點與終點命名
- **AND** 關節點缺少、深度無效或超出畫面時，系統不繪製該點與相連的連線；估算點則保留，並標記 `data-estimated="true"`

#### Scenario: 選項隔離
- **WHEN** 固定輸入，比對啟用與省略 `--svg-reference` 的合法正式輸出
- **THEN** 六張原圖像素與 keypoints.json 相同，省略時維持原有行為，成功 JSON 的 files 只列本次寫出的檔名

#### Scenario: 預覽拒絕選項
- **WHEN** 執行 `preview wave-casual --svg-reference`
- **THEN** CLI 指出該選項，以非零狀態退出且不寫檔

### Requirement: 手部放大圖與座標換算

`render --hand-detail` SHALL 從原彩圖分別裁切角色的左右手並放大四倍，再輸出相同尺寸的透明骨架 SVG。SVG SHALL 記錄裁切範圍，讓使用者能將局部座標換算回全圖的像素座標。此選項可單獨使用或與 `--svg-reference` 合用。

#### Scenario: 手靠近邊界
- **WHEN** 左腕與至少一個非估算的指根關節都在畫面內且位置不同，左手有效關節點的水平範圍為 2 至 20.5 像素，右手則完全超出畫面
- **THEN** 指令只新增 hand-left.png 與 hand-left.svg。各軸的裁切起點為最小值向下取整後減 8，終點為最大值向下取整後加 9，超出全圖的部分不計。範圍包含起點、不含終點，因此水平範圍為 [0,29)，放大後寬 116 像素
- **AND** SVG 根節點以 data-x、data-y、data-width、data-height 記錄裁切範圍在全圖中的位置與大小，data-scale 為 4。局部座標除以 4 再加上裁切起點，即為全圖座標
- **AND** SVG 只包含左手的有效關節點與相連的連線，並保留原本的名稱與估算標記

#### Scenario: 資料不足
- **WHEN** 一側的手腕關節點無效，另一側沒有任何有效、非估算且位置與手腕不同的指根關節
- **THEN** 指令仍成功輸出原有的圖檔，但兩側都不產生手部檔案。成功 JSON 的 skippedHands 分別列出左右手的略過原因。系統不使用估算點判斷是否符合輸出條件

#### Scenario: 過大裁切
- **WHEN** 某側裁切後任一邊超過 1024 像素
- **THEN** skippedHands 將該側的原因列為 too-large，系統不輸出該側的 PNG 與 SVG，並照常處理另一側

#### Scenario: 選項隔離
- **WHEN** 固定輸入，比對啟用與省略 `--hand-detail` 的合法正式輸出
- **THEN** 六張原圖像素與 keypoints.json 相同，省略時維持原有行為，成功 JSON 的 files 只列本次寫出的檔名

#### Scenario: 預覽拒絕選項
- **WHEN** 執行 `preview wave-casual --hand-detail`
- **THEN** CLI 指出該選項，以非零狀態退出且不寫檔

### Requirement: 骨架連線的遮擋判斷

`render --skeleton-occlusion` SHALL 依原解析度的深度圖與部位圖，將所選骨架參考圖中的連線分段，並保留連線的 ID。SVG SHALL 以 data-visibility 區分 visible（實線）、occluded（虛線）與 unknown（半透明實線），合成圖 SHALL 使用相同的筆畫。

#### Scenario: 局部交叉
- **WHEN** 前臂中心線位於相機前方 2 公尺，兩端取樣到前臂自身的表面，中段連續 20 像素取樣到距離 1.6 公尺的另一側前臂，深度範圍為 1 至 3 公尺
- **THEN** 前臂自身的表面雖然比骨骼靠近相機，兩端仍為實線。中段內部為虛線，各線段首尾相接，交叉處的實線蓋住虛線

#### Scenario: 無法判斷遮擋
- **WHEN** 取樣位置落在關節交界的混色區或背景、缺少深度，或取樣到其他部位但深度差未超過深度圖的量化容差
- **THEN** 對應的線段標為 unknown，畫面內的關節仍保留。若完全沒有可用的深度與部位資料，整條連線標為 unknown

#### Scenario: 共用部位或材質不一致
- **WHEN** 同一隻手的不同指骨互相交叉，而部位圖只能辨識出同一側的手部；或 VRM 彩圖的透明材質與資料通道採用不同的遮罩規則
- **THEN** 指骨重疊的區域，或無法確認材質是否遮住連線的範圍，標為 unknown

#### Scenario: 編輯分段
- **WHEN** 使用者依 data-edge 選取並隱藏同一條連線的所有線段
- **THEN** 該連線的筆畫不論狀態為何都消失，其他連線與關節仍保留

#### Scenario: 手部與全圖的判斷一致
- **WHEN** 同時選用 `--hand-detail --svg-reference` 且左手指骨有一部分遭軀幹遮擋
- **THEN** 手部 SVG 的線段換算回全圖座標後，位置與狀態都和全圖相同，手部 PNG 仍是從原彩圖裁切的內容

#### Scenario: 未指定骨架參考圖
- **WHEN** 使用者選用 `--skeleton-occlusion`，但沒有指定 `--svg-reference` 或 `--hand-detail`
- **THEN** CLI 指出必須搭配其中一個選項，以非零狀態退出且不寫檔

#### Scenario: 選項隔離
- **WHEN** 固定輸入，比對啟用與省略 `--skeleton-occlusion` 的合法正式輸出
- **THEN** 六張原圖像素與 keypoints.json 相同，省略時維持原有行為，成功 JSON 的 files 只列本次寫出的檔名

#### Scenario: 預覽拒絕選項
- **WHEN** 執行 `preview wave-casual --skeleton-occlusion`
- **THEN** CLI 指出該選項，以非零狀態退出且不寫檔

### Requirement: IK 求解結果與純 FK 姿勢檔

姿勢指定有效目標時，系統 SHALL 在 `report.json` 和 `keypoints.json` 的 `ik` 欄位記錄每個目標的求解結果。`render` SHALL 另存 `resolved.json` 並列入 `files`，`preview` 則不輸出這份檔案。

#### Scenario: 區分距離與角度限制

- **WHEN** 手腕的目標超出手臂能到達的最大距離，腳踝的目標則在可達範圍內，但腳踝因角度截斷而偏離目標
- **THEN** 兩者的 `reachable` 依序為假、真。各目標都以 `lengthsM` 記錄上下兩節骨骼的長度，以 `targetM` 與 `actualM` 記錄貼地後的世界座標，並以 `errorM` 記錄兩點的距離。`warnings` 列出角度超出限制的骨骼、軸與是否截斷

#### Scenario: 以純 FK 姿勢檔重新出圖

- **WHEN** 使用者以同一個模型對 `resolved.json` 重新出圖，這份檔案通過 `validate`，且不含 `extends`、`handPreset`、`ikTargets`
- **THEN** 相機不變，所有關節的世界座標誤差不超過 0.0001 公尺，畫面內的骨架投影偏差不超過 0.1 像素。SVG、手部裁切圖與遮擋判斷都採用同一份關節投影

#### Scenario: 沒有目標

- **WHEN** 姿勢省略 `ikTargets` 或指定空物件
- **THEN** 系統不新增 `ik` 欄位或 `resolved.json`，預覽與正式渲染沿用原有 FK 輸出
