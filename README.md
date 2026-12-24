# anime-pose-reference

以 JSON 調整 VRM 姿勢，先看四視圖，再輸出同一相機的繪圖參考圖。Linux 無頭 CLI，採用方案 A，透過 TypeScript、Zod 4、Three.js、@pixiv/three-vrm 與 Playwright Chromium 實作。附可重建的 [Studio 關節人偶](models/README.md)，可直接離線試姿。

[揮手輸出範例](examples/wave-casual/) · [修姿流程](.agents/skills/anime-pose-reference/SKILL.md) · [OpenSpec](openspec/specs/) · [JSON Schema](schemas/pose.v1.schema.json)

| 彩圖 | 深度 | 法線 | 剪影 | 骨架 | 部位 |
| --- | --- | --- | --- | --- | --- |
| ![彩圖](examples/wave-casual/color.png) | ![深度](examples/wave-casual/depth.png) | ![法線](examples/wave-casual/normal.png) | ![剪影](examples/wave-casual/silhouette.png) | ![骨架](examples/wave-casual/openpose.png) | ![部位](examples/wave-casual/part_id.png) |

## 安裝與第一張圖

使用 Node.js 24 以上與 npm。在專案根目錄執行以下命令。Linux 已安裝系統 Chromium 時，可略過瀏覽器下載。

啟動新瀏覽器時，CLI 依序檢查 Playwright 預設路徑、`/usr/bin/chromium`、`/usr/bin/google-chrome`、`/usr/bin/chromium-browser`，使用第一個存在的執行檔。若要指定路徑，先停止常駐行程，再執行 `ANIME_POSE_CHROMIUM=/usr/bin/chromium-browser node dist/cli.js doctor`，查看 `executablePath`。指定的路徑若不存在，CLI 會報錯，不會改用其他瀏覽器。

```bash
npm ci
npx playwright install chromium
npm run build
node dist/cli.js doctor
node dist/cli.js preview wave-casual
node dist/cli.js render wave-casual
```

預覽在 `out/preview/`，正式輸出在 `out/render/`。也可以用 `npm run pose -- preview wave-casual`。若想使用 `anime-pose` 指令，建置後執行 `npm link`。首次安裝需要網路，執行時模型須為可信、內嵌資源的本機二進位 VRM。瀏覽器使用 Playwright 攔截的虛擬來源讀取本機資料，拒絕其他 HTTP 請求。

## 試姿與批次操作

一次出圖可直接執行指令。多輪調整時，先在另一個終端啟動 `node dist/cli.js worker --idle 300`，看到 JSON 後再執行下列命令。相同專案與 TMPDIR 下的 CLI 自動透過僅供該使用者存取的 Unix socket 連線。worker 逐件處理請求，重用瀏覽器，每次都以隔離頁面重載模型。預設閒置 180 秒退出，Ctrl+C 可停止。

```bash
node dist/cli.js list
node dist/cli.js validate seated
node dist/cli.js mirror wave-casual -o out/left.json
node dist/cli.js preview out/left.json --out out/check
node dist/cli.js render out/left.json --style mannequin --out out/left
```

預設使用內建人偶。私人 VRM 可放在 Git 忽略的 `characters/`，也可留在專案外。程式不會掃描目錄。`preview` 和 `render` 用 `--model` 指定路徑，圖庫則用第一個位置參數。兩者都優先採用命令列指定的模型，未指定時才讀取 `ANIME_POSE_MODEL`。

```bash
node dist/cli.js preview wave-casual --model characters/avatar.vrm --out out/check
mkdir -p out
npm run gallery -- characters/avatar.vrm out/check-1
ANIME_POSE_MODEL=characters/avatar.vrm npm run gallery -- "" out/check-2
```

圖庫的第二個位置參數只適用於自訂模型，須指定尚不存在的新目錄，且上層目錄必須存在。若執行中斷，請另選新目錄重試。省略此參數時，自訂模型寫入 `out/model-check/`，內建人偶寫入 `previews/`。預設圖庫與 CLI 的輸出會取代同名檔案，保留其他檔案。CLI 回傳 JSON，失敗時寫入 stderr 並傳回非零狀態。

## 自訂姿勢

將下例存成根目錄的 `draft.json`，以 `node dist/cli.js validate draft.json` 檢查。以同一套 Zod 定義推導 TypeScript 型別並生成 Draft 2020-12。編輯器可驗證文件結構，繼承鏈和相機位置由 CLI 另行檢查。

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

- `extends` 優先解析相對於當前 JSON 的檔案，再找內建 ID。最多 32 層。按骨名、手側和相機欄位合併，向量整組取代。明確的指骨角度優先於手勢。完整範例見 [站姿](poses/standing-neutral.json)。
- 姿勢採 T 姿勢局部 XYZ 角度，內部轉四元數。+Y 向上，+Z 向前，角色左方為 +X。hipsOffset 以公尺指定全身位移。grounding 預設 auto，依變形後的最低頂點貼地。若需保留垂直位移，使用 none。
- 相機以 position、target、focalLengthMm 和 resolution 定義。Three.js 使用 35 mm filmGauge，長邊為 35 mm。rollDeg 預設為零。寬高各限 32 至 4096 px。
- validate、preview、render 支援 `--limits limits.json` 和 `--clamp`。例如 `{"leftLowerLeg":{"x":[0,120]}}` 取代該骨的限制。預設只警告。限制是角度啟發式檢查，無法保證手腳接觸或避免穿模。mirror 匯出展開繼承的姿勢，保留原相機。

### 指定手腕或腳踝的位置

把以下姿勢存成 `waist.json`。左腕目標在髖部左方 16 公分、上方 6 公分、前方 7 公分，手肘朝外後方彎曲。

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

`ikTargets` 可指定 `leftWrist`、`rightWrist`、`leftAnkle`、`rightAnkle`。`offset` 是相對於 `hips` 或 `chest` 的位移（公尺），`poleDirection` 是手肘或膝蓋的彎曲方向，不能是零向量。兩者都隨參照骨旋轉。省略 `ikTargets` 會繼承整組目標，指定時整組取代，`{}` 可清空。`mirror` 會交換左右並反轉兩個向量的 X 分量。

`validate` 不載入模型，無法判斷目標是否可達。`preview` 和 `render` 先套用局部角度（FK），再依模型骨長求解兩節肢體（IK），保留手腳末端的局部旋轉。目標超出範圍時，關節會盡量靠近目標，不拉長骨段。`--clamp` 也會限制求解後的角度，截斷後不再求解。

在 `report.json` 或 `keypoints.json` 的 `ik` 查看兩節骨長 `lengthsM` 和幾何可達性 `reachable`。貼地後的世界座標 `targetM` 和 `actualM` 分別代表原目標和實際關節中心，兩者距離為 `errorM`（公尺）。即使可達，角度限制或模型約束仍可能造成誤差。請用四視圖確認手掌與腰側的間隙，關節對準不保證表面接觸。

```sh
node dist/cli.js preview waist.json --out out/waist-check
node dist/cli.js render waist.json --svg-reference --hand-detail --out out/waist
node dist/cli.js validate out/waist/resolved.json
node dist/cli.js render out/waist/resolved.json --svg-reference --out out/replay
```

只有指定目標的正式渲染會另存 `resolved.json`。這份純 FK 姿勢已展開手勢並保留相機、位移與貼地設定。重播時使用相同模型，不再加 `--clamp`。換模型時請用原本的目標重新求解。

## 產物

| 指令 | 檔案 | 用途 |
| --- | --- | --- |
| preview | debug_sheet.png | 主視、正面、角色右側、45° 俯視與左右辨色 |
| preview | report.json | 世界關節座標、深度區間、邊界、缺骨、角度警告與裁切。framing 為投影外框在畫面內的寬、高和面積比例 |
| render | color.png | 三點打光，vrm 保留材質，mannequin 為灰模 |
| render | silhouette.png | 不透明純黑背景與純白前景 |
| render | depth.png | 相機空間線性距離，變形頂點最近 255、最遠約 38、背景 0。被遮擋的極值可能不出現在成圖 |
| render | normal.png | 視角 XYZ 對應 RGB，+Z 朝向相機。預設 `--normal-x right --normal-y up`（畫面右方、上方為正）。`--normal-x left` 只反轉前景紅色通道，不鏡射影像；可搭配 `--normal-y down` 反轉綠色通道。 |
| render | openpose.png、keypoints.json | OpenPose BODY_18 與左右手各 21 點。每點為 x、y 像素與有效旗標。遮擋不移除關節，缺失點標 0。估計的臉部點和指尖列於 estimated |
| render | part_id.png | 依最大蒙皮權重分區，每個三角面採固定色，色表見 keypoints.json 的 palette |

資料通道不做色調映射或抗鋸齒。透明混合材質以 alpha 門檻近似，MToon 外框只保留在原材質彩圖。半透明髮絲和輪廓邊緣可能與彩圖略有差異。

### 在彩圖上編輯骨架

```sh
node dist/cli.js render wave-casual --svg-reference -o out/svg-pose-reference
```

`render` 加上 `--svg-reference` 後，除了原有六張圖與 `keypoints.json`，還會輸出合成圖 `skeleton-overlay.png` 和透明圖層 `skeleton.svg`。可搭配 `--style`、`--normal-x`、`--normal-y` 使用。`preview` 不接受這個選項。

將 SVG 以原尺寸疊在 `color.png` 上，對齊左上角。兩者的寬高相同，座標以像素為單位，X 向右、Y 向下。在 `edges` 群組選取骨段（例如 `edge-leftLowerArm-leftHand`），或在上方的 `joints` 群組選取關節（例如 `joint-leftHand`）。左右以角色為準，手臂和手指共用同一個腕點。

估算點帶有 `data-estimated="true"`。缺失、深度無效或超出畫面的點與相連骨段會略過，不跨點補線。邊界上的點會保留，超出畫布的筆畫則會裁切。骨架標示關節中心，預設不判斷遮擋，也不一定貼合衣物輪廓。

重跑會覆寫同名檔案，保留這次未選用的舊檔。請以成功回應的 `files` 確認本次產物。若缺少指定結果，或 SVG 序列化、解碼、寫檔失敗，指令會以非零狀態結束，可能留下部分檔案。

### 放大手部並將描線放回原圖

```sh
node dist/cli.js render wave-casual --hand-detail --svg-reference -o out/hand-detail-reference
```

`render --hand-detail` 依角色左右側輸出 `hand-left.png`、`hand-left.svg` 和 `hand-right.png`、`hand-right.svg`。若只需要手部特寫，省略 `--svg-reference` 即可。原有六張圖與 `keypoints.json` 保持不變。`preview` 不接受 `--hand-detail`。

將同側的透明 SVG 對齊手部 PNG 的左上角，維持兩者原尺寸。程式先從 `color.png` 裁出不含骨架的手部彩圖，再以最近鄰放大四倍。SVG 只畫該側手腕和手指，沿用全圖的關節名稱、骨段名稱與估算標記。放大不會增加細節。裁切範圍可能包含其他肢體，骨架也可能標出遭遮擋的手指。

SVG 根節點的 `data-x`、`data-y` 是原圖裁切起點 `(x0, y0)`，`data-width`、`data-height` 是原圖裁切寬高，單位均為像素。`data-scale` 為 `4`。每一軸以手腕和該側各個有效手指關節（含估算指尖）求出最小值與最大值。裁切範圍為 `[floor(min) - 8, floor(max) + 9)`，包含起點、不含終點，超出原圖的部分會裁掉。邊距從關節中心起算。原圖解析度較高時，腕點半徑可能超過 8 像素，圓點邊緣會有一部分落在裁切範圍外。

在手部圖層描線後，將圖層縮至 25%，再把左上角放到原圖的 `(x0, y0)`。若逐點換算，以左上角為原點，X 向右、Y 向下，局部座標 `(u, v)` 在原圖的位置為 `(x0 + u / 4, y0 + v / 4)`。例如起點為 `(105, 171)` 時，局部的 `(180, 320)` 對應原圖的 `(150, 251)`。

使用 `--hand-detail` 時，成功回應的 `skippedHands` 會列出略過的 `left` 或 `right` 及原因。雙手皆輸出時，此欄位為 `{}`。每側依序檢查下列條件：

- `missing-wrist`：手腕缺失、深度無效或在畫面外。
- `insufficient-fingers`：缺少有效且投影位置與手腕不同的實測指根。拇指取 `Metacarpal`，其餘四指取 `Proximal`。
- `too-large`：裁切後的原圖寬或高超過 1024 像素。

略過某側時，指令仍會輸出其他可用圖檔，保留該側舊檔。請依 `files` 取用本次產物。若缺少應輸出的配對檔案，或編碼、寫檔失敗，指令會以非零狀態結束。

### 依遮擋狀態描線

```sh
node dist/cli.js render wave-casual --svg-reference --hand-detail --skeleton-occlusion -o out/skeleton-occlusion
```

`render --skeleton-occlusion` 須搭配 `--svg-reference`、`--hand-detail` 或兩者。若未指定任何參考圖，或在 `preview` 使用這個選項，指令會以非零狀態結束，不寫入檔案。啟用後只改變所選 SVG 的筆畫及對應的 `skeleton-overlay.png`，不另增檔案。六張原圖、`keypoints.json` 與手部彩圖保持不變。手圖仍依前述條件逐側略過，請以 `skippedHands` 和 `files` 核對結果。

沿著骨段查看 SVG 的 `data-visibility`。程式以同一相機的 `depth` 和 `part_id` 判讀每段中心線，最後畫上關節。描線時可先畫實線，再回頭核對半透明區段。

| 狀態 | 筆畫 | 判讀方式 |
| --- | --- | --- |
| `visible` | 實線 | 取樣點及上下左右四點均屬自身部位，表面深度符合骨段位置。皮膚比骨頭靠近相機也屬此類。 |
| `occluded` | 虛線 | 五點均屬同一個其他部位，且表面明顯靠近相機。交叉處的可見線會蓋住虛線。 |
| `unknown` | 半透明實線 | 無法判定前後，例如估算端點、接縫、背景、深度不足或同一隻手的指骨重疊。 |

在 `edges` 中用 `[data-edge="edge-leftLowerArm-leftHand"]` 選取左前臂全部分段，可一起隱藏或改色。每個 `use` 都指向同檔 `defs` 中的線段。全圖與手部共用原圖分段，局部端點沿用 `(x0 + u / 4, y0 + v / 4)` 換算。全圖虛線每畫 4 像素留空 2 像素，手圖按比例放大四倍。

`visible` 只表示取樣結果支持可見。部位分區無法辨別同部位內的前後關係，衣物權重與深度量化也可能造成誤判。靠近關節的異部位取樣、連續不足三格的遮擋都保留為 `unknown`。使用 `--style vrm` 時，透明或特殊材質可能讓整片網格的投影範圍無法判讀。若網格跨過相機近裁切面，或無法界定外框擴張範圍，全圖都可能是 `unknown`。可改用 `--style mannequin` 讓彩圖與資料通道採用相同的遮罩規則。WebGL 渲染失敗仍會報錯。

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

`npm test` 會重新建置程式、Schema 和測試人偶，執行單元及無頭整合測試，再做 OpenSpec 嚴格檢查。只測輸入時可在建置後執行 `node --test test/pose.test.mjs`。未指定自訂模型的 gallery 會重建上表的預覽。

目前行為由 [pose-contract](openspec/specs/pose-contract/spec.md)、[headless-runtime](openspec/specs/headless-runtime/spec.md)、[reference-output](openspec/specs/reference-output/spec.md) 管理。新增功能時執行 `npx openspec new change <name>`，依照 `npx openspec status --change <name>` 建立提案、設計、差異規格及工作清單。完成後執行 `npm test` 與 `npx openspec archive <name>`，再跑一次 `npm run spec`。
