# Proposal

## Why

CLI 與圖庫程式已能讀取本機 VRM，但專案沒有隨簽出提供的私人角色目錄。原有圖庫流程也會重複寫入同一份自訂模型輸出，難以保留兩次驗收結果。

## What Changes

- 隨專案簽出提供 `characters/`，只追蹤目錄內的 Git 忽略規則。以原有路徑參數選用角色，未指定時仍使用內建人偶。
- 讓圖庫程式可為自訂模型指定獨立的輸出目錄。`preview` 與 `render` 沿用 `--out`。
- 更新 `HANDOFF.md` §2 的本機驗收流程。依設計的「§2 本機驗收」人工檢查朝向、姿勢與材質，並讀取報告。私人模型與結果不進入 Git 或 CI。

## Capabilities

### New Capabilities

無。

### Modified Capabilities

- `reference-output`：提供 Git 忽略的本機角色目錄，自訂模型圖庫支援獨立輸出目錄並保留內建圖庫路徑。

## Impact

新增 `characters/.gitignore` 與圖庫參數測試，修改 `scripts/gallery.mjs` 的輸出目錄選擇，並更新 `README.md` 的模型說明及 `HANDOFF.md` §2。沿用 CLI 與渲染器，不新增套件、模型格式或自動掃描。
