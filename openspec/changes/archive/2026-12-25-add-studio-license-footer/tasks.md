# Tasks

以下工作都能只靠專案內容自動驗證，不需要本機資產。

## 1. 頁尾與角標

- [x] 1.1 依 `design.md` 修改 `src/studio/index.html` 與 `src/studio/studio.css`。在 `test/studio-server.test.mjs` 新增瀏覽器測試：沒有執行紀錄時檢查頁尾文字、兩個 `href` 與授權連結的 `target`；有紀錄時以 1280×900 確認頁尾底部等於視窗高度、不與 `.layout` 重疊且整頁不捲動；以 390×800 確認頁尾在 `.layout` 之後，且沒有水平捲動。執行 `npm run build && node --test test/studio-server.test.mjs`，全部通過。
- [x] 1.2 依 `design.md` 的「GitHub 角標」修改相同的檔案。擴充 1.1 的測試，檢查角標的 `href`、`target` 與名稱，並在兩種視窗大小確認角標緊貼右上角，與姿勢資訊、連線狀態及工具列都不重疊。重跑 1.1 的命令，全部通過。
- [x] 1.3 在 `README.md` 的「授權」一節說明頁尾與角標的連結及角標圖樣的來源，並提醒修改後提供他人透過網路使用時，將連結改為修改版的原始碼位置。執行 `grep -n '角標' README.md`，確認說明存在。

## 2. 整合

- [x] 2.1 以 1280×900 與 390×800 擷取網頁畫面，確認頁尾與角標清楚可讀且配色符合介面。執行 `npm test`，結束狀態為 0。

## Workflow follow-up

- 執行 `npx openspec archive add-studio-license-footer`，再以 `npm run spec` 驗證主規格。
