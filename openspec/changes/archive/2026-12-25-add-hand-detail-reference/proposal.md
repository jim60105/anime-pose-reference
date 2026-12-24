## Why

全身圖上的指節可能只隔幾個像素。放大同一張彩圖並保留回填座標，AI 才能把手指描線放回原位。

## What Changes

`render --hand-detail` 提供手部放大圖與可逆座標（hand-left.png、hand-left.svg、hand-right.png、hand-right.svg）。沿用骨骼投影，保留原有通道與預覽。範圍限於描圖參考，不引入偵測器、外部推論模型或生成圖片的流程。設計文件中的「手部放大圖與可逆座標審查表」由人工審閱。

## Capabilities

### New Capabilities

無。

### Modified Capabilities

- `reference-output`：新增手部放大圖與可逆座標的選用契約。

## Impact

變更 `src/cli.ts`、`src/backend.ts`、`src/browser.ts` 及 `src/reference.ts`，更新 `test/render.test.mjs` 與 README.md。沿用 Chromium，無新增套件。

## Batch:

depends-on: add-svg-pose-reference

按 add-svg-pose-reference、add-hand-detail-reference、add-skeleton-occlusion 依序實作。三者共用上述檔案及 reference-output 規格。暫緩的 add-pose-prompt-export 共用 CLI、後端、瀏覽器入口、渲染測試與 README；add-depth-anything-output 共用 CLI 與 README。兩案均無相依關係，保持原案。
