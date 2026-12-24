# Spec Delta

## ADDED Requirements

### Requirement: 自訂模型圖庫輸出目錄

圖庫指令 SHALL 支援為自訂模型指定全新的輸出目錄，並保留原有預設路徑。

#### Scenario: 為自訂模型指定新目錄
- **WHEN** 以第一個位置參數或 `ANIME_POSE_MODEL` 選用自訂模型，並以第二個位置參數指定尚不存在且上層已存在的目錄；若使用環境變數，第一個位置參數傳空字串
- **THEN** 只在指定目錄為每項內建姿勢輸出同名 PNG 與 JSON，不另寫入預設目錄

#### Scenario: 拒絕重複使用指定目錄
- **WHEN** 自訂模型的第二個位置參數指向已存在的路徑
- **THEN** 指令以非零狀態退出，不改動該路徑內容

#### Scenario: 維持圖庫預設路徑
- **WHEN** 未傳第二個位置參數
- **THEN** 自訂模型仍寫入 `out/model-check/`，未選用自訂模型時使用內建人偶並寫入 `previews/`

#### Scenario: 內建圖庫不接受自訂輸出目錄
- **WHEN** 未選用自訂模型卻傳入第二個位置參數
- **THEN** 指令以非零狀態退出，不建立指定目錄或寫入 `previews/`

### Requirement: 本機角色目錄

專案簽出後 SHALL 提供 `characters/`，其中新增的使用者內容受 Git 忽略。

#### Scenario: 簽出專案並新增私人內容
- **WHEN** 簽出專案並在 `characters/` 放入模型、隱藏檔或子目錄中的檔案
- **THEN** 目錄中只有 `.gitignore` 受追蹤，新增內容均符合 Git 忽略規則
