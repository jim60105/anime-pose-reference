# headless-runtime Specification

## Purpose

在無 X11 的 Linux 主機上載入 VRM 並重用 Chromium，讓呼叫端能辨識實際 WebGL2 驅動及降級原因。

## Requirements

### Requirement: 可觀測的 Linux 無頭後端
系統 SHALL 使用 Playwright Chromium WebGL2 並以 doctor 回報 Vulkan ICD、可見裝置與實際渲染器。

#### Scenario: 純 CPU
- **WHEN** 無可用 GPU
- **THEN** 優先嘗試 Mesa，再嘗試 SwiftShader，全部失敗則明確報錯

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
