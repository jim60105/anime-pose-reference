# Spec Delta

## ADDED Requirements

### Requirement: 授權頁尾

網頁 SHALL 在底部顯示「AGPL-3.0 Licensed / Copyright © 2026 Jim Chen Jim@ChenJ.im」。「AGPL-3.0 Licensed」SHALL 連到專案在 GitHub 的 `LICENSE` 頁面，電子郵件地址 SHALL 為 `mailto:` 連結。頁尾 SHALL 不依賴執行紀錄或伺服器連線狀態。

#### Scenario: 尚無執行紀錄

- **WHEN** 使用者在沒有任何執行紀錄時開啟網頁
- **THEN** 頁尾顯示完整文字，兩個連結分別指向 `https://github.com/jim60105/anime-pose-reference/blob/master/LICENSE` 與 `mailto:Jim@ChenJ.im`

#### Scenario: 開啟授權頁

- **WHEN** 使用者點選「AGPL-3.0 Licensed」
- **THEN** 授權頁在新分頁開啟，原網頁與未儲存的調整維持不變

#### Scenario: 視窗夠大

- **WHEN** 視窗為 1280×900 CSS 像素，且已有姿勢與四視圖
- **THEN** 頁尾完整顯示在視窗底部，不與 3D 畫面或右側面板重疊，整頁不需捲動

#### Scenario: 窄視窗

- **WHEN** 視窗為 390×800 CSS 像素
- **THEN** 頁尾位於所有內容之後，捲到底即可看到完整文字，且不產生水平捲動

### Requirement: GitHub 角標

網頁 SHALL 在右上角顯示 GitHub 角標，連到 `https://github.com/jim60105/anime-pose-reference`，並提供可供輔助技術讀取的名稱。角標 SHALL 不遮蓋姿勢資訊、連線狀態與任何控制項。

#### Scenario: 開啟專案首頁

- **WHEN** 使用者點選角標，或以鍵盤移到角標後按 Enter
- **THEN** 專案首頁在新分頁開啟，原網頁與未儲存的調整維持不變

#### Scenario: 不遮蓋頁首內容

- **WHEN** 視窗為 1280×900 或 390×800 CSS 像素，且已有姿勢
- **THEN** 角標緊貼網頁的右上角，與姿勢資訊、連線狀態及 3D 畫面的工具列都不重疊
