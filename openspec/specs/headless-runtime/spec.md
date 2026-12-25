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
系統 SHALL 提供常駐模式，隔離每次的模型與姿勢，並在閒置時自動退出。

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

### Requirement: 兩節肢體求解

`preview` 與 `render` SHALL 先套用 FK，再依正規化骨骼實測長度解析求解各目標，只改同側上臂與前臂或大腿與小腿的局部旋轉，最後才貼地。

#### Scenario: 轉身叉腰並抬腳

- **WHEN** 原始鏈與正規化鏈位置一致且無模型約束改寫，髖部繞 Y 旋轉後，雙腕與左踝指定可達且不共線的目標，未要求截斷
- **THEN** 以求解前正規化參照骨原點加上隨骨旋轉的偏移，再加本次場景貼地位移為目標，最終 Hand 或 Foot 原點距目標不超過 0.0001 公尺，肘或膝朝旋轉後方向在目標軸垂面上的投影彎曲，調換目標順序不影響結果

#### Scenario: 模型約束改寫關節

- **WHEN** 正規化鏈可達，但模型更新改變原始鏈末端位置
- **THEN** 保留幾何可達判定，以更新與貼地後的原始關節位置回報實際誤差

#### Scenario: 超出範圍或方向退化

- **WHEN** 目標距離小於兩節長度差的絕對值或大於長度和，或目標與根重合、方向與目標軸平行
- **THEN** 未截斷角度時取最近可達距離，不伸縮骨段；退化時依 FK 方向及固定座標軸選定解，重跑得到相同有限角度

#### Scenario: 模型缺件

- **WHEN** 指定的參照骨或鏈節不存在，或任一骨段長度不超過 0.00000001 公尺
- **THEN** 指令以非零狀態指出目標與問題骨名，不寫本次輸出

#### Scenario: 膝角限制與貼地

- **WHEN** 可達目標需要屈膝，但 `--limits` 將該小腿 X 限為零
- **THEN** 預設警告並保留解，`--clamp` 則設為零並重算誤差；`auto` 使最低變形頂點 Y 在零上下 0.0001 公尺內，`none` 不補償高度

### Requirement: 內建人偶

系統 SHALL 由專案程式重建內建人偶，產生內嵌資源的 VRM 1.0，具有軀幹、四肢與雙手的手指骨骼，並包含 `upperChest`。重建 SHALL 不讀取其他模型檔。

#### Scenario: 重建結果一致

- **WHEN** 在兩個空白的工作目錄重建人偶，其中一個另有 `characters/` 模型檔
- **THEN** 兩份人偶的位元組相同

#### Scenario: 上胸獨立旋轉

- **WHEN** 以內建人偶套用 `upperChest` 繞 X 軸旋轉的姿勢，且不自動貼地
- **THEN** 頭部與左右手的位置改變，髖部、`chest` 與雙腳的位置不變

### Requirement: 求解角度的等價表示

系統 SHALL 在檢查 IK 求解角度前，從代表相同旋轉的 XYZ 角度中選擇超出關節限制總量最小的一組。骨骼只限制部分軸時，系統 SHALL 只在另一組表示完全符合限制時才改用。原本就符合限制的角度 SHALL 維持不變。

#### Scenario: 手肘彎曲超過 90 度

- **WHEN** 左前臂以 Y 軸彎曲 120 度即可到達左腕目標，且該角度符合預設限制，分別以有無 `--clamp` 執行 `preview`
- **THEN** 兩次都沒有左前臂的超限警告，手腕距目標不超過 0.0001 公尺

#### Scenario: 確實超限

- **WHEN** 任何等價角度都無法同時符合該骨骼的各軸限制
- **THEN** 仍輸出超限警告，加上 `--clamp` 時截斷並以實際位置回報誤差

#### Scenario: 只限制部分軸

- **WHEN** `--limits` 只限制某骨骼的部分軸，且沒有任何等價角度符合這些限制
- **THEN** 不改用另一組表示，只在受限軸加減 360 度後警告或截斷，未限制的軸不多轉半圈

#### Scenario: 直接指定的角度

- **WHEN** `bones` 直接指定超出限制的角度，且該骨骼不由 IK 求解
- **THEN** 依指定的數值警告或截斷，不改用等價角度

#### Scenario: 重播

- **WHEN** 以選用等價角度的 `resolved.json` 搭配 `--clamp` 重播，且先前沒有超限警告
- **THEN** 不產生新的超限警告，各關節位置相差不超過 0.0001 公尺

### Requirement: 出圖執行紀錄

`preview` 與 `render` 成功寫出檔案後，系統 SHALL 在專案的 `out/.studio/runs/` 新增一筆紀錄，包含姿勢檔與模型的絕對路徑、姿勢 ID、姿勢版本、出圖設定、時間、來源與一張圖。`ANIME_POSE_STUDIO_DIR` 為非空字串時，改寫入該目錄下的 `runs/`。

#### Scenario: 記錄四視圖

- **WHEN** 從專案外的工作目錄以相對路徑執行 `preview`，姿勢檔位於該工作目錄
- **THEN** 新紀錄的姿勢檔路徑為該檔案的實際絕對路徑，圖片內容與本次 `debug_sheet.png` 相同

#### Scenario: 記錄正式渲染

- **WHEN** 執行 `render` 成功
- **THEN** 新紀錄的圖片內容與本次 `color.png` 相同

#### Scenario: 出圖失敗

- **WHEN** 姿勢檔無效或渲染失敗
- **THEN** 指令以非零狀態結束，不新增紀錄

#### Scenario: 姿勢版本

- **WHEN** 姿勢檔本身或其繼承鏈上任一檔案的有效內容改變後再次出圖
- **THEN** 新舊紀錄的姿勢版本不同，內容未變時則相同

### Requirement: 執行紀錄的保留與失敗處理

系統 SHALL 對 `preview` 與 `render` 各保留最近 20 筆執行紀錄，讀取端看不到寫到一半的紀錄。寫入或清理紀錄失敗時，SHALL 在 stderr 警告，出圖指令的結束狀態與 stdout 維持不變。

#### Scenario: 超過保留數量

- **WHEN** 已有 20 筆 `preview` 與 20 筆 `render` 紀錄，再新增一筆 `render`
- **THEN** 只移除最舊的 `render`，全部 `preview` 保留，兩種紀錄合併後依時間由新到舊列出

#### Scenario: 紀錄目錄無法寫入

- **WHEN** `ANIME_POSE_STUDIO_DIR` 指向一個普通檔案，執行 `preview`
- **THEN** 指令成功結束，輸出目錄的檔案完整，stdout 仍為單一 JSON，stderr 指出執行紀錄寫入失敗

#### Scenario: 損壞的紀錄

- **WHEN** 紀錄目錄中有無法解析或缺少欄位的項目
- **THEN** 列出紀錄時略過該項目，其他紀錄仍可讀取
