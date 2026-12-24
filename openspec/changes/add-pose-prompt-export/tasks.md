# Tasks

## 1. 姿勢判讀與自動測試

- [ ] 1.1 在 `src/prompt.ts` 實作頭向換算及指骨夾角判讀。在 `test/prompt.test.mjs` 以兩種 VRM 版本套用後的四元數、傾斜父骨及預設手形相同但靜止指骨不同的合成資料，確認相對頸部俯仰一致且手形依實際關節改變。執行 `npm run build && node --test test/prompt.test.mjs test/pose.test.mjs`，預期通過。
- [ ] 1.2 依 design.md 在 `src/prompt.ts` 實作語意判讀與英文組句。在 `test/prompt.test.mjs` 用合成關節、正背面及滾轉相機測試投影側別、中心與畫外省略、肘膝角度、頭部俯仰、腳距、缺骨與指骨覆寫。執行 `npm run build && node --test test/prompt.test.mjs`，驗證語意及門檻，不比對整句。

## 2. 正式渲染與自動驗收

- [ ] 2.1 依 design.md 修改 `src/backend.ts`、`src/browser.ts` 與 `src/cli.ts`。在 `test/render.test.mjs` 沿用小尺寸 worker，建立自訂父子 JSON 及鏡像，檢查手側、變更說明後文字不變、檔案清單與重複輸出。比對開關前後原圖像素及關節資料，測試循環繼承與預覽拒絕旗標。執行 `npm run build && node --test test/render.test.mjs`，預期全部通過。
- [ ] 2.2 在 README.md 說明選項、模型需求與判讀限制。執行 `node dist/cli.js render wave-casual --prompt -o out/wave`，確認 JSON 列出可讀的 `out/wave/prompt.txt`（清單採檔名）。

## 3. 本機人工驗收

- [ ] 3.1 使用內建人偶執行 `node dist/cli.js mirror wave-casual -o out/mirror.json` 及 `node dist/cli.js render out/mirror.json --prompt -o out/mirror`。依「提示詞審查表」對照兩組彩圖與文字，記錄判讀結果，不需要私人模型。
