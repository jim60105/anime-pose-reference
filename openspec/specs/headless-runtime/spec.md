# headless-runtime Specification

## Purpose

在沒有 X11 的 Linux 主機上載入 VRM 並重用 Chromium，讓呼叫端得知實際使用的 WebGL2 驅動程式，以及改用軟體渲染的原因。

## Requirements

### Requirement: 回報 Linux 無頭環境的渲染後端
系統 SHALL 使用 Playwright Chromium 的 WebGL2，並以 `doctor` 回報 Vulkan ICD、可見裝置與實際渲染器。嘗試 Lavapipe 時，系統 SHALL 允許使用任一已偵測到且相容的 Lavapipe 設定檔，不受檔案排列順序影響。

#### Scenario: 純 CPU
- **WHEN** 主機沒有可用的 GPU
- **THEN** 系統先嘗試 Mesa，再嘗試 SwiftShader，全部失敗時回報錯誤

#### Scenario: 實體顯示卡可用
- **WHEN** 未指定 Vulkan 驅動程式，實體顯示卡可透過 Vulkan 建立 WebGL2，且主機也有 Lavapipe
- **THEN** `doctor` 回報 `backend` 為 `vulkan`，`renderer` 顯示實際顯示卡，`errors` 為空陣列

#### Scenario: 多種架構的 Lavapipe 並存
- **WHEN** 首輪 Vulkan 啟動失敗，主機同時提供 32 位元和 64 位元的 Lavapipe 設定檔，只有後者能讓 Chromium 建立 WebGL2
- **THEN** 無論何者排在前面，`doctor` 都回報 `backend` 為 `lavapipe`，`renderer` 顯示 Mesa 軟體渲染器，`errors` 保留首輪失敗原因

#### Scenario: 沒有可用的 Lavapipe
- **WHEN** 首輪 Vulkan 失敗且所有已偵測到的 Lavapipe 驅動程式都無法建立 WebGL2
- **THEN** 系統接著嘗試 EGL，若仍失敗再嘗試 SwiftShader；成功時回報先前的失敗原因，全部失敗時以非零狀態退出並列出各次錯誤

### Requirement: 常駐模式的隔離渲染
系統 SHALL 提供常駐模式，讓每次請求的模型與姿勢互不影響，並在閒置時自動退出。

#### Scenario: 連續請求
- **WHEN** 使用者先對揮手姿勢出圖，再對站姿出圖
- **THEN** 兩次請求共用同一個瀏覽器，站姿不殘留揮手的關節角度

### Requirement: VRM 座標與貼地
系統 SHALL 使用 three-vrm 的正規化骨骼，將座標統一為 +Z 朝前、+Y 朝上，並在更新蒙皮後才計算模型邊界。

#### Scenario: 自動貼地
- **WHEN** 以 `grounding: auto` 載入坐姿
- **THEN** 變形後最低頂點的世界 Y 座標為零，容差為 0.0001 公尺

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

### Requirement: 手臂與腿部的 IK 求解

`preview` 與 `render` SHALL 先套用 FK，再依模型正規化骨骼的實際長度，以解析法求解各目標，最後才貼地。每個目標 SHALL 只改變同側上臂與前臂，或同側大腿與小腿的局部旋轉。

#### Scenario: 轉身叉腰並抬腳

- **WHEN** 模型的原始骨骼與正規化骨骼位置一致，模型約束不會改寫關節，且未使用 `--clamp`。姿勢先將髖部繞 Y 軸旋轉，再為雙腕與左踝指定可達的目標，彎曲方向與目標方向不共線
- **THEN** 目標位置等於 `relativeTo` 骨骼在求解前的正規化原點，加上隨該骨骼旋轉的 `offset`，再加上本次貼地的位移
- **AND** Hand 或 Foot 的原點距目標不超過 0.0001 公尺
- **AND** 將旋轉後的 `poleDirection` 投影到垂直於肢體根部至目標連線的平面，手肘或膝蓋朝該投影方向彎曲
- **AND** 調換目標順序不影響結果

#### Scenario: 模型約束改寫關節

- **WHEN** 目標依正規化骨骼的長度判斷為可達，但模型更新時改變了手腕或腳踝的原始骨骼位置
- **THEN** `reachable` 仍為真，系統以更新並貼地後的原始骨骼位置計算誤差

#### Scenario: 目標超出範圍或無法決定彎曲方向

- **WHEN** 目標距離小於上下兩節骨骼長度差的絕對值，或大於兩節長度的總和；或目標與肢體根部重合，或 `poleDirection` 與目標方向平行
- **THEN** 未截斷角度時，手腕或腳踝停在最接近目標的可達距離，骨骼長度不變
- **AND** 若目標或 `poleDirection` 無法決定方向，系統依 FK 方向及固定座標軸選定一組解，重新執行會得到相同的有限角度

#### Scenario: 模型缺少必要的骨骼

- **WHEN** 模型缺少 `relativeTo` 指定的骨骼或該肢體的任一骨骼，或上下兩節中有一節的長度不超過 0.00000001 公尺
- **THEN** 指令以非零狀態結束，指出目標與有問題的骨骼名稱，不寫入本次的輸出檔

#### Scenario: 膝蓋角度限制與貼地

- **WHEN** 膝蓋必須彎曲才能到達目標，但 `--limits` 將該小腿的 X 角度限制為零
- **THEN** 系統預設發出警告並保留求解角度。加上 `--clamp` 時，系統將角度設為零並重新計算誤差
- **AND** `grounding` 為 `auto` 時，變形後最低頂點的 Y 座標在零上下 0.0001 公尺內；為 `none` 時，系統不調整角色高度

### Requirement: 內建人偶

系統 SHALL 由專案程式重建內建人偶，產生內嵌資源的 VRM 1.0，具有軀幹、四肢與雙手的手指骨骼，並包含 `upperChest`。重建 SHALL 不讀取其他模型檔。拇指的 `Metacarpal`、`Proximal`、`Distal` 骨骼節點在 T 姿勢 SHALL 依 VRM 1.0 規範依序排列：左手沿 +X 與 +Z 的夾角平分線，右手沿 −X 與 +Z 的夾角平分線。

#### Scenario: 重建結果一致

- **WHEN** 在兩個空白的工作目錄重建人偶，其中一個另有 `characters/` 模型檔
- **THEN** 兩份人偶的位元組相同

#### Scenario: 上胸獨立旋轉

- **WHEN** 以內建人偶套用 `upperChest` 繞 X 軸旋轉的姿勢，且不自動貼地
- **THEN** 頭部與左右手的位置改變，髖部、`chest` 與雙腳的位置不變

#### Scenario: 拇指的靜止方向

- **WHEN** 讀取重建後模型檔中 `leftThumbProximal`、`leftThumbDistal`、`rightThumbProximal`、`rightThumbDistal` 節點相對於父節點的位移
- **THEN** 左手兩節的方向與 `(1, 0, 1)` 相差不到 1 度，右手兩節的方向與 `(−1, 0, 1)` 相差不到 1 度

### Requirement: 選用等價的 IK 求解角度

系統 SHALL 在檢查 IK 求解角度前，從代表相同旋轉的 XYZ 角度中選擇超出關節限制總量最小的一組。骨骼只限制部分軸時，系統 SHALL 只在另一組表示完全符合限制時才改用。原本就符合限制的角度 SHALL 維持不變。

#### Scenario: 手肘彎曲超過 90 度

- **WHEN** 左前臂以 Y 軸彎曲 120 度即可到達左腕目標，且該角度符合預設限制，分別以有無 `--clamp` 執行 `preview`
- **THEN** 兩次都沒有左前臂超出限制的警告，手腕距目標不超過 0.0001 公尺

#### Scenario: 所有等價角度都超出限制

- **WHEN** 任何等價角度都無法同時符合該骨骼的各軸限制
- **THEN** 系統仍輸出超出限制的警告，加上 `--clamp` 時截斷角度，並以截斷後的實際位置計算誤差

#### Scenario: 只限制部分軸

- **WHEN** `--limits` 只限制某骨骼的部分軸，且沒有任何等價角度符合這些限制
- **THEN** 系統不改用另一組等價角度，只將有限制的軸加減 360 度，再發出警告或截斷，沒有限制的軸不會多轉半圈

#### Scenario: 直接指定的角度

- **WHEN** `bones` 直接指定超出限制的角度，且該骨骼不由 IK 求解
- **THEN** 系統依指定的數值發出警告或截斷，不改用等價角度

#### Scenario: 以求解後的姿勢檔重新出圖

- **WHEN** 系統已選用等價角度並存成 `resolved.json`，且先前沒有超出限制的警告，使用者再以這份檔案搭配 `--clamp` 重新出圖
- **THEN** 系統不會發出新的超出限制警告，各關節位置相差不超過 0.0001 公尺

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

系統 SHALL 為 `preview` 與 `render` 各保留最近 20 筆執行紀錄，且讀取紀錄的程式不會讀到寫到一半的內容。寫入或清理紀錄失敗時，系統 SHALL 在 stderr 顯示警告，出圖指令的結束狀態與 stdout 維持不變。

#### Scenario: 超過保留數量

- **WHEN** 已有 20 筆 `preview` 與 20 筆 `render` 紀錄，再新增一筆 `render`
- **THEN** 系統只移除最舊的一筆 `render`，保留全部 `preview`，並將兩種紀錄合併後依時間由新到舊列出

#### Scenario: 紀錄目錄無法寫入

- **WHEN** `ANIME_POSE_STUDIO_DIR` 指向一個普通檔案，執行 `preview`
- **THEN** 指令成功結束，輸出目錄的檔案完整，stdout 仍為單一 JSON，stderr 指出執行紀錄寫入失敗

#### Scenario: 損壞的紀錄

- **WHEN** 紀錄目錄中有無法解析或缺少欄位的項目
- **THEN** 列出紀錄時略過該項目，其他紀錄仍可讀取
