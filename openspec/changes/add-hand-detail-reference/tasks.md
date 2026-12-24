## 1. 自動驗證

- [ ] 1.1 在 `src/reference.ts` 新增 handRect 與手部座標轉換。以四邊裁切、小數極值、腕點缺失、只有估算點、重合指根與超大矩形測試裁切公式和三種略過原因。 將案例放在 `test/hand-detail-reference.test.mjs`，執行 `npm run build && node --test test/hand-detail-reference.test.mjs`，預期通過。
- [ ] 1.2 依 design.md 修改 `src/backend.ts` 的 Job 與輸出傳遞、`src/browser.ts` 的 renderPose 及 `src/cli.ts` 的 render 選項與寫檔。核對 `--hand-detail` 的失敗條件與 files 清單。
- [ ] 1.3 在 `test/render.test.mjs` 測試單開與合用全圖選項、鏡像左右手及缺單側資料的輸出清單。逐像素比對放大圖與來源矩形，解析 SVG，將腕、指尖與線端逆映射至全圖，誤差須在 0.01 像素內。 比對開關前後六張原圖像素與關節 JSON，驗證 preview 拒絕新選項且正常預覽只寫原兩檔。執行 `npm run build && node --test test/hand-detail-reference.test.mjs test/render.test.mjs`，預期通過。

## 2. 本機驗收

- [ ] 2.1 在 README.md 說明選項組合、座標契約、略過或失敗條件與限制。使用內建人偶執行 `node dist/cli.js render wave-casual --hand-detail --svg-reference -o out/hand-detail-reference`，核對hand-left.png、hand-left.svg、hand-right.png、hand-right.svg與本次清單，依「手部放大圖與可逆座標審查表」記錄結果，不需要私人 VRM。
