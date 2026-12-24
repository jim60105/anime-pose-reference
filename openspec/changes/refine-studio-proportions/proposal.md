# Proposal

## Why

內建人偶的肩膀與身高之比約為常見動漫角色模型的兩倍。同一個叉腰姿勢在人偶上手掌貼著腰側，換成角色模型後雙手卻插進身體，因此只看人偶會誤判姿勢可用。讓預設人偶更接近實際使用的角色，AI 與使用者才能提早發現問題。

## What Changes

- 以原創幾何重新設計內建人偶：肩膀較窄、四肢較細、頭部比例較大，並加入 `upperChest` 骨骼。
- 調整叉腰與坐姿的手臂角度，更新姿勢庫預覽與輸出範例。
- 說明人偶的比例來源與授權界線。角色模型只供人工比較，不進入 Git，也不作為建置輸入。
- 身型與姿勢是否自然由人工依 `design.md` 的「人工檢視紀錄」審查。

## Batch: pose-studio

本變更沒有前置變更，建議最先實作，讓後續網頁直接使用新人偶。

- 衝突：`add-pose-studio-viewer` 會以內建人偶建立重構前後的輸出基準，兩者不可同時實作。其餘變更使用內建人偶測試，但不依賴它的尺寸。

## Capabilities

### New Capabilities
- 無。

### Modified Capabilities
- `headless-runtime`：新增內建人偶的骨架與重建規則。

## Impact

修改 `src/generate.ts`、`poses/hands-on-hips.json`、`poses/seated.json`、`models/README.md`，新增 `test/studio-model.test.mjs`，重新產生 `models/studio.vrm`、`previews/` 與 `examples/wave-casual/`。以內建人偶產生的圖片與關節座標會改變，姿勢格式與指令不變。
