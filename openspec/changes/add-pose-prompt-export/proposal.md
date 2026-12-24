# Proposal

## Why

使用者需要從實際姿勢取得可貼到生圖工具的英文動作描述。一次本機測試採用偏好的風格化 Turbo、LoRA 與揮手提示詞，單用文字時揮手最明顯，結果僅適用於該次設定。

## What Changes

- `render --prompt` 另存 `prompt.txt`，區分角色左右與觀者看到的位置。
- 依模型套用姿勢後的關節描述手臂、手形及可判斷的頭部與雙腳狀態，支援繼承、自訂與鏡像姿勢。

## Capabilities

### New Capabilities

### Modified Capabilities

- `reference-output`：新增選用的英文姿勢提示詞。

## Impact

沿用 Chromium 與既有模型。變更範圍含 CLI、渲染結果、測試與 README.md。人工依 design.md 的「提示詞審查表」檢查語意與可讀性，不以生成品質判定合格。

## Batch:

depends-on: none

先做本案。後案會修改同一份 CLI、README.md 與正式輸出規格，依序整合。
