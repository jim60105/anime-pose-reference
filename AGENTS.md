# anime-pose-reference 維護指南

這套 Linux 命令列工具可離線調整 VRM 角色姿勢並擷取畫面。可編輯的骨架、手部特寫與遮擋標記都對齊原始彩圖，供 AI 描繪 SVG 時參考。驗收時直接比對參考圖，不需使用圖像生成服務。

## 變更流程

先讀 [OpenSpec 主規格](openspec/specs/)。若要改變公開行為，先執行 `npx openspec new change <name>`，依 `npx openspec status --change <name>` 建立提案、設計、差異規格與工作清單。實作通過 `npm test` 後，執行 `npx openspec archive <name>` 歸檔，再以 `npm run spec` 驗證主規格。

`README.md` 只作為專案入口，使用說明寫在 `docs/`。改變公開行為時更新對應的頁面，新增頁面時也要更新 `docs/_sidebar.md`。

說明文件與規格用臺灣正體中文，保留 OpenSpec 結構標題及 `SHALL`、`WHEN`、`THEN`。程式碼註解與 Git 提交訊息用英文。TypeScript 採嚴格模式與 NodeNext，匯入本機模組時使用 `.js` 副檔名。依 `.prettierrc` 使用單引號，行寬設為 105。

專案採用 [AGPL-3.0-or-later](LICENSE)。新增相依套件或引用外部程式碼前，先確認其授權與 AGPLv3 相容。

## 程式架構與座標

- `src/pose.ts` 以 Zod 4 定義姿勢格式。修改格式時從這裡產生型別與 JSON Schema。繼承姿勢時，新的旋轉向量會取代全部三軸，明確指定的指骨角度優先於內建手勢（`handPreset`）。
- `src/vroid.ts` 將 VRoid Studio 的 `.vroidpose` 轉成姿勢檔，以 `(x, -y, -z, w)` 鏡射 Unity 四元數，不另加修正角度。這支模組只在 Node.js 執行，且只有 `import` 指令使用，下游的 `validate`、`preview`、`render` 與 Pose Studio 都只讀取姿勢 JSON。
- `src/cli.ts` 透過 `src/worker.ts` 呼叫 `src/backend.ts`。Playwright 可重用 Chromium，但每次渲染都要在獨立頁面載入模型。
- `src/browser.ts` 以 Three.js 與 `@pixiv/three-vrm` 操作正規化骨骼。角色面向 +Z，+Y 向上，左右以角色為準。
- `src/stage.ts` 的 `loadAvatar` 與 `poseAvatar` 負責載入模型與擺姿。無頭渲染（`src/browser.ts`）與網頁的 3D 畫面（`src/studio/viewport.ts`）都必須呼叫這兩個函式擺姿，勿在其他地方另寫一套流程。由於這支模組會打包進瀏覽器，從 `src/pose.ts` 只能匯入型別。
- `src/stage.ts` 也負責光源。模型含 MToon 材質時，`loadAvatar` 另加一盞強度 π 的方向光，並以 `selectLights` 切換。`--style vrm` 彩圖與網頁 3D 畫面使用模型的光源，替代材質的通道則沿用三點光源。
- `src/edits.ts` 將手動調整的骨骼角度套用到姿勢檔的原始內容，保留其他欄位與順序，並以 `releasedTargets` 判斷要移除哪些 IK 目標。網頁寫入的每個調整角度都要經過 `editedAngles`，依序選用最接近前值的等價角度、四捨五入到三位小數，再檢查與截斷，畫面才會與儲存內容一致。網頁與伺服器共用這支模組；由於它會打包進瀏覽器，從 `src/pose.ts` 只能匯入型別。
- `src/job.ts` 的 `poseJob` 依角度限制檢查姿勢並展開手勢，組成渲染工作。CLI 的 `preview`、`render` 與網頁伺服器的重拍都必須呼叫它，勿另寫一套流程。
- `src/runs.ts` 在 `preview` 與 `render` 成功後寫入 `out/.studio/runs/` 的執行紀錄，兩種指令各保留 20 筆，失敗時只在 stderr 警告。紀錄的姿勢路徑與版本取自 `src/pose.ts` 的 `readSource`。執行 CLI 的測試須以 `ANIME_POSE_STUDIO_DIR` 指向暫存目錄，以免測試紀錄占用保留額度，導致使用者的紀錄遭到刪除。
- `src/studio/` 是 `studio` 指令的網頁伺服器，以 `node:http` 實作，不引入網頁框架。
  - `server.ts` 每次啟動都會更換權杖，所有路徑都須檢查權杖。有網頁連線時，伺服器每 500 ms 依執行紀錄重算 `protocol.ts` 的 `StudioState`，內容改變才以 SSE 推送。
  - `POST /save` 與 `POST /preview` 依序檢查權杖、`Origin`、內容類型與大小，再排入同一條佇列。儲存時，伺服器比對姿勢版本後才寫檔。使用者調整內建姿勢時，伺服器改在 `studioDirectory()/poses/` 建立衍生檔。
  - `page.ts`、`index.html`、`studio.css` 由 esbuild 打包到 `dist/web/`。網頁只能以紀錄 ID 取得圖片與模型，寫入文字一律使用 `textContent`。
  - 介面使用中性灰，`--left` 與 `--right` 的青色與橘色只用來標示角色左右，勿用於按鈕或狀態。
  - 測試在同一行程以 `startStudio({ host: '127.0.0.1', port: 0 })` 啟動伺服器，並以 `render` 選項替換渲染函式。姿勢檔只能寫在暫存目錄。`test/vrm0-fixture.mjs` 在暫存目錄將內建人偶轉成 VRM 0.x 模型。
- 網頁的關節調整涉及以下模組。
  - `src/studio/viewport.ts` 以 `TransformControls` 旋轉關節。使用者按下滑鼠時，程式在容器的捕獲階段先判斷是否按在旋轉環上，若是則停用視角控制。受 IK 控制的肢體從 `Posed.solvedBones` 開始調整，不可使用截斷後的 `solution.bones`。
  - 使用移動工具拖曳手腕與腳踝時，程式以 `src/ik.ts` 的 `targetFromWorld` 建立暫時的 IK 目標，在正交視角下會先以 `clampToPlane` 鎖定第三軸。程式以 `clamp: false` 求解暫時目標，再經 `editedAngles` 將結果寫入調整，不寫入新的 `ikTargets`。
  - `src/studio/state.ts` 以純函式管理復原與重做，並以 `classify` 判斷 AI 的更新。它不得匯入 DOM 或 Three.js，肢體的骨骼對照表與 `releasedTargets` 須取自不依賴 Three.js 的 `src/chains.ts`。
  - `page.ts` 的 `settle()` 負責套用 AI 的更新，在拖曳、儲存或重拍進行中會暫停。有未儲存的調整時，網頁改以衝突或切換提示讓使用者選擇，不會自行套用更新。
  - `test/studio-editing.test.mjs` 從截圖找出旋轉環的位置，再以滑鼠實際拖曳。`test/studio-dragging.test.mjs` 測試在四種視角拖曳手腕與腳踝。`test/studio-save-controls.test.mjs` 以模擬的重拍函式測試網頁的儲存流程。
- `src/projection.ts` 與 `src/reference.ts` 共用關節投影。各通道須沿用同一相機與解析度。手部特寫從原圖裁切後放大四倍，骨架連線的遮擋狀態則沿用 `src/occlusion.ts` 依原圖深度與部位判斷的結果。無法判斷時須保留 `unknown`。

## 建置與驗證

在專案根目錄使用 Node.js 24 以上版本執行 `npm ci`。若系統沒有 Chromium，執行 `npx playwright install chromium`。

- `npm run build` 會編譯程式、打包瀏覽器程式碼，並執行 `src/generate.ts` 編譯後的程式來重建 `schemas/pose.v1.schema.json` 和 `models/studio.vrm`。請修改原始檔，勿直接編輯產生的檔案。
- `npm test` 會重新建置、執行 Node.js 測試與無頭渲染測試，再嚴格驗證 OpenSpec。若只測姿勢輸入，建置後執行 `node --test test/pose.test.mjs`。
- 修改內建姿勢或人偶後，取消設定 `ANIME_POSE_MODEL`，再執行 `npm run gallery`。逐一檢查 `previews/` 下受影響姿勢（含以 `extends` 繼承它的姿勢）的 PNG 四視圖構圖與關節方向。PNG 由 Git 忽略，依[開發與規格](docs/development.md)把受影響姿勢轉成 AVIF 後只提交這些 AVIF。
- 更換瀏覽器或驅動設定後，先停止常駐行程，再執行 `node dist/cli.js doctor`。以 `renderer` 判斷實際使用的渲染器，而 `backend` 僅表示成功的啟動方式。

## 描線參考圖與私人模型

預設使用內建 Studio 人偶。依[姿勢調整流程](SKILL.md)檢查四視圖與 `report.json`，再用相同的模型和相機輸出參考圖。

```sh
node dist/cli.js validate wave-casual
node dist/cli.js preview wave-casual --out out/check
node dist/cli.js render wave-casual --svg-reference --hand-detail --skeleton-occlusion --out out/reference
```

`--skeleton-occlusion` 須搭配至少一種骨架輸出。重跑時舊檔可能留在目錄內，請依成功回應的 `files` 和 `skippedHands` 核對本次結果。圖層對齊與手部座標換算見[在彩圖上編輯骨架](docs/output/skeleton-svg.md)與[放大手部並將描線放回原圖](docs/output/hand-detail.md)。

僅使用已獲授權、來源可信且內嵌資源的本機 VRM。私人模型留在專案外或 `characters/`，勿覆寫原檔。預覽與正式渲染都用 `--model` 指定同一檔案。衍生姿勢、影像與報告請存入 Git 忽略的 `out/`，勿提交私人模型、模型路徑或以私人模型產生的檔案。

<!-- CODEGRAPH_START -->
## CodeGraph

In repositories indexed by CodeGraph (a `.codegraph/` directory exists at the repo root), reach for it BEFORE grep/find or reading files when you need to understand or locate code:

- **MCP tool** (when available): `codegraph_explore` answers most code questions in one call, returning the relevant symbols' verbatim source plus the call paths between them, including dynamic-dispatch hops grep can't follow. Name a file or symbol in the query to read its current line-numbered source. If it's listed but deferred, load it by name via tool search.
- **Shell** (always works): `codegraph explore "<symbol names or question>"` prints the same output.

If there is no `.codegraph/` directory, skip CodeGraph entirely; indexing is the user's decision.
<!-- CODEGRAPH_END -->
