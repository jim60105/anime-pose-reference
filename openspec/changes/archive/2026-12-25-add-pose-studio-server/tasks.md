# Tasks

## 1. 伺服器

- [x] 1.1 修改 `package.json` 的 `build`，並建立可載入 `page.js` 與 `studio.css` 的最小 `index.html`、`page.ts`、`studio.css`，確認 `npm run build` 在 `dist/web/` 產生三個檔案。新增 `src/studio/protocol.ts` 與 `src/studio/server.ts`，依 `design.md` 完成啟動介面、授權、固定路由、標頭與 `close()`。新增 `test/studio-server.test.mjs`，以 `startStudio({ host: '127.0.0.1', port: 0 })` 和暫存的 `ANIME_POSE_STUDIO_DIR` 測試：有效權杖回傳 200 與 cookie，缺少或錯誤權杖時 `/`、`/events`、`/runs/x/image` 都回傳 401，未知 ID 與編碼後的 `../` 回傳 404，`POST /` 回傳 405，有 SSE 連線時 `close()` 仍會完成。執行 `npm run build && node --test test/studio-server.test.mjs`，全部通過。
- [x] 1.2 實作 `refresh()` 與 SSE。以 `newRun` 與 `recordRun` 建立紀錄，測試初始狀態、`preview` 後接 `render` 時 `sheet` 仍指向四視圖、只有 `render` 時 `sheet` 為 `null`、切換姿勢、父姿勢改變、無效 JSON 後恢復、切換到無效檔案時 `current` 為 `null`、`revision` 遞增，兩秒內收到更新。重跑 1.1 的命令，全部通過。

## 2. 指令

- [x] 2.1 在 `src/cli.ts` 新增 `studio` 動作。測試以子行程啟動 `--port 0`，解析 stdout 的單一 JSON 並取得網頁，SIGTERM 後結束狀態為 0。另測 `--port 70000` 與已占用的埠以非零狀態結束，`--host 0.0.0.0` 的 `urls` 含 `127.0.0.1` 且 stderr 有警告。重跑 1.1 的命令，全部通過。
- [x] 2.2 在 `README.md` 新增「在瀏覽器查看姿勢」，說明啟動、權杖、`--host` 風險與 `ssh -L 4178:127.0.0.1:4178 主機`。在 `AGENTS.md` 架構段落加入 `src/studio/`。照文件啟動一次，確認輸出的網址可開啟。

## 3. 網頁

- [x] 3.1 依「網頁」完成 `index.html`、`studio.css`、`page.ts`。在 `test/studio-server.test.mjs` 以 `connectBackend()` 的 `backend.browser.newPage()` 開啟網頁，依 `data-testid` 測試等待狀態、切換姿勢、過期標示、錯誤恢復、選取舊紀錄後返回最新，以及對話框的 Esc 與焦點恢復，並確認網址已移除權杖。另關閉伺服器後以同一連接埠重新啟動，在同一瀏覽器環境的新分頁開啟新網址，確認原分頁恢復並接受較小的 `revision`。執行 `npm run build && node --test test/studio-server.test.mjs`，全部通過。

## 4. 整合

- [x] 4.1 執行 `npm test` 與 `npx openspec validate add-pose-studio-server --strict`，結束狀態皆為 0。
- [x] 4.2 啟動 `node dist/cli.js studio`，另執行 `node dist/cli.js preview wave-casual --out out/check`，以桌面與 390 px 寬的瀏覽器檢視，將結果寫入 `out/studio-review.md`。
