# Spec Delta

## ADDED Requirements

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
