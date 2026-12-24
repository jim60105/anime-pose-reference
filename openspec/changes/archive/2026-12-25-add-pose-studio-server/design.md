# Design

## Context

`add-pose-run-records` 提供 `src/runs.ts` 的 `listRuns`、`readRunImage`、`RunRecord`，以及 `src/pose.ts` 的 `readSource`。目前沒有 HTTP 伺服器，`src/worker.ts` 只提供 Unix socket。`tsconfig.json` 編譯 `src/**/*.ts`，`esbuild` 另行打包瀏覽器程式。

## Goals / Non-Goals

**Goals:** 可用的唯讀網頁、可供測試在同一行程啟動的伺服器、後續變更共用的狀態格式。

**Non-Goals:** 不載入 VRM 或 3D 函式庫，不提供 `POST`，不寫入姿勢檔，不內建 TLS，不支援多使用者帳號。

## Decisions

### 啟動介面

`src/studio/server.ts` 匯出：

```ts
export type Studio = { host: string; port: number; urls: string[]; close(): Promise<void> };
export function startStudio(options: { host: string; port: number }): Promise<Studio>;
```

`src/cli.ts` 的 `studio` 動作驗證 `--port` 為 0 到 65535 的整數，再以動態匯入載入 `startStudio`，將 `{ host, port, urls }` 印成一筆 JSON。`SIGINT`、`SIGTERM` 觸發 `close()`，它停止計時器、結束 SSE、呼叫 `server.closeAllConnections()` 並等待關閉。監聽失敗時 Promise 拒絕，由既有 `cli.parseAsync().catch` 處理。

`urls` 規則：`0.0.0.0` 或 `::` 列出 `127.0.0.1` 與 `networkInterfaces()` 中非 internal 的 IPv4，其他值只列該主機，IPv6 字面值加方括號。host 不是 `127.0.0.1`、`localhost`、`::1` 時，在 stderr 警告連線未加密，建議只在可信網路使用或改走 SSH 通道。

### 路由與授權

| 路徑 | 回應 |
| --- | --- |
| `GET /` | `dist/web/index.html` |
| `GET /page.js`、`GET /studio.css` | `dist/web/` 的同名檔案 |
| `GET /events` | SSE，事件名稱 `state`，資料為 `StudioState` |
| `GET /runs/:id/image` | `image/png` |

靜態檔使用固定對照表，不由網址組出路徑。其餘路徑回傳 404，其他方法回傳 405。先檢查授權，再判斷路徑。

- 權杖為 `randomBytes(32).toString('base64url')`。比較時先各自取 SHA-256，再用 `timingSafeEqual`。
- cookie 名稱為 `pose_studio_<port>`，因為 cookie 不區分連接埠，屬性為 `HttpOnly; SameSite=Strict; Path=/`。
- `GET /?token=…` 權杖正確時，直接回傳 200 的網頁並設定 cookie，不使用重新導向。從其他網站點開連結時，重新導向後的請求仍屬跨站，不會帶上 Strict cookie。網頁載入後以 `history.replaceState` 移除網址中的權杖。
- 所有回應加上 `X-Content-Type-Options: nosniff`、`Referrer-Policy: no-referrer`、`Cache-Control: no-store`，以及以下 CSP。`blob:` 供後續變更載入 VRM 貼圖：

```text
default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self' blob: data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'
```

### 狀態格式

```ts
export type PublicRun = Pick<RunRecord, 'id' | 'createdAt' | 'source' | 'mode' | 'poseId' | 'image'>;
export type Current = {
  runId: string;
  poseId: string;
  path: string;
  version: string; // file on disk now
  sheet: { runId: string; version: string } | null; // newest four-view sheet
  model: string; // basename only
};
export type StudioState = {
  instance: string; // random ID chosen at server startup
  revision: number;
  runs: PublicRun[]; // newest first
  current: Current | null;
  error: string | null;
};
```

型別放在 `src/studio/protocol.ts`，只含型別，供伺服器與網頁共用。

- 有 SSE 用戶端時，每 500 ms 呼叫一次 `refresh()`，最後一個用戶端離開即停止。不使用 `fs.watch`，因為原子改名與繼承鏈會讓監看對象持續改變。
- `refresh()` 取 `listRuns()[0]`，以 `readSource(run.poseFile)` 取得目前姿勢。除了 `revision` 以外的內容改變時，`revision` 加一並廣播。新連線立即收到目前狀態。
- `sheet` 取 `poseFile` 與 `model` 都和最新紀錄相同、`mode` 為 `preview` 且 `image` 不為 `null` 的最新一筆，沒有時為 `null`。`render` 只存彩圖，不能取代四視圖。
- 姿勢檔讀取失敗時設定 `error`。若最新紀錄與上一個有效 `current` 的 `path` 相同，保留 `current`，否則設為 `null`。
- 每 15 秒送出一行 SSE 註解維持連線。
- `instance` 相同時，網頁忽略 `revision` 小於已接收值的狀態。`instance` 不同時重設已接收值，因為伺服器重新啟動後會從頭計數。
- `EventSource` 收到 401 後不會自行重連。網頁在 `readyState` 為 `CLOSED` 時每三秒重新建立連線，並提示使用者在新分頁開啟終端機顯示的新網址。兩個分頁共用同一連接埠的 cookie，授權後原分頁即可恢復，不需重新整理。

### 網頁

`index.html` 使用正體中文語意標記，`page.ts` 只用 DOM API，以 `textContent` 寫入姿勢 ID 與路徑，不使用 `innerHTML`。版面左側保留 `<main id="viewport">` 給後續的 3D 畫面，本變更先放目前圖片。右側放歷次紀錄。

- 色彩沿用 `src/sheet.ts`：深藍文字 `#182938`、底色 `#e6ebeb`、強調 `#168d93`、左側 `#23a6ae`、右側 `#fa724b`。
- 寬度小於 800 px 時改為上下排列。放大使用原生 `<dialog>` 的 `showModal()`。
- `source` 為 `cli` 時顯示「AI 拍攝」，為 `studio` 時顯示「你重拍」。`sheet` 不為 `null` 且 `version !== sheet.version` 時顯示「姿勢已更新，四視圖尚未重拍」。`sheet` 為 `null` 時顯示「尚無四視圖」。
- 供測試使用的標記：`data-testid` 為 `pose-id`、`pose-path`、`sheet`、`stale`、`error`、`empty`、`run`。
- SSE 斷線時顯示「連線中斷，重新連線中」。

`package.json` 的 `build` 在現有 `esbuild` 後加入以下步驟，已在暫存目錄確認會產生三個檔案：

```sh
esbuild src/studio/page.ts src/studio/index.html src/studio/studio.css --bundle --platform=browser --loader:.html=copy --outdir=dist/web
```

### 人工檢視紀錄

在 `out/studio-review.md` 記錄桌面與 390 px 寬畫面的可讀性、長路徑換行、鍵盤操作與文字語氣。不以畫面快照或文案比對作為測試門檻。

## Risks / Trade-offs

- [HTTP 未加密，同網段可能竊聽權杖] → 預設只限本機，對外開放時警告並記載 SSH 通道。
- [權杖留在終端機紀錄] → 每次啟動都更換。
- [每 500 ms 讀檔] → 只有連線時才執行，資料量上限為 40 筆小型 JSON 與一條繼承鏈。
