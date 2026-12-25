# Proposal

## Batch:

- depends-on: add-vroidpose-import
- depends-on: fix-mannequin-thumb-and-hand-presets（經由 `add-vroidpose-import` 間接依賴）
- 實作順序：`fix-mannequin-thumb-and-hand-presets` → `add-vroidpose-import` → 本變更。須在前兩者都歸檔、`node dist/cli.js import` 可用之後才實作，52 張預覽圖才會以修正後的人偶拇指與手勢角度產生一次。
- 衝突：本變更修改 `poses/`、`previews/vroid-*.png`、`test/pose.test.mjs` 的 `library, generated schema and versions` 測試、`docs/pose/library.md`、`docs/license.md` 與 `AGENTS.md` 的預覽圖檢查行。`fix-mannequin-thumb-and-hand-presets` 修改同一檔案中的另一個測試與五張手工預覽圖；`add-vroidpose-import` 修改 `AGENTS.md` 的程式架構清單。三者依序實作，不會修改同一段內容。

## Why

使用者下載了 initialK 發布的免費「VRoid Pose Collection」（52 份 `.vroidpose`，作者允許包含商業用途在內的自由使用），希望收進本專案的內建姿勢庫，讓使用者與 AI 代理能直接以 ID 出圖，不必自行取得原始檔再匯入。

## What Changes

- 以 `import` 指令把 52 份姿勢轉成 `poses/vroid-<編號與名稱>.json`，每份都不含 `extends` 並帶完整相機；角度保留原值，不截斷。
- 依姿勢檔名與預覽圖為每份姿勢寫一句臺灣正體中文描述。
- 以 `npm run gallery` 產生 52 張新的四視圖 `previews/vroid-*.png`，五份手工姿勢的預覽圖不重新提交。
- `test/pose.test.mjs`：移除姿勢數量固定為 5 的斷言；角度不得超出限制的檢查改為只適用 ID 不以 `vroid-` 開頭的姿勢；新增檢查，確認 `vroid-` 姿勢的原始檔不含 `extends` 且相機欄位完整。
- `docs/pose/library.md` 新增「VRoid 姿勢集」一節與表格；`docs/license.md` 記錄姿勢集的來源、作者與使用條件；`AGENTS.md` 的預覽檢查說明不再寫死五張。
- 本變更不改程式行為，`.openspec.yaml` 設定 `skip_specs: true`。`pose-contract` 寫的是「站姿、坐姿、回頭、揮手與叉腰等內建姿勢」，增加姿勢不違反現有規格。

## Capabilities

### New Capabilities

（無）

### Modified Capabilities

（無，見上方 `skip_specs` 說明）

## Impact

- 姿勢庫從 5 份增為 57 份，`list` 的輸出、`npm run gallery` 的執行時間與 `docs/pose/library.md` 的長度隨之增加；52 張預覽圖約增加 14 MB 的儲存庫容量。
- 52 份中有 48 份在預設角度限制下會出現警告（多為小腿扭轉），`validate` 與 `preview` 會照常列出，不影響結束碼。
- 姿勢描述、預覽圖構圖、手勢近似程度與是否保留每份姿勢屬於人工審查，記錄在 design.md 指定的 `review.md`，由使用者判斷。
