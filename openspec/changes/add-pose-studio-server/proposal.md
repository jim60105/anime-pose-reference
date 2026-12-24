# Proposal

## Why

使用者目前得自己開啟輸出檔，才能看到 AI 拍出的四視圖。提供一個可從瀏覽器開啟的網頁，自動跟隨 AI 最近一次出圖，也為後續的 3D 檢視與手動調整建立伺服器。

## What Changes

- 新增 `studio` 指令，預設只在 `127.0.0.1:4178` 提供網頁，可用 `--host`、`--port` 變更。
- 每次啟動產生存取權杖，未授權的請求一律拒絕。
- 網頁即時顯示目前姿勢、最近一次四視圖與歷次紀錄，並標示四視圖是否已過期。
- 版面、文字與窄螢幕操作由人工依 `design.md` 的「人工檢視紀錄」審查。

## Batch: pose-studio

depends-on: add-pose-run-records

- 衝突：與 `add-pose-run-records` 都會修改 `src/cli.ts`。後續五項都會修改本變更建立的 `src/studio/`，須依序實作。

## Capabilities

### New Capabilities
- `pose-studio`：讓使用者從瀏覽器查看並調整 AI 正在操作的姿勢。

### Modified Capabilities
- 無。

## Impact

新增 `src/studio/server.ts`、`src/studio/page.ts`、`src/studio/index.html`、`src/studio/studio.css`、`test/studio-server.test.mjs`，修改 `src/cli.ts`、`package.json` 的 `build`、`README.md`、`AGENTS.md`。伺服器使用 Node.js 內建模組，不新增套件。
