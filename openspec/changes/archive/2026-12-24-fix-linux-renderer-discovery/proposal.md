# Proposal

## Why

Fedora 45 已安裝可用的 Chromium，但 CLI 找不到 `/usr/bin/chromium-browser`，必須手動指定路徑。當主機同時安裝 32 位元與 64 位元的 Lavapipe 驅動程式時，CLI 只取第一份 Vulkan 驅動設定檔（ICD），可能略過可用的版本。

## What Changes

- 在現有瀏覽器搜尋順序末尾加入 `/usr/bin/chromium-browser`，保留 `ANIME_POSE_CHROMIUM` 的優先權。
- 在嘗試 Lavapipe 時，讓 Vulkan 載入器從所有已偵測到的 Lavapipe 設定檔中選用相容的驅動程式。
- 保留現有的後端順序和 `doctor` 報告格式，補上混合架構與找不到瀏覽器時的驗收案例。

## Capabilities

### New Capabilities

無。

### Modified Capabilities

- `headless-runtime`：規範 Linux 上的 Chromium 路徑選擇及多份 Lavapipe 設定檔並存時的降級行為。

## Impact

`src/backend.ts` 是 CLI、常駐行程和姿勢庫預覽共用的啟動入口。調整範圍包括後端選擇、相關測試及 `README.md`、`HANDOFF.md` 的 Linux 操作說明。沿用現有相依套件、姿勢格式與控制圖格式，不需要私人模型。
