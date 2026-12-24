## 1. 自動驗證

- [x] 1.1 修改 `src/projection.ts` 的 project，抽出 `src/reference.ts` 的 buildGeometry 與 serializeReference。以缺指、替代頸點、估算指尖及畫外腕測試不跨接、共用腕 ID 與估算標記。 將案例放在 `test/svg-pose-reference.test.mjs`，執行 `npm run build && node --test test/svg-pose-reference.test.mjs`，預期通過。
- [x] 1.2 依 design.md 修改 `src/backend.ts` 的 Job 與輸出傳遞、`src/browser.ts` 的 renderPose 及 `src/cli.ts` 的 render 選項與寫檔。核對 `--svg-reference` 的失敗條件與 files 清單。
- [x] 1.3 在 `test/render.test.mjs` 沿用小尺寸 worker，建立 640 × 384、滾轉 23 度的姿勢及其 mirror。以 Playwright DOMParser 取得各具名圓心與端點，比對 keypoints.json 至 0.01 像素；在 Chromium 重新疊合 SVG 和 color.png，以 pngjs 比對合成結果與無筆畫背景。檢查重疊處關節蓋住線段。 比對開關前後六張原圖像素與關節 JSON，驗證 preview 拒絕新選項且正常預覽只寫原兩檔。執行 `npm run build && node --test test/svg-pose-reference.test.mjs test/render.test.mjs`，預期通過。

- [x] 1.4 在同一渲染測試用 `joints` 的非對稱腕點獨立計算預期像素。由 position、target 與世界上方向求相機正交基底，套用局部滾轉與焦距（Three.js 預設底片寬 35 mm，橫幅），不呼叫 project。核對原姿勢及鏡像的同名解剖側與圓心，誤差至多 0.01 像素。重跑 `node --test test/render.test.mjs`。

## 2. 本機驗收

- [x] 2.1 在 README.md 說明選項組合、座標契約、略過或失敗條件與限制。使用內建人偶執行 `node dist/cli.js render wave-casual --svg-reference -o out/svg-pose-reference`，核對skeleton-overlay.png、skeleton.svg與本次清單，依「彩圖與可編輯的骨架圖層審查表」記錄結果，不需要私人 VRM。

### 彩圖與可編輯的骨架圖層審查結果

內建人偶 `wave-casual` 的輸出清單包含原有七個檔案、`skeleton.svg` 和 `skeleton-overlay.png`。在 Chromium 將 SVG 疊到原尺寸彩圖後隱藏 `joints`，深藍骨段仍對準畫面左側舉起的右腕與右側下垂的左腕。顯示關節時，橘紅腕點覆蓋線端，兩側都能與淺色背景區分。
