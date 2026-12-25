# Tasks

第 1 組需要使用者在本機提供的 `/tmp/pose`（只讀取，不修改、不提交）與可用的 Chromium；找不到姿勢集時停止並請使用者重新提供。第 2、3 組的測試與文件檢查可自動驗證，第 4 組的審查由使用者完成。

## 1. 匯入姿勢（需要本機資產）

- [ ] 1.1 確認 `add-vroidpose-import` 已歸檔，且 `node dist/cli.js help import` 列出 `--id` 與 `-o, --out`。依 design.md D2 執行匯入迴圈。驗證：沒有 `FAIL` 輸出，`ls poses/vroid-*.json | wc -l` 為 52，`for f in poses/vroid-*.json; do node dist/cli.js validate "$f" > /dev/null || echo "INVALID $f"; done` 沒有輸出，`git status --short poses/` 只列出新增的 `vroid-*.json`。
- [ ] 1.2 依 D4 執行 `mkdir -p out && set -o pipefail && env -u ANIME_POSE_MODEL npm run gallery | tee out/vroid-gallery.log`，再還原五份手工姿勢的預覽圖。驗證：`ls previews/vroid-*.png | wc -l` 為 52，`git status --short previews/` 只列出新增的 `vroid-*.png`，`out/vroid-gallery.log` 含 52 行 `vroid-` 開頭的結果。
- [ ] 1.3 依 D3 逐一開啟 `previews/<id>.png` 後改寫 52 份檔案的 `description`，其他欄位與順序不變。驗證：`grep -L '"description": "VRoid 姿勢集 ' poses/vroid-*.json` 沒有輸出，`git diff --stat -- poses/` 沒有修改五份手工姿勢，且 1.1 的 `validate` 迴圈仍無輸出。

## 2. 測試

- [ ] 2.1 依 D5 修改 `test/pose.test.mjs` 的 `library, generated schema and versions` 測試。驗證：`npm run build && node --test test/pose.test.mjs` 通過。

## 3. 文件

- [ ] 3.1 依 D6 更新 `docs/pose/library.md`、`docs/license.md` 與 `AGENTS.md`。驗證：`grep -c 'previews/vroid-' docs/pose/library.md` 為 52，`grep -n 'initialK' docs/license.md docs/pose/library.md` 各至少一行，`grep -n '五張' AGENTS.md` 沒有輸出，頁面中的相對連結 `import.md` 指向存在的 `docs/pose/import.md`。

## 4. 整合與人工審查

- [ ] 4.1 執行 `npm test`，驗證全部測試與 `openspec validate --all --strict` 通過。
- [ ] 4.2 依 D7 建立 `openspec/changes/import-vroid-pose-collection/review.md`，`clipped` 取自 `out/vroid-gallery.log`，警告數取自 1.1 每次 `import` 印出的 `warnings` 長度（或 `node dist/cli.js validate <id>` 的 `warnings` 長度）。驗證：表格有 52 列，每列的預覽圖路徑都存在；結論欄留給使用者填寫。

## Workflow follow-up

- 使用者在 `review.md` 標記為刪除的姿勢：刪除 `poses/<id>.json`、`previews/<id>.png` 與 `docs/pose/library.md` 中對應的列，更新 `docs/pose/library.md` 第一段的數量，再執行 `npm test`。
- 完成上述處理後歸檔本變更，歸檔後執行 `npm run spec`。
