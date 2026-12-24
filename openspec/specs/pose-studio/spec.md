# pose-studio Specification

## Purpose
讓使用者從瀏覽器查看 AI 正在操作的姿勢與拍出的四視圖，並在三維空間中手動調整後交還給 AI 繼續處理。

## Requirements

### Requirement: 啟動網頁伺服器

`studio` 指令 SHALL 啟動 HTTP 伺服器，預設監聽 `127.0.0.1` 的 4178 埠，並接受 `--host` 與 `--port`。就緒後 SHALL 在 stdout 輸出一筆 JSON，列出含存取權杖的網址。

#### Scenario: 預設啟動

- **WHEN** 執行 `studio`，未指定選項
- **THEN** 只有本機能連線，輸出的 `urls` 含 `http://127.0.0.1:4178/?token=` 開頭的網址

#### Scenario: 對外開放

- **WHEN** 以 `--host 0.0.0.0` 啟動
- **THEN** 監聽所有 IPv4 介面，`urls` 列出本機與各個外部 IPv4 位址，stderr 警告連線未加密

#### Scenario: 無效或已占用的連接埠

- **WHEN** `--port` 不是 0 到 65535 的整數，或該埠已被占用
- **THEN** 指令以非零狀態結束並說明原因

#### Scenario: 停止

- **WHEN** 有網頁連線時，行程收到 SIGINT 或 SIGTERM
- **THEN** 伺服器關閉所有連線並以零狀態結束

### Requirement: 存取控制

伺服器 SHALL 在每次啟動時產生新的隨機權杖，所有資源都須持有有效權杖或由它換得的 cookie 才能存取。瀏覽器 SHALL 只能以紀錄 ID 指定資源，不能提供檔案路徑。

#### Scenario: 以網址開啟

- **WHEN** 以含正確權杖的網址開啟網頁
- **THEN** 回應設定僅限 HTTP 且 SameSite=Strict 的 cookie，後續請求不需在網址帶權杖

#### Scenario: 未授權

- **WHEN** 未帶權杖、權杖錯誤，或使用前次啟動的 cookie
- **THEN** 每個路徑都回傳 401，內容不含姿勢、路徑或圖片

#### Scenario: 越界的紀錄 ID

- **WHEN** 已授權的請求以 `..%2F..%2Fpackage.json` 或未知 ID 要求圖片
- **THEN** 回傳 404

### Requirement: 跟隨最近的姿勢

網頁 SHALL 自動切換到最新一筆執行紀錄的姿勢，並在該姿勢檔或其繼承來源改變後兩秒內更新，不需重新整理。

#### Scenario: AI 改用另一份姿勢

- **WHEN** 網頁開啟期間，對另一份姿勢檔執行 `preview`
- **THEN** 網頁顯示新的姿勢 ID、檔案路徑與四視圖

#### Scenario: 圖片過期

- **WHEN** 拍下目前四視圖之後，姿勢檔內容改變但尚未重新執行 `preview`
- **THEN** 網頁標示四視圖早於姿勢內容，重新執行後標示消失

#### Scenario: 檔案暫時無法解析

- **WHEN** 目前的姿勢檔寫到一半而不是有效 JSON
- **THEN** 網頁保留上一個有效姿勢並顯示錯誤，檔案恢復有效後錯誤消失

#### Scenario: 尚無紀錄

- **WHEN** 沒有任何執行紀錄
- **THEN** 網頁顯示等待狀態，首次出圖後自動切換

#### Scenario: 伺服器重新啟動

- **WHEN** 網頁開啟期間，伺服器以相同連接埠重新啟動，使用者再以新網址在另一個分頁取得授權
- **THEN** 原分頁先提示需要新網址，授權後自動恢復連線並接受新的狀態

### Requirement: 瀏覽出圖紀錄

網頁 SHALL 顯示目前姿勢與模型最近一次的四視圖及其來源與時間，並列出保留的歷次紀錄供使用者放大查看。

#### Scenario: 預覽後正式渲染

- **WHEN** 對同一份姿勢與模型先執行 `preview`，再執行 `render`
- **THEN** 目前圖片仍是該次四視圖，`render` 的彩圖列在歷次紀錄

#### Scenario: 只有正式渲染

- **WHEN** 目前姿勢與模型只有 `render` 紀錄
- **THEN** 目前圖片區說明尚無四視圖，仍可從歷次紀錄查看彩圖

#### Scenario: 查看先前的四視圖

- **WHEN** 使用者選取較舊的紀錄
- **THEN** 網頁顯示該次圖片並標示為歷次紀錄，使用者返回最新後恢復跟隨

#### Scenario: 放大圖片

- **WHEN** 使用者以滑鼠或鍵盤開啟目前圖片
- **THEN** 以對話框顯示放大的圖片，按 Esc 可關閉並回到原本的焦點
