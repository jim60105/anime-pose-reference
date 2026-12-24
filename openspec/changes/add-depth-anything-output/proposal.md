# Proposal

## Why

使用者需要以同一張彩圖比較幾何深度與單張影像估計深度。一次本機風格化 Turbo 加 LoRA 的揮手測試中，原生深度使取景變廣，估計深度下的手部遮住部分臉，連同純文字組都裁到腳，無法據此推論哪種方法普遍較好。

## What Changes

- 新增獨立指令 `depth-anything <color.png>`，以本機 Depth Anything V2 Small 另存相同尺寸的相對深度圖。
- 使用者另行安裝推論環境及權重。預設安裝與既有渲染流程維持原狀。

## Capabilities

### New Capabilities

### Modified Capabilities

- `reference-output`：新增由正式彩圖離線估計深度的選項。

## Impact

CLI 按需呼叫本機 Python，新增選用套件清單、測試與 README.md 說明。人工依 design.md 的「深度比較表」比較構圖，不要求生成模型或服務。

## Batch:

depends-on: add-pose-prompt-export

因交付順序與共用 `src/cli.ts`、README.md、正式輸出規格而串行。推論不讀提示詞。
