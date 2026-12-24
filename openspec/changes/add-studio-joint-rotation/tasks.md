# Tasks

## 1. 計算與狀態

- [ ] 1.1 在 `src/ik.ts` 新增 `nearestAngles`。在 `test/ik.test.mjs` 以固定種子的隨機角度測試兩種 VRM 版本：四元數一致、可還原 Y 超過 90 度的原角度、跨越正負 180 度時不跳動。執行 `npm run build && node --test test/ik.test.mjs`，全部通過。
- [ ] 1.2 新增 `src/studio/state.ts`。新增 `test/studio-editing.test.mjs`，測試復原、重做、新步驟清除重做、`classify` 的每條規則，以及 `overlaps` 對一般骨骼、手勢預設變更與新增 IK 目標的結果。執行 `npm run build && node --test test/studio-editing.test.mjs`，全部通過。

## 2. 旋轉

- [ ] 2.1 依「旋轉」修改 `src/studio/viewport.ts` 與 `src/studio/page.ts`，加入選取、旋轉控制、角度、警告與變更清單。在 `test/studio-editing.test.mjs` 以 `connectBackend()` 的瀏覽器依標記座標點選並拖曳旋轉環，確認只有所選骨骼改變、姿勢檔位元組不變、左腕有目標時按下左上臂旋轉環的前後 `data-world` 相差不超過 0.001 公尺、`--clamp` 紀錄會顯示截斷後角度。執行 1.2 的命令，全部通過。

## 3. 儲存與衝突

- [ ] 3.1 加入復原、重做、放棄、重拍、儲存、離開確認與快速鍵。測試儲存後執行 CLI `preview`，網頁與 `report.json` 的關節相差不超過 0.001 公尺，重拍標示正確，伺服器停止時保留調整。執行 1.2 的命令，全部通過。
- [ ] 3.2 加入衝突與切換提示。測試有調整時改寫同一檔案後的載入與保留、保留後可儲存、改用另一份姿勢後仍可存回原檔、儲存請求收到 409 時顯示相同提示、沒有調整時直接套用。執行 1.2 的命令，全部通過。
- [ ] 3.3 更新 `README.md` 的操作說明與 `AGENTS.md`，依「AI 協作說明」更新 `SKILL.md`。逐條照 README 操作一次，結果與說明相符。

## 4. 整合

- [ ] 4.1 執行 `npm test` 與 `npx openspec validate add-studio-joint-rotation --strict`，結束狀態皆為 0。
- [ ] 4.2 以內建人偶與一個本機 VRM 手動操作，依「人工檢視紀錄」填寫 `out/studio-review.md`，不提交本機產物。
