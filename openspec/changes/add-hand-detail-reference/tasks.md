## 1. 自動驗證

- [x] 1.1 在 `src/reference.ts` 新增 handRect 與手部座標轉換。以四邊裁切、小數極值、腕點缺失、只有估算點、重合指根與超大矩形測試裁切公式和三種略過原因。 將案例放在 `test/hand-detail-reference.test.mjs`，執行 `npm run build && node --test test/hand-detail-reference.test.mjs`，預期通過。
- [x] 1.2 依 design.md 修改 `src/backend.ts` 的 Job 與輸出傳遞、`src/browser.ts` 的 renderPose 及 `src/cli.ts` 的 render 選項與寫檔。核對 `--hand-detail` 的失敗條件與 files 清單。
- [x] 1.3 在 `test/render.test.mjs` 測試單開與合用全圖選項、鏡像左右手及缺單側資料的輸出清單。逐像素比對放大圖與來源矩形，解析 SVG，將腕、指尖與線端逆映射至全圖，誤差須在 0.01 像素內。 比對開關前後六張原圖像素與關節 JSON，驗證 preview 拒絕新選項且正常預覽只寫原兩檔。執行 `npm run build && node --test test/hand-detail-reference.test.mjs test/render.test.mjs`，預期通過。

- [x] 1.4 在同一測試以內建 wave-casual 的首輪 joints 產生單側裁切輸入。相機沿世界 +Z 側朝左腕與左食指根的中點看，距離 2 公尺，正方形視野。將焦距設為讓目標平面半寬等於腕至指根距離的兩倍（35 mm 底片）。確認右腕出框，右側 skippedHands 為 missing-wrist，新的輸出目錄中只有左側手圖配對。重跑 `node --test test/render.test.mjs`。

## 2. 本機驗收

- [x] 2.1 在 README.md 說明選項組合、座標契約、略過或失敗條件與限制。使用內建人偶執行 `node dist/cli.js render wave-casual --hand-detail --svg-reference -o out/hand-detail-reference`，核對hand-left.png、hand-left.svg、hand-right.png、hand-right.svg與本次清單，依「手部放大圖與可逆座標審查表」記錄結果，不需要私人 VRM。

### 手部放大圖與可逆座標審查表

內建人偶的 `wave-casual` 輸出目錄與 `files` 相符，含兩側 PNG 與 SVG 配對，`skippedHands` 為 `{}`。將同側 SVG 疊上 PNG 後，角色右手五指張開，左手側向下垂，部分指節重疊。兩側腕點與指尖均在圖內。

將 SVG 縮至 25%，依原圖座標放回 `color.png`。左手原點為 `(517, 532)`，範圍為 25 × 98 像素。右手原點為 `(105, 171)`，範圍為 81 × 88 像素。指尖描線對齊畫面左上方舉起的右手及右下方垂放的左手，未見左右互換或邊界截斷。
