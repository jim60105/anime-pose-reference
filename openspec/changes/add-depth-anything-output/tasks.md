# Tasks

## 1. 本機推論與選用環境

- [ ] 1.1 新增 `scripts/requirements-depth.txt`，在 README.md 列出獨立環境、固定版本來源與三個權重相關檔案的下載及核對方式。執行 `python3.11 -m venv /tmp/pose-depth-env`，啟用後按說明安裝 CPU 版 torch 與 `python3 -m pip install -r scripts/requirements-depth.txt`，以 `python3 -m pip check` 確認無衝突。不得修改 npm 安裝流程。
- [ ] 1.2 依 design.md 實作 `scripts/depth_anything.py` 的離線載入、彩圖解碼、尺寸限制、推論、灰階轉換與安全寫檔。新增 `scripts/test_depth_anything.py`，在選用環境執行 `python3 -m unittest discover -s scripts -p test_depth_anything.py`。使用非對稱梯度張量檢查還原方向、尺寸與灰階端點，測試非有限值、常數、過大尺寸、損壞 PNG、摘要錯誤及目的檔衝突，預期失敗案例不改動舊檔。

## 2. CLI 與預設環境自動驗收

- [ ] 2.1 在 `src/cli.ts` 加入獨立指令與錯誤處理，於 README.md 說明輸出、摘要、限制及重跑方式。新增 `test/depth-anything.test.mjs`，以空 PATH 和絕對 Node 路徑驗證無 Python、缺引數與含空格路徑的失敗行為，確認非零狀態且未寫檔。
- [ ] 2.2 在未安裝選用套件的環境執行 `npm run build && node --test test/depth-anything.test.mjs test/render.test.mjs`，確認既有渲染與預覽仍通過。在 `test/depth-anything.test.mjs` 另以 `DA_WEIGHTS` 啟用真實推論案例，將彩圖放在含空格的暫存路徑，解析成功 JSON 並核對輸入摘要與實際輸出尺寸。第 3.1 步須在選用環境重跑 `node --test test/depth-anything.test.mjs`，確認此案例通過且未跳過。

## 3. 本機權重驗收

- [ ] 3.1 啟用選用環境，將 `DA_WEIGHTS` 指向已核對的本機目錄。執行 `node dist/cli.js render wave-casual -o out/da1`、`cp -r out/da1 out/da2`（兩目錄起初皆不存在），再執行 `node dist/cli.js depth-anything out/da1/color.png --weights "$DA_WEIGHTS"`，第二份改用 `out/da2/color.png`。在斷網環境確認兩次成功，核對 JSON 摘要、PNG 尺寸與灰階極值，以 `cmp out/da1/depth-anything.png out/da2/depth-anything.png` 比對結果，執行前後用 `sha256sum out/da1/depth.png` 確認原圖未變。重跑同目錄須失敗。
- [ ] 3.2 記錄 Python、套件版本與模型版本，依「深度比較表」人工比對圖像方向及構圖。下游生圖為選測，缺少資產時記錄未測項目，不提交權重或圖像。
