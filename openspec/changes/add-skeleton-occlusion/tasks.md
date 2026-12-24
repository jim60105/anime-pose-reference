## 1. 自動驗證

- [ ] 1.1 在 `src/occlusion.ts` 實作 classifyEdge，在 `src/reference.ts` 依層次繪製。合成五點一致的深度及部位資料，測試規格中的交叉案例、同側皮膚、關節接縫、未知色、缺資料與孤立雜訊。以端距 1、3 公尺和中點表面 1.7 公尺驗證不誤用算術平均；檢查分段端點連續。 將案例放在 `test/skeleton-occlusion.test.mjs`，執行 `npm run build && node --test test/skeleton-occlusion.test.mjs`，預期通過。
- [ ] 1.2 依 design.md 修改 `src/backend.ts` 的 Job 與輸出傳遞、`src/browser.ts` 的 renderPose 及 `src/cli.ts` 的 render 選項與寫檔。核對 `--skeleton-occlusion` 的失敗條件與 files 清單。
- [ ] 1.3 在 `test/render.test.mjs` 測試無目標拒絕、單選手圖及同時輸出。以合成交叉線透過 Chromium 光柵化 SVG，在虛線實部交點確認前景色在上，檢查虛線空隙與未知透明度。比對同一指骨的分段狀態與逆映射端點至 0.01 像素，確認手部 PNG 不變。 比對開關前後六張原圖像素與關節 JSON，驗證 preview 拒絕新選項且正常預覽只寫原兩檔。執行 `npm run build && node --test test/skeleton-occlusion.test.mjs test/render.test.mjs`，預期通過。

- [ ] 1.4 在 `test/skeleton-occlusion.test.mjs` 加入同手交叉與平行重合案例，驗證重疊處雙方均為未知，光柵交點符合兩筆半透明疊色。依 data-edge 隱藏整段後，逐像素比對只保留另一段與關節的結果。
- [ ] 1.5 在 `src/browser.ts` 套用材質排除矩形，將取樣擷取與排除判讀抽成可匯入的 `src/occlusion.ts` 函式。測試用 esbuild 將函式、Three.js 和 `src/materials.ts` 的 material 打包至 Playwright 頁面，以不同 partColor 的兩片不透明交叉平面在畫面上半部渲染真實 depth 與 part_id。確認上方交點判遮擋，下方背景未知；前片改為透明後交點未知。執行 `npm run build && node --test test/skeleton-occlusion.test.mjs test/render.test.mjs`，預期通過。

## 2. 本機驗收

- [ ] 2.1 在 README.md 說明選項組合、座標契約、略過或失敗條件與限制。使用內建人偶執行 `node dist/cli.js render wave-casual --svg-reference --hand-detail --skeleton-occlusion -o out/skeleton-occlusion`，核對可見實線、遮擋虛線與未知狀態與本次清單，依「骨段遮擋判讀審查表」記錄結果，不需要私人 VRM。
