# Proposal

## Batch:

- depends-on: add-vroidpose-import
- 已完成的前置：`fix-mannequin-thumb-and-hand-presets` 已歸檔並合併到 `master`（`dc256bf`），五張手工預覽圖已是修正後的人偶拇指與手勢角度。
- 實作順序：`add-vroidpose-import` → 本變更。須在 `add-vroidpose-import` 歸檔、`node dist/cli.js import` 可用之後才實作。
- 衝突：本變更修改 `poses/`、`previews/`（新增 57 張 `.avif`，移除五張 `.png`）、`.gitignore`、`test/pose.test.mjs` 的 `library, generated schema and versions` 測試、`docs/pose/library.md`、`docs/license.md`、`docs/development.md` 與 `AGENTS.md` 的預覽圖檢查行。`add-vroidpose-import` 只修改 `AGENTS.md` 的程式架構清單，與本變更不同段落；兩者依序實作，不會修改同一段內容。

## Why

使用者下載了 initialK 發布的免費「VRoid Pose Collection」（52 份 `.vroidpose`，作者允許包含商業用途在內的自由使用），決定全部收進本專案的內建姿勢庫，讓使用者與 AI 代理能直接以 ID 出圖，不必自行取得原始檔再匯入。57 張 PNG 預覽圖約 15 MB，會讓儲存庫與每次安裝 skill 的下載量大增；預覽圖只用於文件網站，因此改以 AVIF 提交。

## What Changes

- 以 `import` 指令把 52 份姿勢全部轉成 `poses/vroid-<編號與名稱>.json`，每份都不含 `extends` 並帶完整相機；角度保留原值，不截斷。
- 依姿勢檔名與預覽圖為每份姿勢寫一句臺灣正體中文描述。
- 以 `npm run gallery` 產生 52 張新的四視圖 PNG，再由實作者以使用者既有的工具 `format-converter.sh`（<https://github.com/jim60105/sd-image-format-converter>）把 52 張新圖與五張手工姿勢的預覽圖轉成 `previews/<id>.avif` 提交。這是一次性的手動步驟，不加入專案程式。
- 從 Git 移除五張已提交的 `previews/*.png`，並在 `.gitignore` 加入 `previews/*.png`，避免重新產生的 PNG 被誤提交。`npm run gallery`、`preview` 與 `render` 照舊輸出 PNG；`examples/` 維持 PNG。
- `test/pose.test.mjs`：移除姿勢數量固定為 5 的斷言；角度不得超出限制的檢查改為只適用 ID 不以 `vroid-` 開頭的姿勢；新增檢查，確認 `vroid-` 姿勢的原始檔不含 `extends` 且相機欄位完整。
- `docs/pose/library.md` 的圖片網址改為 `.avif`，並新增「VRoid 姿勢集」一節與表格；`docs/license.md` 記錄姿勢集的來源、作者與使用條件；`docs/development.md` 說明執行 `npm run gallery` 後須重新轉換預覽圖；`AGENTS.md` 的預覽檢查說明不再寫死五張，並指向轉換步驟。
- 本變更不改程式行為，不修改 `src/`、`scripts/`、`package.json` 或 CLI，`.openspec.yaml` 設定 `skip_specs: true`。`pose-contract` 寫的是「站姿、坐姿、回頭、揮手與叉腰等內建姿勢」，`reference-output` 寫的是內建人偶的圖庫寫入 `previews/`，增加姿勢與改變提交的圖片格式都不違反現有規格。

## Capabilities

### New Capabilities

（無）

### Modified Capabilities

（無，見上方 `skip_specs` 說明）

## Impact

- 姿勢庫從 5 份增為 57 份，`list` 的輸出、`npm run gallery` 的執行時間與 `docs/pose/library.md` 的長度隨之增加。
- 預覽圖改為 AVIF 後，57 張合計約 1.6 MB（依五張舊預覽圖的試轉結果推估，實際大小以實作時為準），尺寸不變；五張 PNG 從工作目錄樹移除，但仍留在 Git 歷史中。
- 之後修改內建姿勢或人偶的貢獻者，須在 `npm run gallery` 後依 `docs/development.md` 把受影響姿勢的 PNG 轉成 AVIF 再提交，並需要安裝 ImageMagick 與 ExifTool 12.81 以上版本。
- 52 份中有 48 份在預設角度限制下會出現警告（多為小腿扭轉），`validate` 與 `preview` 會照常列出，不影響結束碼。
- 姿勢描述、預覽圖構圖與 AVIF 畫質、手勢近似程度，以及使用者逐一決定每份姿勢保留或刪除，屬於人工審查，記錄在 design.md 指定的 `review.md`，由使用者填寫。
