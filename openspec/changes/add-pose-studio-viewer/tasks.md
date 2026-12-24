# Tasks

## 1. 共用擺姿模組

- [x] 1.1 修改程式前，先執行 `npm run build`，再以 `wave-casual`、`seated` 和含左腕 IK 目標的暫存姿勢各跑兩次 `render --svg-reference --hand-detail --skeleton-occlusion`，輸出到 `out/stage-before-1`、`out/stage-before-2`。以 `diff -r` 確認兩次結果相同，作為可重現的基準。
- [x] 1.2 依 `design.md` 新增 `src/stage.ts`，並讓 `src/browser.ts` 改用 `loadAvatar` 與 `poseAvatar`。重新建置後以相同參數輸出到 `out/stage-after`，`diff -r out/stage-before-1 out/stage-after` 無差異。執行 `node --test test/render.test.mjs test/ik.test.mjs`，全部通過。

## 2. 伺服器資料

- [ ] 2.1 擴充 `src/studio/protocol.ts` 的 `Current` 與 `refresh()`，新增 `GET /runs/:id/model`。在 `test/studio-server.test.mjs` 測試模型位元組相同、未授權 401、未知 ID 404、模型移除後回傳 404，此時改寫姿勢檔仍會更新 `version` 且 `modelKey` 為 `null`，狀態不含模型目錄，以及自訂限制與 `clamp` 正確傳遞。執行 `npm run build && node --test test/studio-server.test.mjs`，全部通過。

## 3. 3D 畫面

- [ ] 3.1 依「VRM 0.x 測試模型」新增 `test/vrm0-fixture.mjs`。新增 `src/studio/viewport.ts` 並接入 `src/studio/page.ts`。新增 `test/studio-viewer.test.mjs`，以 `connectBackend()` 的瀏覽器開啟網頁，讀取 `data-world` 與 CLI `report.json` 比較，誤差不超過 0.001 公尺。姿勢涵蓋繼承、手勢、IK 與 `hipsOffset`，兩種 VRM 版本各測一次，並測試揮手改回站姿、手指切換、移動視角後 `data-world` 不變而投影位置改變。執行 `npm run build && node --test test/studio-viewer.test.mjs`，全部通過。
- [ ] 3.2 在同一測試檔加入模型移除時的錯誤訊息，以及延遲舊模型回應後切換新模型的情形，確認最後顯示新模型且四視圖仍可用。重跑 3.1 的命令，全部通過。
- [ ] 3.3 更新 `README.md` 的網頁說明與 `AGENTS.md` 的 `src/stage.ts` 職責，註明無頭渲染與網頁都必須經由它擺姿。

## 4. 整合

- [ ] 4.1 執行 `npm test` 與 `npx openspec validate add-pose-studio-viewer --strict`，結束狀態皆為 0。
- [ ] 4.2 以內建人偶與一個本機 VRM 手動檢視，依「人工檢視紀錄」填寫 `out/studio-review.md`，不提交本機產物。
