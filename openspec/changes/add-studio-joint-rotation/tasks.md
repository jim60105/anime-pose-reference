# Tasks

## 1. 角度與狀態

- [ ] 1.1 在 `src/ik.ts` 新增 `nearestAngles`，在 `src/edits.ts` 新增 `editedAngles`。在 `test/ik.test.mjs` 以固定種子的隨機角度測試兩種 VRM 版本：四元數一致、可還原 Y 超過 90 度的原角度、跨越正負 180 度時不跳動。另測左肘 `[0, -120, -4]` 經 `localRotation`、`localAngles`、`editedAngles` 後維持原值，啟用 `clamp` 時也不被截斷。執行 `npm run build && node --test test/ik.test.mjs`，全部通過。
- [ ] 1.2 新增 `src/studio/state.ts`。新增 `test/studio-editing.test.mjs`，測試復原、重做、新步驟清除重做，以及空歷程的復原不改變狀態。執行 `npm run build && node --test test/studio-editing.test.mjs`，全部通過。

## 2. 旋轉

- [ ] 2.1 依「旋轉」修改 `src/studio/viewport.ts`，並在 `src/studio/page.ts` 加入選取、角度、警告與變更清單。以 `connectBackend()` 的瀏覽器依標記座標點選並拖曳旋轉環，確認只有所選骨骼改變、姿勢檔位元組不變、只點擊時沒有變更、重疊標記的選取順序正確。以 VRM 0.x 測試模型重複一次旋轉。執行 1.2 的命令，全部通過。
- [ ] 2.2 測試左腕有 IK 目標且手肘彎曲超過 90 度的姿勢：按下左上臂旋轉環並開始旋轉時，左肘與左腕沒有跳動，未受旋轉影響的 `data-world` 相差不超過 0.001 公尺，變更清單含上下兩節與解除提示。以 `--clamp` 紀錄旋轉到超限時，`angles`、`edits` 與畫面都採用截斷值。重跑 1.2 的命令，全部通過。

## 3. 歷程與更新

- [ ] 3.1 加入復原、重做、放棄、快速鍵、離開確認與 `settle()`。測試調整期間改寫姿勢檔時畫面不變並出現 `pending`，復原後立即顯示新內容，沒有調整時直接套用，復原後對相同內容重新執行 `preview` 仍可重做，拖曳中收到的更新在放開後才處理。重跑 1.2 的命令，全部通過。
- [ ] 3.2 更新 `README.md` 的操作說明，註明此階段尚無法儲存，並更新 `AGENTS.md`。逐條照 README 操作一次，結果與說明相符。

## 4. 整合

- [ ] 4.1 執行 `npm test` 與 `npx openspec validate add-studio-joint-rotation --strict`，結束狀態皆為 0。
- [ ] 4.2 以內建人偶與一個本機 VRM 手動操作，依「人工檢視紀錄」填寫 `out/studio-review.md`，不提交本機產物。
