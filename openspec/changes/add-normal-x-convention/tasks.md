# Tasks

## 1. 法線方向與自動驗證

- [ ] 1.1 在 `src/backend.ts` 的 `Job` 加入必填 `normalX: 'right' | 'left'`，同步更新 `scripts/gallery.mjs` 和 `src/cli.ts` 的工作參數。共用選項鏈新增 `--normal-x <direction>`，限 `right`（預設）或 `left`。以 `npm run build` 確認型別正確。在 `test/render.test.mjs` 用 `run` 直接檢查 `render wave-casual --out <新目錄>` 後加 `--normal-x up` 或末尾單獨 `--normal-x`，兩者皆須以非零狀態結束，標準錯誤指出選項且未建立目錄。
- [ ] 1.2 依設計在 `src/browser.ts` 的 `window.renderPose`、`setPass` 傳遞方向，在 `src/materials.ts` 的 `material` 使用 `uX`，只變更法線著色。執行 `npm run build`，再以 `env -u ANIME_POSE_MODEL TMPDIR="$(mktemp -d)" node dist/cli.js render wave-casual --normal-x left --out "$(mktemp -d)"` 確認產生 `normal.png`。
- [ ] 1.3 擴充 `test/render.test.mjs` 的 Chromium 測試，在改寫 `pose.json` 前沿用 `first` 與同一常駐行程。以不同目錄依序渲染 `left/down`、只指定 `left`、只指定 `down`、明定 `right/up`。用 `img` 和 `meta` 比對規格各情境，依設計檢查預設紅色方向。確認前景及背景皆有樣本，逐像素檢查翻轉值與未變通道。固定 Y 比較其餘五張 PNG 的尺寸與像素及完整 `keypoints.json`，保留原有 `again` 測試。以 `node --test test/render.test.mjs` 確認全部通過。
- [ ] 1.4 在同一測試用既有 `sheet` 的相同輸入與 `--clamp` 另加 `--normal-x left`，比較 `debug_sheet.png` 像素及 `report.json` 內容相同。對每次新增的成功渲染與預覽斷言 `info.pid === worker.pid`。重跑 `node --test test/render.test.mjs`，確認預覽不受影響且沿用原行程。
- [ ] 1.5 更新 `README.md` 法線列、`HANDOFF.md` 第 2 節末尾銜接文字及第 3 節。依 `design.md` 人工審閱清單核對兩軸用法、診斷限制與私人資料處理方式。以 `node dist/cli.js render --help` 核對選項和預設值，不以測試比對文件字句。

## 2. 整合驗證

- [ ] 2.1 在 Node 24 與已安裝 Chromium 的環境執行 `env -u ANIME_POSE_MODEL npm test`，確認建置、測試與嚴格規格驗證全部通過，不需私人資產。

## 選用的本機驗收

具備授權模型與本機偵測器時，可依 `design.md` 的兩姿勢流程複核 X 軸誤差及 Y、Z 不變的結果。未執行時註明略過，不影響 CI 或封存。不得提交私人資料或執行下游生成。
