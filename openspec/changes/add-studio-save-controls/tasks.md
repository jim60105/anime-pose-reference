# Tasks

## 1. 更新判斷

- [ ] 1.1 在 `src/studio/state.ts` 新增 `classify` 與 `overlaps`。新增 `test/studio-save-controls.test.mjs`，測試 `classify` 的每條規則與判斷順序，以及 `overlaps` 對一般骨骼、手勢預設變更與新增 IK 目標的結果。執行 `npm run build && node --test test/studio-save-controls.test.mjs`，全部通過。

## 2. 儲存與重拍

- [ ] 2.1 依「請求流程」加入重拍與儲存。以 `connectBackend()` 的瀏覽器旋轉關節並儲存，再執行 CLI `preview`，網頁與 `report.json` 的關節相差不超過 0.001 公尺。測試重拍標示、儲存後重拍失敗的訊息、內建姿勢連續儲存兩次只產生一份新檔。重跑 1.1 的命令，全部通過。
- [ ] 2.2 測試伺服器停止時儲存會保留調整，以相同連接埠重新啟動並在新分頁授權後可再次儲存。重跑 1.1 的命令，全部通過。

## 3. 衝突與切換

- [ ] 3.1 加入衝突與切換提示。測試有調整時改寫同一檔案後的載入與保留、保留後可儲存且採用雙方內容、攔截 SSE 時由 409 顯示相同提示、復原全部調整後提示消失並套用更新。重跑 1.1 的命令，全部通過。
- [ ] 3.2 測試 AI 改用另一份姿勢後，儲存只寫入原檔，選擇切換則清空調整並顯示新姿勢。重跑 1.1 的命令，全部通過。

## 4. 說明文件

- [ ] 4.1 更新 `README.md` 的儲存、重拍與衝突說明，移除「尚無法儲存」的註記，依「AI 協作說明」更新 `SKILL.md`。逐條照 README 操作一次，結果與說明相符。

## 5. 整合

- [ ] 5.1 執行 `npm test` 與 `npx openspec validate add-studio-save-controls --strict`，結束狀態皆為 0。
- [ ] 5.2 手動操作一次衝突與切換流程，依「人工檢視紀錄」填寫 `out/studio-review.md`，不提交本機產物。
