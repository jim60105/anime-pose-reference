# Tasks

第 1 組需要使用者在本機提供的 `/tmp/pose`（只讀取，不修改、不提交）、可用的 Chromium，以及 PATH 上的 `format-converter.sh`（<https://github.com/jim60105/sd-image-format-converter>，需要 ImageMagick 與 ExifTool 12.81 以上版本）；缺少任一項時停止並請使用者提供，不改用其他轉換方式。第 2、3 組的測試與文件檢查可自動驗證，第 4 組的審查由使用者完成。本變更不修改 `src/`、`scripts/`、`package.json`、CLI 與 `examples/`。

## 1. 匯入姿勢與預覽圖（需要本機資產）

- [x] 1.1 確認 `add-vroidpose-import` 已歸檔，執行 `npm run build` 後 `node dist/cli.js help import` 列出 `--id` 與 `-o, --out`。依 design.md D2 執行匯入迴圈。驗證：沒有 `FAIL` 輸出，`ls poses/vroid-*.json | wc -l` 為 52，`for f in poses/vroid-*.json; do node dist/cli.js validate "$f" > /dev/null || echo "INVALID $f"; done` 沒有輸出，`git status --short poses/` 只列出新增的 `vroid-*.json`。
- [x] 1.2 依 D4 在 `.gitignore` 末尾加入 `previews/*.png`，執行 `mkdir -p out && set -o pipefail && env -u ANIME_POSE_MODEL npm run gallery | tee out/vroid-gallery.log`，再以 `git restore` 還原五份手工姿勢的 PNG。驗證：`grep -cx 'previews/\*\.png' .gitignore` 為 1，`ls previews/vroid-*.png | wc -l` 為 52，`git check-ignore -q previews/vroid-075-suwari02.png` 結束碼為 0，`git status --short previews/` 沒有輸出，`grep -c '^vroid-' out/vroid-gallery.log` 為 52。
- [x] 1.3 依 D3 逐一開啟 `previews/<id>.png` 後改寫 52 份檔案的 `description`，其他欄位與順序不變。驗證：`grep -L '"description": "VRoid 姿勢集 ' poses/vroid-*.json` 沒有輸出，`git diff --stat -- poses/` 沒有修改五份手工姿勢，且 1.1 的 `validate` 迴圈仍無輸出。
- [x] 1.4 依 D8 在 `previews/` 內執行 `format-converter.sh '*.png' .avif`（約 3 分鐘，每個檔案的 `Warning: No writable tags set` 可以忽略），再以 `git rm --cached -q` 把五張手工姿勢的 PNG 移出索引，並以 `git add previews/*.avif` 把 57 張 AVIF 加入索引。驗證：
  - `ls previews/*.avif | wc -l` 為 57。
  - `for f in previews/*.png; do a="${f%.png}.avif"; [ -s "$a" ] && [ "$(magick identify -format '%m %wx%h' "$a")" = "AVIF $(magick identify -format '%wx%h' "$f")" ] || echo "BAD $f"; done` 沒有輸出。
  - `git ls-files previews/ | grep -c '\.png$'` 為 0，`git status --short --untracked-files=all previews/ | grep -c '^D  previews/.*\.png$'` 為 5，`git status --short --untracked-files=all previews/ | grep -c '^A  previews/.*\.avif$'` 為 57，且 `git status --short --untracked-files=all previews/ | wc -l` 為 62。
  - 記下 `du -cb previews/*.avif | tail -1` 的總大小，寫進實作回報（預期約 1.6 MB，不作為通過條件）。

## 2. 測試

- [x] 2.1 依 D5 修改 `test/pose.test.mjs` 的 `library, generated schema and versions` 測試。驗證：`npm run build && node --test test/pose.test.mjs` 通過。

## 3. 文件

- [x] 3.1 依 D6 更新 `docs/pose/library.md`、`docs/license.md`、`docs/development.md` 與 `AGENTS.md`。驗證：
  - `grep -c 'previews/vroid-[a-z0-9-]*\.avif' docs/pose/library.md` 為 52，`grep -c 'previews/[a-z0-9-]*\.avif' docs/pose/library.md` 為 57，`grep -c '\.png' docs/pose/library.md` 為 0。
  - `grep -o 'previews/[a-z0-9-]*\.avif' docs/pose/library.md | while read p; do [ -f "$p" ] || echo "MISSING $p"; done` 沒有輸出。
  - `grep -n 'initialK' docs/license.md docs/pose/library.md` 各至少一行；頁面中的相對連結 `import.md` 指向存在的 `docs/pose/import.md`。
  - `grep -n 'sd-image-format-converter' docs/development.md` 至少一行，`grep -n 'AVIF' AGENTS.md` 至少一行，`grep -n '五張' AGENTS.md` 沒有輸出。
  - `grep -rnE '/home/|~/\.local' docs/ AGENTS.md .gitignore` 沒有輸出。
  - `git status --short -- src/ scripts/ package.json package-lock.json examples/ docs/workflow.md` 沒有輸出（在提交本變更的任何內容之前執行）。

## 4. 整合與人工審查

- [x] 4.1 執行 `npm test`，驗證全部測試與 `openspec validate --all --strict` 通過。
- [x] 4.2 依 D7 建立 `openspec/changes/import-vroid-pose-collection/review.md`，`clipped` 取自 `out/vroid-gallery.log`，警告數取自 1.1 每次 `import` 印出的 `warnings` 長度（或 `node dist/cli.js validate <id>` 的 `warnings` 長度）。驗證：表格有 52 列，每列的 `previews/<id>.avif` 都存在；檢查項目含 AVIF 畫質與五張手工姿勢的比對，並寫出 D7 取得比對用 PNG 的兩個指令；結論欄留給使用者填寫。

## Workflow follow-up

- 使用者在 `review.md` 標記為刪除的姿勢：刪除 `poses/<id>.json`、已追蹤的 `previews/<id>.avif`、本機被忽略的 `previews/<id>.png` 與 `docs/pose/library.md` 中對應的列，更新 `docs/pose/library.md` 第一段的數量，再執行 `npm test`。刪除 PNG 是為了避免日後以 `'*.png'` 轉換時又產生該姿勢的 AVIF。
- 完成上述處理後歸檔本變更，歸檔後執行 `npm run spec`。
