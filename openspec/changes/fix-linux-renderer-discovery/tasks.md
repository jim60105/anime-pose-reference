# Tasks

## 1. Chromium 路徑選擇與自動測試

- [ ] 1.1 在共用的瀏覽器搜尋清單末尾加入 `/usr/bin/chromium-browser`。以隔離測試驗證僅有 Fedora 路徑、多個安裝位置並存及明確指定路徑時的選擇結果。
- [ ] 1.2 測試指定路徑不存在及所有候選路徑都不存在的情況，確認指令以非零狀態退出，前者不改用其他瀏覽器，後者提供安裝與設定提示。
- [ ] 1.3 在 `README.md` 說明搜尋順序和手動指定方式，依文件執行 `doctor` 並核對 `executablePath`。

## 2. Lavapipe 選擇與自動測試

- [ ] 2.1 讓 Lavapipe 子行程取得全部 Lavapipe 設定檔。以兩種排列順序測試混合架構清單，另測單一設定檔及沒有設定檔的情況，確認不混入其他驅動程式且不改動呼叫端環境。
- [ ] 2.2 測試首輪 Vulkan 成功及失敗後的選擇順序。驗證 Lavapipe 可用時保留首輪錯誤，不可用時依序嘗試 EGL 和 SwiftShader，全部失敗時列出各次錯誤。
- [ ] 2.3 更新 `HANDOFF.md` 的驅動驗收步驟，說明如何隔離常駐行程及判讀 `backend` 和 `renderer`，並依下節的本機案例核對結果。

## 3. 整合測試與本機驗收

- [ ] 3.1 執行 `npm test`，確認既有渲染測試、新增的路徑與降級測試及 OpenSpec 嚴格驗證均通過。
- [ ] 3.2 在僅有 `/usr/bin/chromium-browser` 的 Fedora 主機上，取消瀏覽器及 Vulkan 路徑設定，以獨立的 `TMPDIR` 執行 `node dist/cli.js doctor`。確認使用系統 Chromium，渲染器與實體顯示卡相符且 `errors` 為空陣列。
- [ ] 3.3 在同時安裝兩種架構的 x86_64 主機上，將兩個 Vulkan 環境變數都指向 `lvp_icd.i686.json` 的完整路徑，讓首輪 Vulkan 失敗。以新的 `TMPDIR` 執行 `doctor`，確認後端為 `lavapipe`、渲染器為 Mesa llvmpipe，並保留首輪錯誤。

## Workflow follow-up

- 驗證變更後依專案規範歸檔，再執行 `npm run spec` 檢查主規格。
