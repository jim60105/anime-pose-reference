# Tasks

自動驗證的工作在第 1 至 3 組；第 4 組需要使用者在本機提供的 `/tmp/pose`（不提交、不修改），找不到該目錄時記錄為未執行並交由使用者處理。

## 1. 轉換模組

- [x] 1.1 新增 `src/vroid.ts`，確認 `fix-mannequin-thumb-and-hand-presets` 已歸檔（`openspec/changes/fix-mannequin-thumb-and-hand-presets` 不存在、`src/pose.ts` 含 `presetAngles`）後，依 design.md D1 至 D5 實作 `vroidBones`、`vroidHands`、`vroidGoodThumb`、`VroidOptions`、`convertVroid`、`defaultId`：以 D2 的 Zod 結構驗證輸入，以 `localAngles(q, false)`、`fitAngles(..., loadLimits()[name])` 與三位小數的 `round` 換算骨骼，以 `expand` 產生手勢角度。檔頭以英文註解說明座標鏡射 `(x, -y, -z, w)` 的理由。驗證：`npm run build` 成功，`node -e "import('./dist/vroid.js').then(m => console.log(m.defaultId('/a/003-2_Tachi11.vroidpose')))"` 印出 `003-2-tachi11`。
- [x] 1.2 新增 `test/vroid-import.test.mjs` 的函式層級測試，直接呼叫 `dist/vroid.js`：（a）spec「已知角度」的三根骨骼；（b）D7 的 `075_Suwari02` 資料，八段四肢方向誤差都小於 2 度；（c）spec「手勢與權重的對應」的三個情境，以及權重 0 時該側既無 `handPreset` 也無指骨；（c 補充）`Good` 權重 1 時三根右手拇指骨深度等於 `vroidGoodThumb` 的 `[x, −y, −z]`，權重 0.5 時右手 15 根指骨等於 `fist` 角度換上該拇指後乘以 0.5；寫入的指骨向量不含 `-0`，例如 `Good` 的 `rightThumbProximal` 以 `deepEqual` 比對 `[0, 0, 0]` 通過；（d）`fixture()` 缺少 `LeftLowerLeg`、`Version: 2`、`RightHandAnimationName` 為 `R_Wave` 或 `L_Open`、權重 1.5、四元數全為 0 時都丟出錯誤，且訊息含對應欄位名稱（四元數全為 0 時含骨骼名稱）；（e）輸出不含 `extends`，鍵的順序符合 D5。驗證：`npm run build && node --test test/vroid-import.test.mjs` 通過。

## 2. CLI 指令

- [x] 2.1 在 `src/cli.ts` 的 `mirror` 之後依 D6 加入 `import <file>`，補上需要的匯入（`readFileSync`、`basename`、`relative`、`sep`、`documentJson`、`parseSource`、`libraryDirectory`、`convertVroid`、`defaultId`）。驗證：`npm run build && node dist/cli.js help import` 列出 `--id` 與 `-o, --out`。
- [x] 2.2 在 `test/vroid-import.test.mjs` 加入 CLI 測試，依 D7 以 `cwd: tmp` 執行，fixture 寫在暫存目錄並命名為 `seated-02.vroidpose`：（a）`-o made/seated.json`（`made/` 尚不存在）時結束碼為 0，stdout 的 JSON 含 `id`、`file`、`warnings`，輸出檔的 `id` 為 `seated-02`、沒有 `extends`、`bones` 恰有 22 個鍵（fixture 兩手為權重 1 的 `Natural`，不寫指骨）、`$schema` 等於 `relative(join(tmp, 'made'), <儲存庫>/schemas/pose.v1.schema.json)`、`camera` 深度等於 `loadPose('standing-neutral').camera`，且 `node dist/cli.js validate <輸出檔>` 結束碼為 0；（b）未指定 `--out` 且 `--id my-pose` 時 stdout 解析後 `id` 為 `my-pose`、沒有 `$schema`，暫存目錄內沒有新檔；（c）輸出檔已存在時結束碼非 0，檔案內容不變；（d）缺少 `LeftLowerLeg` 時結束碼非 0、stderr 含 `LeftLowerLeg`、輸出檔不存在；（e）檔案內容不是 JSON 時結束碼非 0 且輸出檔不存在；（f）以原始文字把 `Hips` 的 `x` 寫成 `1e999`（`JSON.parse` 得到無限值）時結束碼非 0、stderr 含 `Hips`。驗證：`npm run build && node --test test/vroid-import.test.mjs` 通過。

## 3. 文件

- [x] 3.1 新增 `docs/pose/import.md`（臺灣正體中文）：指令範例 `node dist/cli.js import pose.vroidpose -o out/pose.json`、輸出內容（無 `extends`、相機取自 `standing-neutral`、`grounding: auto`、捨棄 `HipsPosition`）、手勢與權重對照表（同 D4）、多數 VRoid 姿勢因膝蓋扭轉觸發角度警告的說明、權重低於 1 或 `Good` 的那側寫的是明確指骨（子姿勢只改 `handPreset` 不會改變手指，須覆寫指骨）、模型缺少 `upperChest` 等選用骨骼時方向會偏離來源並列在 `report.json` 的 `missingBones`，以及不支援 `.vrma`、VPD、BVH 與匯出。在 `docs/_sidebar.md` 的「姿勢」群組、`docs/pose/library.md` 之前加入 `[匯入 VRoid Studio 姿勢](/pose/import.md)`。驗證：`grep -n "pose/import.md" docs/_sidebar.md` 有一行結果，頁面內的相對連結指向存在的檔案。
- [x] 3.2 在 `README.md` 指令表的 `mirror` 之後加入 `| \`import\` | 將 VRoid Studio 的 .vroidpose 轉成姿勢檔 |`，並在「姿勢」主題列加入 `docs/pose/import.md` 連結；在 `docs/pose/format.md` 欄位說明末尾加一項，說明 `import` 產生的檔案是一般姿勢檔並連到 `import.md`；在 `SKILL.md` 的「Create or mirror a pose」加入英文項目 **Import a VRoid Studio pose.**，指令為 `node dist/cli.js import pose.vroidpose -o draft.json`，並註明 a hand with a weight between 0 and 1 is written as explicit finger bones, and `Good` at weight 1 as explicit thumb bones, so override finger bones rather than `handPreset`；frontmatter 的 `description` 加入 import a VRoid Studio `.vroidpose` 的用途；在 `AGENTS.md`「程式架構與座標」清單的 `src/pose.ts` 項目之後加一項，說明 `src/vroid.ts` 以 `(x, -y, -z, w)` 鏡射 Unity 四元數、只在 Node 執行，`import` 指令不影響下游流程。驗證：`grep -n "import" README.md SKILL.md docs/pose/format.md` 顯示新增內容，`grep -n "src/vroid.ts" AGENTS.md` 有一行結果。

## 4. 整合與本機驗收

- [x] 4.1 執行 `npm test`，驗證全部測試與 `openspec validate --all --strict` 通過。
- [x] 4.2 本機資產驗收：`d=$(mktemp -d); for f in /tmp/pose/*/*.vroidpose; do node dist/cli.js import "$f" -o "$d/$(basename "$f" .vroidpose).json" > /dev/null || echo "FAIL $f"; done; ls "$d" | wc -l; for j in "$d"/*.json; do node dist/cli.js validate "$j" > /dev/null || echo "INVALID $j"; done`。預期沒有 `FAIL` 或 `INVALID`，檔案數為 52。結束後刪除 `$d`。
- [x] 4.3 先執行 `unset ANIME_POSE_MODEL`，再依 D8 對三份姿勢執行 `node dist/cli.js import /tmp/pose/<資料夾>/<檔名>.vroidpose -o out/vroid-check/<檔名>.json` 與 `node dist/cli.js preview out/vroid-check/<檔名>.json --out out/vroid-check/<檔名>`，建立 `openspec/changes/add-vroidpose-import/review.md`，列出三張 `debug_sheet.png` 的路徑、D8 的檢查項目與留給使用者填寫的結論欄。驗證：`review.md` 存在且三個路徑都指向存在的檔案；結論由使用者填寫，不阻擋本組完成。

## Workflow follow-up

- 使用者審閱 `review.md` 後再歸檔本變更，歸檔後執行 `npm run spec`。
- 後續變更 `import-vroid-pose-collection` 在本變更歸檔後開始實作。
