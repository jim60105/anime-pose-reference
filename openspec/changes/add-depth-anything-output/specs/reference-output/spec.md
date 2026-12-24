# Spec Delta

## ADDED Requirements

### Requirement: 彩圖估計深度

`depth-anything <color.png> --weights <dir>` SHALL 使用本機 Depth Anything V2 Small，離線將指定彩圖轉為同目錄的 `depth-anything.png`，保留全部原始輸出。

#### Scenario: 對齊彩圖

- **WHEN** 輸入 300 × 400 像素、左右不對稱的正式彩圖，提供完整權重與選用環境
- **THEN** 以全幅 RGB 推論，還原為原方向、原尺寸的 8 位元灰階 PNG，每張圖的相對深度最遠為 0、最近為 255，中間線性量化，背景一併估計
- **AND** 標準輸出的 JSON 列出輸出檔名、尺寸、模型版本、權重與輸入彩圖的 SHA-256，原有 `depth.png` 位元組不變

#### Scenario: 預設環境

- **WHEN** 未安裝推論套件且無權重時執行 `render` 或 `preview`
- **THEN** 既有輸出照常產生，不啟動推論或下載檔案

#### Scenario: 推論失敗

- **WHEN** 發布檔案前缺少相依套件、權重不符、輸入損壞、推論中斷或結果含非有限值或全圖同值
- **THEN** 指令以非零狀態結束，標準錯誤指出失敗階段，不下載或上傳資料，也不產生新的深度圖

#### Scenario: 保護舊檔

- **WHEN** 目的檔案已存在
- **THEN** 指令以非零狀態結束且保留原檔
