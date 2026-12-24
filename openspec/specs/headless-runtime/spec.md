# headless-runtime Specification

## Purpose

在無 X11 的 Linux 主機上載入 VRM 並重用 Chromium，讓呼叫端能辨識實際 WebGL2 驅動及降級原因。

## Requirements

### Requirement: 可觀測的 Linux 無頭後端
系統 SHALL 使用 Playwright Chromium WebGL2 並以 doctor 回報 Vulkan ICD、可見裝置與實際渲染器。嘗試 Lavapipe 時，系統 SHALL 允許使用任一已偵測到且相容的 Lavapipe 設定檔，不受檔案排列順序影響。

#### Scenario: 純 CPU
- **WHEN** 無可用 GPU
- **THEN** 優先嘗試 Mesa，再嘗試 SwiftShader，全部失敗則明確報錯

#### Scenario: 實體顯示卡可用
- **WHEN** 未指定 Vulkan 驅動程式，實體顯示卡可透過 Vulkan 建立 WebGL2，且主機也有 Lavapipe
- **THEN** `doctor` 回報 `backend` 為 `vulkan`，`renderer` 顯示實際顯示卡，`errors` 為空陣列

#### Scenario: 多種架構的 Lavapipe 並存
- **WHEN** 首輪 Vulkan 啟動失敗，主機同時提供 32 位元和 64 位元的 Lavapipe 設定檔，只有後者能讓 Chromium 建立 WebGL2
- **THEN** 無論何者排在前面，`doctor` 都回報 `backend` 為 `lavapipe`，`renderer` 顯示 Mesa 軟體渲染器，`errors` 保留首輪失敗原因

#### Scenario: 沒有可用的 Lavapipe
- **WHEN** 首輪 Vulkan 失敗且所有已偵測到的 Lavapipe 驅動程式都無法建立 WebGL2
- **THEN** 系統接著嘗試 EGL，若仍失敗再嘗試 SwiftShader；成功時回報先前的失敗原因，全部失敗時以非零狀態退出並列出各次錯誤

### Requirement: 可複用的無狀態渲染
系統 SHALL 提供常駐模式，隔離每次的模型與姿勢，閒置自動退出。

#### Scenario: 連續請求
- **WHEN** 先揮手再站立
- **THEN** 兩次共用瀏覽器，站立姿勢不殘留揮手的關節角度

### Requirement: VRM 變換
系統 SHALL 使用 three-vrm 正規化骨骼，統一 +Z 朝前、+Y 朝上，更新蒙皮後計算邊界。

#### Scenario: 自動貼地
- **WHEN** 以 auto 載入坐姿
- **THEN** 最低變形頂點的世界 Y 為零，容差 0.0001 公尺

### Requirement: Linux 瀏覽器路徑選擇
系統 SHALL 在啟動新瀏覽器時優先使用非空的 `ANIME_POSE_CHROMIUM`。未指定時，依序選用 Playwright 預設路徑、`/usr/bin/chromium`、`/usr/bin/google-chrome`、`/usr/bin/chromium-browser` 中第一個存在的路徑。

#### Scenario: 系統僅安裝 Fedora 的 Chromium
- **WHEN** 未指定瀏覽器，只有 `/usr/bin/chromium-browser` 存在且可建立 WebGL2
- **THEN** `doctor` 成功，`executablePath` 為 `/usr/bin/chromium-browser`

#### Scenario: 多個安裝位置並存
- **WHEN** 未指定瀏覽器，Playwright 預設的 Chromium 和系統 Chromium 均可用
- **THEN** `doctor` 回報 Playwright 預設的執行檔路徑

#### Scenario: 明確指定路徑
- **WHEN** 設定 `ANIME_POSE_CHROMIUM` 且其他瀏覽器也可用
- **THEN** 系統使用指定的路徑；若該路徑不存在，指令以非零狀態退出並回報啟動錯誤，不改用其他瀏覽器

#### Scenario: 找不到瀏覽器
- **WHEN** 未指定瀏覽器且所有候選路徑均不存在
- **THEN** `doctor` 以非零狀態退出，並提示安裝 Chromium 或設定 `ANIME_POSE_CHROMIUM`
