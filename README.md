# anime-pose-reference

anime-pose-reference 是一支在 Linux 無頭環境執行的 CLI，以 JSON 調整 VRM 模型的姿勢，先輸出四視圖供檢查，再以同一部相機輸出繪圖參考圖。程式以 TypeScript、Zod 4、Three.js、@pixiv/three-vrm 與 Playwright Chromium 實作。專案附有可重建的 [Studio 關節人偶](models/README.md)，不需準備其他模型即可離線試姿。

[揮手輸出範例](examples/wave-casual/) · [修姿流程](SKILL.md) · [OpenSpec](openspec/specs/) · [JSON Schema](schemas/pose.v1.schema.json)

| 彩圖 | 深度 | 法線 | 剪影 | 骨架 | 部位 |
| --- | --- | --- | --- | --- | --- |
| ![彩圖](examples/wave-casual/color.png) | ![深度](examples/wave-casual/depth.png) | ![法線](examples/wave-casual/normal.png) | ![剪影](examples/wave-casual/silhouette.png) | ![骨架](examples/wave-casual/openpose.png) | ![部位](examples/wave-casual/part_id.png) |

## 安裝與第一張圖

本專案需要 Node.js 24 以上版本與 npm。在專案根目錄執行以下指令。若 Linux 已安裝系統 Chromium，可略過 `npx playwright install chromium` 這一步。

啟動新瀏覽器時，CLI 依序檢查 Playwright 預設路徑、`/usr/bin/chromium`、`/usr/bin/google-chrome`、`/usr/bin/chromium-browser`，並使用第一個存在的執行檔。若要指定路徑，先停止常駐行程（worker，見下一節），再以環境變數 `ANIME_POSE_CHROMIUM` 指定，例如執行 `ANIME_POSE_CHROMIUM=/usr/bin/chromium-browser node dist/cli.js doctor`，再從輸出的 `executablePath` 確認採用的路徑。指定的路徑若不存在，CLI 會直接報錯，不會改用其他瀏覽器。

```bash
npm ci
npx playwright install chromium
npm run build
node dist/cli.js doctor
node dist/cli.js preview wave-casual
node dist/cli.js render wave-casual
```

`preview` 的預覽輸出到 `out/preview/`，`render` 的正式輸出則寫入 `out/render/`。這兩道指令也可以改用 `npm run pose -- preview wave-casual` 的形式執行。若想直接輸入 `anime-pose` 指令，建置後執行 `npm link`。

首次安裝需要網路。執行時使用的模型必須是可信任的本機二進位 VRM 檔，且所有資源都內嵌在檔案中。瀏覽器透過 Playwright 攔截的虛擬來源讀取本機資料，其他 HTTP 請求一律拒絕。

## 試姿與批次操作

只出一次圖時，直接執行指令即可。若要多輪調整，先在另一個終端機啟動 `node dist/cli.js worker --idle 300`，等它輸出 JSON 後再執行下列指令。在同一個專案目錄、同一個 TMPDIR 下執行的 CLI 會自動透過 Unix socket 連上常駐行程，這個 socket 只有同一位使用者能存取。常駐行程依序處理請求並重用同一個瀏覽器，每次請求都會開啟隔離的頁面重新載入模型。常駐行程預設閒置 180 秒後退出（上例以 `--idle 300` 改為 300 秒），也可以按 Ctrl+C 停止。

```bash
node dist/cli.js list
node dist/cli.js validate seated
node dist/cli.js mirror wave-casual -o out/left.json
node dist/cli.js preview out/left.json --out out/check
node dist/cli.js render out/left.json --style mannequin --out out/left
```

CLI 預設使用內建人偶。私人 VRM 可以放在 Git 忽略的 `characters/` 目錄，也可以留在專案外。程式不會掃描目錄，因此每次都要指定模型路徑。`preview` 和 `render` 以 `--model` 指定路徑，圖庫指令 `npm run gallery` 則以第一個位置參數指定。兩者都優先採用命令列上的模型，未指定時才讀取環境變數 `ANIME_POSE_MODEL`。

```bash
node dist/cli.js preview wave-casual --model characters/avatar.vrm --out out/check
mkdir -p out
npm run gallery -- characters/avatar.vrm out/check-1
ANIME_POSE_MODEL=characters/avatar.vrm npm run gallery -- "" out/check-2
```

圖庫的第二個位置參數是輸出目錄，只在使用自訂模型時生效。這個目錄必須尚不存在，它的上層目錄則必須存在。若執行中途中斷，請另選一個新目錄重試。省略這個參數時，自訂模型的圖庫寫入 `out/model-check/`，內建人偶的圖庫寫入 `previews/`。

寫入預設圖庫目錄與 CLI 輸出目錄時，程式會覆寫同名檔案，其他檔案保持不動。CLI 成功時把結果以 JSON 輸出到 stdout，失敗時把錯誤訊息寫入 stderr，並以非零狀態結束。

## 自訂姿勢

將下例存成專案根目錄的 `draft.json`，再以 `node dist/cli.js validate draft.json` 檢查。專案以同一套 Zod 定義推導 TypeScript 型別，並產生 JSON Schema（Draft 2020-12）。支援 JSON Schema 的編輯器能依 `$schema` 驗證文件結構，繼承鏈與相機位置則由 CLI 另行檢查。

```json
{
  "$schema": "./schemas/pose.v1.schema.json",
  "schemaVersion": "1.0",
  "id": "greeting",
  "extends": "wave-casual",
  "handPreset": { "right": "peace" },
  "bones": { "head": [-4, -5, -8], "rightIndexDistal": [0, 0, 3] },
  "camera": { "resolution": [1024, 1366] }
}
```

- CLI 解析 `extends` 時，先把它當成相對於目前 JSON 檔的路徑尋找檔案，找不到再比對內建姿勢 ID，繼承最多 32 層。合併時依骨骼名稱、左右手與相機欄位逐項覆蓋，向量值則整組取代。明確指定的指骨角度優先於手勢預設 `handPreset`。完整欄位範例見[站姿](poses/standing-neutral.json)。
- `bones` 的角度以 T 姿勢為基準，代表各骨骼局部座標的 XYZ 角度，單位為度，程式內部會轉為四元數。座標軸以 +Y 為上、+Z 為前，角色的左方為 +X。
- `hipsOffset` 以公尺為單位指定全身位移。`grounding` 預設為 `auto`，程式會依變形後的最低頂點讓模型貼齊地面。若要保留垂直位移，請改用 `none`。
- `camera` 以 `position`、`target`、`focalLengthMm` 與 `resolution` 定義。Three.js 依 35 mm 的 `filmGauge` 換算焦距，這 35 mm 對應畫面長邊。`rollDeg` 預設為 0。`resolution` 的寬與高各限 32 至 4096 像素。
- `validate`、`preview`、`render` 都接受 `--limits limits.json` 指定角度限制，例如 `{"leftLowerLeg":{"x":[0,120]}}` 會取代左小腿的預設限制。角度超出限制時預設只發出警告，加上 `--clamp` 才會把角度截斷到範圍內。角度限制屬於啟發式檢查，無法保證手腳確實接觸，也無法避免穿模。
- `mirror` 交換姿勢的左右兩側後輸出。輸出檔已展開繼承鏈，並保留原本的相機設定。

### 指定手腕或腳踝的位置

把以下姿勢存成 `waist.json`。這個例子把左腕目標放在髖部左方 16 公分、上方 6 公分、前方 7 公分處，手肘朝外側偏後方彎曲。

```json
{
  "schemaVersion": "1.0",
  "id": "waist",
  "extends": "standing-neutral",
  "ikTargets": {
    "leftWrist": { "relativeTo": "hips", "offset": [0.16, 0.06, 0.07], "poleDirection": [1, 0, -0.4] }
  }
}
```

`ikTargets` 可以指定 `leftWrist`、`rightWrist`、`leftAnkle`、`rightAnkle`。`offset` 是相對於 `hips` 或 `chest` 的位移，單位為公尺。`poleDirection` 指定手肘或膝蓋的彎曲方向，不能是零向量。這兩個向量都會跟著參照骨旋轉。

省略 `ikTargets` 時，姿勢沿用父姿勢的整組目標。指定 `ikTargets` 時，新的一組目標會整組取代舊目標，寫成 `{}` 即可清空。`mirror` 會交換左右目標，並反轉這兩個向量的 X 分量。

`validate` 不載入模型，所以無法判斷目標是否可達。`preview` 和 `render` 會先套用各骨骼的局部角度，也就是前向運動學（FK），再依模型骨長以反向運動學（IK）求解上臂與前臂、大腿與小腿這兩節肢體，手腕與腳踝的局部旋轉維持不變。目標超出肢體可及範圍時，關節會停在最接近目標的位置，骨段不會被拉長。檢查角度限制前，程式會從代表相同旋轉的角度中選出最符合限制的一組，例如手肘彎曲超過 90 度時不會被誤判超限。加上 `--clamp` 時，求解後的角度同樣受到限制，截斷後程式不會再重新求解。

`report.json` 與 `keypoints.json` 的 `ik` 欄位記錄兩節骨長 `lengthsM` 與幾何可達性 `reachable`。`targetM` 與 `actualM` 是貼地後的世界座標，分別代表原本的目標與實際的關節中心，兩點的距離記為 `errorM`，單位皆為公尺。即使目標可達，角度限制或模型本身的約束仍可能造成誤差。關節中心對準目標也不保證表面接觸，請在四視圖檢查手掌與腰側的間隙。

```sh
node dist/cli.js preview waist.json --out out/waist-check
node dist/cli.js render waist.json --svg-reference --hand-detail --out out/waist
node dist/cli.js validate out/waist/resolved.json
node dist/cli.js render out/waist/resolved.json --svg-reference --out out/replay
```

只有指定了目標的姿勢在執行 `render` 時會另存 `resolved.json`。這份檔案是只含局部角度的純 FK 姿勢，手勢預設已展開為指骨角度，相機、位移與貼地設定則保留原值。重播時請使用同一個模型，且不要再加 `--clamp`。改用其他模型時骨長會不同，請以原本含目標的姿勢重新求解。

## 產物

| 指令 | 檔案 | 用途 |
| --- | --- | --- |
| preview | debug_sheet.png | 主相機視角、正面、角色右側與 45° 俯視四張圖，並以顏色區分左右 |
| preview | report.json | 關節的世界座標、深度區間、邊界、缺少的骨骼、角度警告與裁切狀況。`framing` 記錄投影外框在畫面內的寬、高與面積比例 |
| render | color.png | `--style vrm` 保留模型材質，模型含 MToon 材質時只用一盞強度 π 的方向光，否則以三點打光。`mannequin` 改用灰模，以三點打光 |
| render | silhouette.png | 不透明的純黑背景與純白前景 |
| render | depth.png | 以相機空間的線性距離編碼。變形後最近的頂點為 255，最遠約為 38，背景為 0。最近或最遠的頂點若被遮擋，該值就不會出現在圖上 |
| render | normal.png | 以 RGB 表示視角空間的 XYZ 法線，+Z 朝向相機。預設為 `--normal-x right --normal-y up`，即畫面右方與上方為正。`--normal-x left` 只反轉前景的紅色通道，不會鏡射影像；可搭配 `--normal-y down` 反轉綠色通道 |
| render | openpose.png、keypoints.json | OpenPose BODY_18 身體關節，加上左右手各 21 點。每點記錄 x、y 像素座標與有效旗標。被遮擋的關節仍會保留，缺失的點標為 0。估算的臉部點與指尖列在 `estimated` |
| render | part_id.png | 依最大蒙皮權重劃分部位，每個三角面填上一種固定顏色，色表見 `keypoints.json` 的 `palette` |

彩圖以外的資料通道不做色調映射，也不做抗鋸齒。透明混合材質在資料通道中以 alpha 門檻近似，MToon 外框只出現在保留原材質的彩圖。因此半透明髮絲與輪廓邊緣在資料通道中可能與彩圖略有出入。

`preview` 與 `render` 寫完所有輸出檔後，會在專案的 `out/.studio/runs/` 另存一筆執行紀錄，記下姿勢檔、模型與圖片的對應關係，作為 [Pose Studio 網頁](#在瀏覽器查看姿勢)的資料來源。每筆紀錄是一個目錄，內含 `run.json` 與 `image.png`。`run.json` 記錄時間、姿勢 ID、姿勢檔與模型的絕對路徑、姿勢版本，以及 `--style`、`--clamp`、`--limits` 的設定。`image.png` 與本次的 `debug_sheet.png` 或 `color.png` 完全相同。兩種指令各保留最近 20 筆，較舊的紀錄會自動刪除。從其他工作目錄執行時，紀錄仍寫入專案內的 `out/.studio/`。

若要改用其他位置，將環境變數 `ANIME_POSE_STUDIO_DIR` 設為非空字串，紀錄會寫入該目錄下的 `runs/`。相對路徑以各行程的工作目錄為準，建議使用絕對路徑。測試以此隔離紀錄，避免擠掉使用者的紀錄。紀錄寫入失敗時，指令只在 stderr 顯示「執行紀錄寫入失敗」，結束狀態與 stdout 的 JSON 都不受影響。紀錄目錄僅限本人存取，但內含私人模型的路徑與畫面，請勿提交或分享。

### 在彩圖上編輯骨架

```sh
node dist/cli.js render wave-casual --svg-reference -o out/svg-pose-reference
```

`render` 加上 `--svg-reference` 後，除了原有的六張圖與 `keypoints.json`，還會輸出合成圖 `skeleton-overlay.png` 和透明圖層 `skeleton.svg`。這個選項可以搭配 `--style`、`--normal-x`、`--normal-y` 使用，`preview` 則不接受。

將 SVG 以原尺寸疊在 `color.png` 上，並對齊左上角。兩者的寬高相同，座標以像素為單位，X 向右、Y 向下。骨段在 `edges` 群組中選取（例如 `edge-leftLowerArm-leftHand`），關節則在疊於上層的 `joints` 群組中選取（例如 `joint-leftHand`）。左右以角色本身為準。手臂和手指共用同一個腕點。

估算點帶有 `data-estimated="true"`。缺失、深度無效或超出畫面的點會連同相連的骨段一起略過，程式不會越過該點把前後兩點連起來。落在畫面邊界上的點會保留，超出畫布的筆畫則會被裁切。骨架標示的是關節中心，預設不判斷遮擋（見〈依遮擋狀態描線〉），也不一定貼合衣物輪廓。

重新執行會覆寫同名檔案，這次未選用的選項先前產生的舊檔則會保留。請以成功回應中的 `files` 確認本次產物。若缺少指定的輸出，或 SVG 序列化、解碼、寫檔失敗，指令會以非零狀態結束，輸出目錄中可能留下部分檔案。

### 放大手部並將描線放回原圖

```sh
node dist/cli.js render wave-casual --hand-detail --svg-reference -o out/hand-detail-reference
```

`render --hand-detail` 依角色的左右側輸出 `hand-left.png`、`hand-left.svg` 和 `hand-right.png`、`hand-right.svg`。若不需要全圖骨架，省略 `--svg-reference` 即可，手部的 PNG 與 SVG 照常輸出。原有的六張圖與 `keypoints.json` 保持不變。`preview` 不接受 `--hand-detail`。

將同側的透明 SVG 對齊手部 PNG 的左上角，兩者都維持原尺寸。程式先從 `color.png` 裁出不含骨架的手部彩圖，再以最近鄰插值放大四倍。SVG 只畫該側的手腕和手指，並沿用全圖的關節名稱、骨段名稱與估算標記。放大只會複製像素，不會增加細節。裁切範圍可能包含其他肢體，骨架也可能標出被遮擋的手指。

SVG 根節點的 `data-x`、`data-y` 是原圖裁切起點 `(x0, y0)`，`data-width`、`data-height` 是原圖裁切寬高，單位均為像素。`data-scale` 為 `4`。程式在每一軸上取手腕與該側全部有效的手指關節（含估算指尖）的最小值與最大值，裁切範圍為 `[floor(min) - 8, floor(max) + 9)`，包含起點、不含終點，超出原圖的部分會被裁掉。這段邊距從關節中心起算。原圖解析度較高時，腕點半徑可能超過 8 像素，圓點邊緣會有一部分落在裁切範圍外。

在手部圖層描線後，將圖層縮至 25%，再把左上角放到原圖的 `(x0, y0)`。若要逐點換算，以左上角為原點，X 向右、Y 向下，局部座標 `(u, v)` 在原圖的位置為 `(x0 + u / 4, y0 + v / 4)`。例如裁切起點為 `(105, 171)` 時，局部的 `(180, 320)` 對應原圖的 `(150, 251)`。

使用 `--hand-detail` 時，成功回應的 `skippedHands` 會列出略過的 `left` 或 `right` 及其原因。雙手都有輸出時，這個欄位為 `{}`。程式對每一側依序檢查下列條件：

- `missing-wrist` 表示手腕缺失、深度無效或位於畫面外。
- `insufficient-fingers` 表示該側沒有任何有效的實測指根，或所有實測指根的投影位置都與手腕重疊。拇指的指根取 `Metacarpal`，其餘四指取 `Proximal`。
- `too-large` 表示原圖裁切範圍的寬或高超過 1024 像素。

略過某一側時，指令仍會輸出其他可用的圖檔，該側的舊檔保持不動。請依 `files` 取用本次產物。若缺少應輸出的配對檔案，或編碼、寫檔失敗，指令會以非零狀態結束。

### 依遮擋狀態描線

```sh
node dist/cli.js render wave-casual --svg-reference --hand-detail --skeleton-occlusion -o out/skeleton-occlusion
```

`render --skeleton-occlusion` 必須搭配 `--svg-reference`、`--hand-detail` 其中之一或兩者。若未指定任何參考圖，或在 `preview` 使用這個選項，指令會以非零狀態結束，不寫入任何檔案。啟用後只會改變所選 SVG 的筆畫及對應的 `skeleton-overlay.png`，不會增加檔案。六張原圖、`keypoints.json` 與手部彩圖都保持不變。手部圖仍依前述條件逐側略過，請以 `skippedHands` 和 `files` 核對結果。

程式以同一部相機輸出的 `depth` 與 `part_id`，判讀每條骨段中心線上的前後關係，把骨段切成多個分段並在每段標上 `data-visibility`，最後才畫上關節。描線時可以先畫實線，再回頭核對半透明的分段。

| 狀態 | 筆畫 | 判讀方式 |
| --- | --- | --- |
| `visible` | 實線 | 取樣點及其上下左右四點都屬於骨段自身的部位，表面深度也符合骨段位置。皮膚表面比骨骼中心更靠近相機，這種情況仍屬此類。 |
| `occluded` | 虛線 | 五個取樣點都屬於同一個其他部位，且該表面明顯比骨段靠近相機。在交叉處，可見的線會蓋住虛線。 |
| `unknown` | 半透明實線 | 程式無法判定前後，例如端點為估算點、取樣落在接縫或背景上、深度資訊不足，或同一隻手的指骨互相重疊。 |

在 `edges` 群組中以 `[data-edge="edge-leftLowerArm-leftHand"]` 選取左前臂的所有分段，即可一次隱藏或改色。每個 `<use>` 元素都參照同一檔案 `<defs>` 中的線段。手部 SVG 沿用全圖的分段，分段端點同樣以 `(x0 + u / 4, y0 + v / 4)` 換算回原圖。全圖的虛線為 4 像素實線接 2 像素空白，手部圖的虛線按比例放大四倍。

`visible` 只代表取樣結果支持可見的判讀。部位分區無法分辨同一部位內的前後關係，衣物的蒙皮權重與深度量化也可能造成誤判。靠近關節時取樣到其他部位，或遮擋連續不到三格，都會標為 `unknown`。

使用 `--style vrm` 時，透明或特殊材質可能讓整片網格的投影範圍無法判讀。若網格跨過相機的近裁切面，或程式無法界定外框的擴張範圍，整張圖的骨段都可能標為 `unknown`。這時可改用 `--style mannequin`，讓彩圖與資料通道採用相同的遮罩規則。上述情況只會讓骨段標為 `unknown`，WebGL 渲染失敗時指令仍會報錯。

## 在瀏覽器查看姿勢

`studio` 指令會啟動一個網頁，自動顯示 AI 最近一次出圖的姿勢、可旋轉視角的 3D 角色、四視圖與歷次紀錄，不必自己開啟輸出檔。在另一個終端機執行：

```bash
node dist/cli.js studio
```

就緒後，stdout 會輸出一筆 JSON，`urls` 列出含存取權杖的網址，例如 `http://127.0.0.1:4178/?token=…`。用瀏覽器開啟其中一個網址即可，按 Ctrl+C 停止伺服器。網頁的資料來自[執行紀錄](#產物)。若 CLI 以 `ANIME_POSE_STUDIO_DIR` 改用其他紀錄目錄，啟動 `studio` 時也要設定相同的值。

- 網頁跟隨最新一筆執行紀錄。姿勢檔或它繼承的檔案改變後，兩秒內就會更新，不需重新整理。
- 左側的 3D 畫面載入最近一次出圖使用的模型，依姿勢檔、手勢預設、角度限制與 `--clamp` 設定擺出目前姿勢。各關節的位置與同一份姿勢 `preview` 輸出的 `report.json` 相同。姿勢檔改變時角色跟著更新，視角維持不變。AI 改用其他模型出圖時，網頁會載入新模型並重新對準角色。
- 在 3D 畫面的空白處拖曳可旋轉視角，按住右鍵或以雙指拖曳可平移，捲動滾輪或以雙指捏合可縮放。圓點標示模型具有的身體關節，青色代表角色左側，橘色代表角色右側，深色代表身體中線，右側的關節選單、調整清單與警告也以同色圓點標示。按「顯示手指」可切換手指關節的圓點。
- 模型檔已移除，或瀏覽器無法建立 WebGL2 時，3D 畫面只顯示原因，姿勢資訊、四視圖與歷次紀錄照常運作。網頁只能以紀錄 ID 向伺服器取得模型檔，不會得知模型的本機路徑。
- 右側的目前圖片區顯示同一份姿勢與模型最近一次的四視圖。姿勢內容在拍攝後又有改變時，網頁會標示「姿勢已更新，但四視圖尚未重拍」，重新執行 `preview` 後標示消失。`render` 只存彩圖，不會取代四視圖，彩圖列在歷次紀錄中。
- 點選歷次紀錄可查看當時的圖片，按「返回最新」恢復跟隨。以滑鼠點選目前圖片，或在它取得焦點時按 Enter，會開啟放大的圖片，按 Esc 關閉。
- 姿勢檔暫時無法解析，或 `--limits` 指定的限制檔無法讀取時，網頁保留上一個有效姿勢並顯示錯誤，檔案恢復有效後錯誤隨即消失。伺服器啟動時若尚無有效姿勢，姿勢資訊與 3D 畫面會等到檔案恢復才顯示。

### 調整關節

在 3D 畫面直接旋轉關節或拖曳手腕與腳踝，就能立即看到調整後的姿勢。調整先保留在網頁中，按「儲存」才會寫入姿勢檔，見[儲存與重拍](#儲存與重拍)。關閉或重新整理網頁會遺失未儲存的調整。

- 點選圓點即可選取關節，也可以從右側「調整關節」的清單選取。兩個圓點幾乎重疊時，若已選取其中一個就維持選取，否則選取較靠近相機的關節。點選沒有圓點的位置會取消選取。
- 選取後，關節周圍會出現紅、綠、藍三個圓環與一圈淡黃色的外環。使用移動工具時，手腕與腳踝改為顯示箭頭，見[視角與移動工具](#視角與移動工具)。拖曳紅、綠、藍圓環分別繞關節自身的 X、Y、Z 軸旋轉，拖曳外環則繞視線方向旋轉。拖曳圓環時視角不會轉動。只按下圓環而沒有拖曳，不會產生調整。
- 右側顯示所選關節目前的 X、Y、Z 角度。角度採用姿勢檔的局部 XYZ 尤拉角，單位為度，四捨五入到小數點後三位。同一個旋轉有兩組等價角度時，網頁選用最接近調整前的那組，例如前臂原本的 Y 為 −120 度，小幅旋轉後仍維持在 −120 度附近。
- 所選關節的角度超出限制時，右側列出骨骼、軸與允許範圍。最近一次出圖使用 `--clamp` 時，畫面與調整清單都採用截斷後的角度。
- 旋轉受 `ikTargets` 控制的上臂、前臂、大腿或小腿時，肢體從目前的外觀開始旋轉，上下兩節都會列入調整，清單也會標示將解除的 IK 目標。旋轉手掌或腳掌不會解除目標。
- 拖曳期間全身高度維持不變，放開後才依 `grounding` 重新貼地，結果與 CLI 相同。
- 「未儲存的調整」列出每個調整過的骨骼與角度。每次拖曳算一個步驟。按「復原」或 Ctrl+Z 退回上一步，按「重做」或 Ctrl+Shift+Z 恢復。按「放棄調整」會清空所有調整，角色回到姿勢檔目前的內容。有未儲存的調整時，關閉或重新整理網頁前，瀏覽器會要求確認。
- 有未儲存的調整或正在拖曳時，即使 AI 改寫姿勢檔，或改用其他姿勢或模型出圖，3D 畫面仍保留調整中的姿勢。有未儲存的調整時，右側會顯示衝突或切換提示，處理方式見[儲存與重拍](#儲存與重拍)。拖曳中收到的更新等放開後才處理，若這次拖曳沒有產生調整，放開後隨即套用。復原全部調整或放棄調整後，提示隨即消失，畫面立即改為最新內容，原本的重做步驟也會清除。AI 對內容未變的姿勢重新出圖時，調整與重做步驟都會保留。視窗夠大時，3D 畫面填滿視窗，右側面板獨立捲動，出現衝突或切換提示時會捲回頂端。歷次紀錄與四視圖隨時更新，3D 畫面上方的姿勢資訊與提示在拖曳中暫不變動，以免畫面位移。

### 視角與移動工具

3D 畫面上方可切換視角與工具，畫面下方的說明會隨之更新。切換時姿勢與未儲存的調整都不變。

- 「3D」採用透視投影，可自由旋轉視角。「正面 XY」從角色前方（+Z）看，「側面 YZ」從角色右側（−X）看，與四視圖的側面相同，「俯視 XZ」從上方看，畫面上方是角色背後（−Z）。這三種正交視角不能旋轉，在空白處拖曳、按住右鍵或以單指拖曳可平移，捲動滾輪或以雙指捏合可縮放。第一次切換到某個正交視角時，畫面依角色大小調整，之後保留平移與縮放，回到 3D 時恢復原本的視角。
- 預設使用「移動」工具，快速鍵為 G。直接拖曳手腕或腳踝的圓點，網頁以與 CLI 相同的兩節 IK 求解上臂與前臂或大腿與小腿，手肘與膝蓋隨之彎曲。骨段不會被拉長，手掌與腳掌的局部旋轉也不變，調整清單只新增同側的上下兩節。
- 在正交視角拖曳時，只有該平面的兩個世界座標會改變，例如正面視角不改變 Z。拖到肢體搆不到的位置時，末端停在同一平面內最接近的位置，指標移回後繼續跟隨。在 3D 視角拖曳時，末端沿著通過它且面向鏡頭的平面移動。
- 以移動工具選取手腕或腳踝時，會出現紅、綠、藍箭頭，在可達範圍內，拖曳箭頭只會沿世界座標的 X、Y 或 Z 軸移動，超出範圍時末端停在最接近的可達位置。正交視角只顯示該平面的兩個軸。按在圓點上視為直接拖曳，要使用箭頭時請按住離圓點較遠的部分。若選取的是其他關節，按在它的旋轉圓環上仍會旋轉該關節，即使圓環蓋住手腕或腳踝的圓點。
- 已彎曲的肢體維持原本的彎曲方向。打直的手臂從手肘朝身體後方彎曲，打直的腿從膝蓋朝身體前方彎曲。手臂朝前伸直時手肘改朝下，腿朝前伸直時膝蓋改朝上。
- 選取其他關節，或改用「旋轉」工具（快速鍵 R）時，顯示旋轉圓環。焦點在關節清單等輸入元件上時，G 與 R 不會切換工具。
- 拖曳受 `ikTargets` 控制的手腕或腳踝時，肢體從目前的外觀開始移動，清單會標示將解除的目標，其他目標不變。
- 拖曳期間全身高度維持不變，放開後才依 `grounding` 重新貼地。貼地只讓全身沿 Y 軸平移，結果與 CLI 相同，例如在正面視角把最低的腳踝往下拖，放開後全身會上移，讓腳回到地面。
- 最近一次出圖使用 `--clamp` 時，超出限制的角度會被截斷，末端可能偏離指標與鎖定的平面，右側列出警告。選取手腕或腳踝時，警告也包含同側上下兩節。儲存後重新出圖的姿勢與畫面一致。

### 儲存與重拍

右側「儲存到」顯示調整要寫入的姿勢檔。

- 按「儲存」會把未儲存的調整寫入這份檔案，伺服器隨即重拍四視圖並新增一筆紀錄，調整清單清空。AI 重新讀檔後即可接續修改。
- 按「重拍」會以目前的調整產生四視圖，顯示在右側並標示「手動重拍，尚未儲存」，姿勢檔與執行紀錄都不變。之後再調整時改標示「手動重拍，已過期」，復原到重拍時的調整則恢復原標示。復原全部調整後改回顯示最新的四視圖，重做即可再看到重拍圖片。儲存、再次重拍或套用 AI 的版本後，舊的重拍圖片隨即移除。
- 儲存或重拍進行中，按鈕顯示「儲存中…」或「重拍中…」，這段期間無法調整關節、復原或回應提示，AI 的更新等收到回應後才處理。
- 訊息會區分三種失敗。「儲存失敗」表示檔案沒有寫入，「已儲存，但重拍失敗」表示檔案已寫入但四視圖沒有更新，「重拍失敗」則只影響重拍。檔案已寫入但執行紀錄寫入失敗時，顯示「已儲存，但執行紀錄寫入失敗」。任何失敗都會保留畫面上的調整。
- 調整內建姿勢後儲存，訊息會顯示新檔的絕對路徑與「複製路徑」按鈕，之後的儲存都寫入這份新檔。瀏覽器不允許使用剪貼簿時（例如從其他電腦以 HTTP 開啟），按鈕會改為選取路徑，再按 Ctrl+C 複製。

在調整期間，若 AI 改寫同一份姿勢檔，右側會出現衝突提示：

- 按「載入 AI 版本」會放棄目前的調整，改為顯示檔案目前的內容。
- 按「保留我的調整」則以手動調整過的骨骼為準，其餘骨骼採用 AI 的版本，並列出雙方都改過的骨骼，儲存前請確認這些骨骼。AI 改用不同的角度限制或 `--clamp` 設定出圖時也會出現這個提示，選擇保留後，所有調整步驟都依新設定重新檢查，被截斷的角度會逐一列出。
- 網頁還沒收到更新就按下「儲存」時，伺服器會拒絕寫入，網頁顯示相同的提示。出現衝突提示時，仍可繼續調整，但須先選擇才能儲存或重拍。

AI 改用另一份姿勢出圖時，右側會出現切換提示。3D 畫面仍顯示調整中的姿勢，按「儲存」會寫入原本的姿勢檔，另一份檔案不變。儲存後網頁跟隨剛儲存的姿勢，直到 AI 再次出圖。按「放棄調整並切換」會清空調整並改為顯示 AI 目前的姿勢。若衝突提示出現後 AI 又改用另一份姿勢，網頁會先保留衝突提示，等待使用者選擇後才顯示切換提示。

連線出問題時，調整都會保留：

- 伺服器停止或沒有回應時，網頁顯示「儲存結果不明」，因為檔案可能已經寫入。恢復連線後再按「儲存」即可；若檔案其實已寫入，網頁會改以衝突提示讓使用者選擇，選取「保留我的調整」後再儲存。若內建姿勢已另存新檔，網頁會改以切換提示列出這份新檔，這時請選取「放棄調整並切換」改看新檔；若再按「儲存」，會另外建立一份新檔。
- 伺服器重新啟動後，儲存會提示需要重新授權。在同一個瀏覽器的新分頁開啟終端機顯示的新網址，再回到原分頁按「儲存」。
- 伺服器重新啟動且原本的執行紀錄已被自動清理時，網頁會提示找不到紀錄。請讓 AI 對原姿勢檔重新執行 `preview`，網頁收到新紀錄後即可儲存。

### 寫回手動調整

伺服器另提供儲存與重拍介面，讓網頁把手動調整的骨骼角度寫回 AI 使用的同一份姿勢檔，AI 重新讀檔後即可接著修改。

- 儲存只取代送出的骨骼，每個骨骼都以完整的三軸角度取代原值。其他欄位的值與順序、`extends` 繼承關係與 `handPreset` 都保持不變。調整手勢預設中的一節手指時，只有該指骨寫入 `bones`。檔案改以兩格縮排輸出，數字陣列收在同一行。
- 寫入前先驗證調整後的姿勢，再經由同目錄的暫存檔一次取代原檔，並沿用原檔權限。姿勢檔若是符號連結，會寫入連結指向的檔案，連結本身保留。
- 網頁送出調整時會附上所依據的姿勢版本。若 AI 在這段期間改寫了姿勢檔或它繼承的檔案，伺服器拒絕儲存，回傳 409 與目前的姿勢內容，檔案保留 AI 的版本。兩個分頁以同一版本先後儲存一般姿勢檔時，只有先處理的一次成功。內建姿勢則兩次都會成功，各自建立一份新檔。
- 內建姿勢庫 `poses/` 不會被覆寫。調整內建姿勢時，改在紀錄目錄下的 `poses/`（預設為 `out/.studio/poses/`）建立以 `extends` 繼承原姿勢的新檔，例如 `wave-casual-edit.json`。檔名已存在時依序改用 `-edit-2`、`-edit-3`，不會覆寫先前的檔案。儲存後網頁改為跟隨新檔，再次儲存會直接寫入這份新檔。
- 調整的骨骼屬於 `ikTargets` 某個目標控制的上下兩節（例如左上臂或左前臂之於 `leftWrist`）時，儲存會移除該目標，手動角度才會生效，其他目標保留。目標原本繼承自父姿勢時，新檔的 `ikTargets` 會寫入剩下的目標，全部解除時寫入 `{}`。只調整手掌或腳掌不會解除目標。只送出上下兩節中的一節時，另一節會改用姿勢檔中的角度（未指定時為零），不再採用 IK 求解的結果，因此兩節最好一起送出。
- 儲存成功後，伺服器以紀錄中的模型、`--style`、角度限制與 `--clamp` 設定自動重拍四視圖，新增一筆來源為 `studio` 的執行紀錄。重拍或寫入紀錄失敗時，回應仍表示已儲存並附上錯誤原因，重拍失敗時新增的紀錄沒有圖片。
- 重拍介面以目前姿勢加上尚未儲存的調整產生四視圖，所用姿勢與儲存後相同，包含解除受影響的 IK 目標，但不改動姿勢檔，也不新增執行紀錄。
- 這兩個介面只接受同一網頁發出、`Origin` 相符、內容類型為 JSON 且不超過 64 KiB 的請求，所有寫入依序處理。伺服器記得啟動後看過的執行紀錄，即使紀錄已被自動清理，網頁仍可儲存。

權杖每次啟動都會更換，沒有權杖的請求一律回傳 401。開啟網址時，伺服器將權杖換成僅限 HTTP 且 `SameSite=Strict` 的 cookie，網頁隨即從網址列移除權杖，之後重新整理也不需要權杖。伺服器以相同連接埠重新啟動後，原分頁會提示需要新網址。在同一個瀏覽器的新分頁，以原分頁使用的主機位址開啟終端機顯示的新網址，原分頁就會自動恢復。改用其他連接埠或主機位址時，請直接在新分頁使用新網址。瀏覽器不以連接埠區分 cookie，同一主機其他連接埠的網頁服務也會收到這個 cookie，持有它就能改寫姿勢檔，請勿在同一個瀏覽器開啟不信任的本機服務。

預設只監聽本機的 `127.0.0.1:4178`。`--port` 可指定 0 到 65535 的連接埠，0 表示由系統挑選。`--host` 可變更監聽位址，例如 `--host 0.0.0.0` 讓同網段的其他電腦連線，這時 `urls` 會列出本機與各個外部 IPv4 位址。連線沒有加密，同網段的人可能竊聽權杖，進而看到姿勢檔路徑與圖片、下載模型檔，甚至改寫姿勢檔，因此 stderr 會顯示警告，請只在可信任的網路這樣做。要從其他電腦查看時，建議保留預設的本機位址，改走 SSH 通道：

```bash
ssh -L 4178:127.0.0.1:4178 主機
```

接著在自己的電腦開啟 `urls` 中的網址。

## 姿勢庫

| 站姿 | 坐姿 | 回頭 | 揮手 | 叉腰 |
| --- | --- | --- | --- | --- |
| [![站姿](previews/standing-neutral.png)](poses/standing-neutral.json) | [![坐姿](previews/seated.png)](poses/seated.json) | [![回頭](previews/look-back.png)](poses/look-back.json) | [![揮手](previews/wave-casual.png)](poses/wave-casual.json) | [![叉腰](previews/hands-on-hips.png)](poses/hands-on-hips.json) |

## 開發與規格

```bash
npm test
npm run gallery
npm run spec
npx openspec list --specs
```

`npm test` 會重新建置程式、Schema 和測試人偶，執行單元測試與無頭整合測試，最後以嚴格模式檢查 OpenSpec。若只想測試姿勢輸入，可在建置後執行 `node --test test/pose.test.mjs`。未指定自訂模型時，`npm run gallery` 會重建上方姿勢庫表格中的預覽圖。

目前的行為規格記錄在 [pose-contract](openspec/specs/pose-contract/spec.md)、[headless-runtime](openspec/specs/headless-runtime/spec.md)、[reference-output](openspec/specs/reference-output/spec.md)。新增功能時執行 `npx openspec new change <name>`，再依照 `npx openspec status --change <name>` 的指示建立提案、設計、差異規格及工作清單。完成後執行 `npm test` 與 `npx openspec archive <name>`，再跑一次 `npm run spec`。

## 授權

[GNU AFFERO GENERAL PUBLIC LICENSE Version 3](LICENSE)

Copyright (C) 2026 Jim Chen

本程式為自由軟體，可依據自由軟體基金會發布的 GNU Affero 通用公共授權條款（第 3 版或任何後續版本）重新散布或修改。

本程式以期望其有用而散布，但不提供任何保證，也不包含對適銷性或特定用途適用性的默示保證。詳情請參閱 GNU Affero 通用公共授權條款。

內建人偶 `models/studio.vrm` 另依檔案內的 VRM 授權資訊散布，詳見[人偶說明](models/README.md#授權)。以 `--model` 載入的其他模型適用各自的授權。

`studio` 網頁的頁尾連到授權條款，右上角的 GitHub 角標連到原始碼。若修改程式後提供他人透過網路使用，請在 `src/studio/index.html` 將這兩個連結改為修改版的位置，讓使用者能取得對應的原始碼。角標圖樣來自 [GitHub Corners](https://github.com/tholman/github-corners)，採用 MIT 授權，授權全文保留在同一個檔案的註解中。
