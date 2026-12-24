# Design

## Context

依 `HANDOFF.md` 在 Fedora 45（x86_64）驗收，使用 Node.js 26.13.1、Chromium 158.0.8127.88 和 NVIDIA 驅動程式 620.73.04。未設定 `ANIME_POSE_CHROMIUM` 時，`doctor` 回報找不到 Chromium。指定 `/usr/bin/chromium-browser` 後，`npm test` 的 5 項測試與 3 份主規格均通過。`doctor` 回報 `/dev/dri/renderD128`，實際渲染器為 ANGLE Vulkan 1.4.357，顯示卡與 `nvidia-smi` 回報的 GeForce RTX 3060 相符，`errors` 為空。

在沒有常駐行程的環境下，將 `VK_DRIVER_FILES` 與 `VK_ICD_FILENAMES` 設為相同值，再執行 `node dist/cli.js doctor`。下表的檔名均位於 `/usr/share/vulkan/icd.d/`，多個完整路徑用冒號分隔。

| 指定的 Lavapipe 設定檔 | 修改前的觀察結果 |
| --- | --- |
| `lvp_icd.i686.json` | 所有後端都無法建立 WebGL2，包括自動選取第一份設定檔的 Lavapipe。 |
| `lvp_icd.x86_64.json` | 首次 Vulkan 嘗試成功，渲染器為 Mesa llvmpipe。 |
| 先列 i686 再列 x86_64 | 首次 Vulkan 嘗試成功，渲染器為 Mesa llvmpipe。 |

以 `npm run gallery -- models/studio.vrm` 檢查五組四視圖與報告。主視圖皆無裁切、缺骨或警告，最低頂點的世界 Y 均為 0 公尺。對 `wave-casual` 執行預覽和正式渲染，比較預設法線與 `--normal-y down` 的結果，只有 Y 軸建議反轉。這組對照僅驗證比較器。尚未指定私人 VRM、NormalBaeDetector 參考圖或有權使用的下游工作流程，`HANDOFF.md` 第 2 至 4 節的實際資產驗收仍待完成。

## Goals / Non-Goals

**Goals:** 讓使用者沿用現有指令，無須依 Linux 發行版手動挑選瀏覽器或依檔名順序排除不相容的驅動程式。

**Non-Goals:** 不改變模型載入、渲染內容或常駐行程的生命週期。不新增自動下載、下游生圖、IK 或 MCP 整合。

## Decisions

1. 在 `connectBackend` 共用的固定路徑清單末尾加入 Fedora 的路徑。保留明確指定的路徑與現有安裝位置的優先順序。若改為搜尋 `PATH`，工作目錄或使用者環境可能改變瀏覽器來源。
2. 將已偵測到的 Lavapipe 設定檔完整路徑用 Linux 路徑分隔符號串接，只在 Lavapipe 子行程同時指定兩個 Vulkan 環境變數。由載入器判斷架構相容性，避免依發行版檔名推測位元數，也省去逐份啟動 Chromium 的成本。首輪 Vulkan 仍沿用呼叫端環境。
3. 沿用 WebGL2 探測結果判斷啟動是否成功。`backend` 表示成功的嘗試，`renderer` 表示實際驅動程式。指定 Mesa 時，第一輪 `vulkan` 也能回報 `llvmpipe`，驗收時須核對兩個欄位。

## Risks / Trade-offs

- 舊版 Vulkan 載入器可能無法使用設定檔清單。保留失敗紀錄，依序嘗試 EGL 和 SwiftShader，並在本機以混合架構的設定檔驗收。
- 常駐行程會沿用啟動時的環境。切換設定前先關閉該行程，或使用獨立的 `TMPDIR`，避免誤判探測結果。
