# Proposal

## Why

專案改採 AGPL-3.0 授權，但 `studio` 網頁沒有任何授權資訊，也沒有前往原始碼的途徑。`studio` 可用 `--host` 開放給其他裝置使用，AGPL 第 13 條要求修改後的版本向透過網路互動的使用者提供原始碼，因此網頁本身應標示授權並連到專案。

## What Changes

- 網頁底部新增頁尾，內容為「AGPL-3.0 Licensed / Copyright © 2026 Jim Chen Jim@ChenJ.im」。
- 「AGPL-3.0 Licensed」連到 GitHub 儲存庫的 `LICENSE` 頁面，使用者可從該頁進入原始碼。
- 電子郵件地址使用 `mailto:` 連結。
- 網頁右上角新增 GitHub 角標，連到專案的 GitHub 首頁。

## Capabilities

### New Capabilities
- 無。

### Modified Capabilities
- `pose-studio`：新增頁尾授權標示與 GitHub 角標的需求。

## Impact

修改 `src/studio/index.html`、`src/studio/studio.css`、`test/studio-server.test.mjs` 與 `README.md`。伺服器路由、內容安全政策、姿勢格式與相依套件不變。
