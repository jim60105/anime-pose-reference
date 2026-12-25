# Proposal

## Why

使用 MToon（動畫風卡通）材質的 VRM 模型，在 Pose Studio 的 3D 畫面與 `render --style vrm` 的彩圖中都嚴重過曝，膚色與淺色衣物變成純白。`src/stage.ts` 的 `loadAvatar` 為內建人偶的 `MeshStandardMaterial` 調整了一盞半球光（1.25）與三盞方向光（2.1、0.9、2.3）。`@pixiv/three-vrm` 的 MToon 著色器不論受光面朝向，每盞方向光都會加上一份亮部或陰影色除以 π 的亮度，總和約為作者設定顏色的兩倍。以一個 MToon 模型擺站姿量測，現有光源下約四成角色像素為純白；改用一盞強度 π 的方向光後沒有純白像素，平均亮度也與未打光的原始底色相近。

## What Changes

- 載入的模型含 MToon 材質時，`--style vrm` 的彩圖與網頁 3D 畫面改用一盞強度 π 的方向光，不再使用現有的四盞光源。
- 不含 MToon 材質的模型（包括內建人偶）沿用現有光源，輸出逐位元組不變。
- `--style mannequin` 彩圖、`preview` 的四視圖，以及剪影、深度、法線、部位圖等資料通道都改用替代材質，因此一律沿用現有光源。MToon 模型的這些輸出也保持不變。
- 新增測試用的 MToon 模型產生器，由內建人偶轉出 VRM 1.0 與 0.x 的 MToon 版本，建置與測試都不讀取 `characters/`。
- 更新 `README.md` 的 `color.png` 說明與 `AGENTS.md` 的 `src/stage.ts` 說明。

膚色、腮紅、頸部陰影、布料皺褶與深色頭髮是否自然，屬於人工判斷，不寫成自動化需求。這項檢查列在 `design.md` 的「人工審查：MToon 目視比對」，由使用者以本機授權模型目視確認，結果不進入 Git。

## Batch

獨立變更，沒有前置變更，目前也沒有其他進行中的變更。

- depends-on: 無
- 衝突：無。之後若有變更同時修改 `src/stage.ts` 的 `loadAvatar`、`src/browser.ts` 的 `setPass` 或 `test/studio-viewer.test.mjs`，須依序合併。

## Capabilities

### New Capabilities
- 無。

### Modified Capabilities
- `reference-output`：修改「正式參考圖」需求。含 MToon 材質的模型，`--style vrm` 彩圖改用單一方向光，替代材質沿用現有光源。
- `pose-studio`：新增「3D 畫面的光源」需求。網頁 3D 畫面沿用與 `render --style vrm` 彩圖相同的光源規則。

## Impact

- 程式：`src/stage.ts`（`Avatar` 型別、`loadAvatar`，新增 `usesMToon`、`selectLights`）與 `src/browser.ts`（`setPass`）。`src/studio/viewport.ts`、`src/materials.ts`、`src/sheet.ts` 不修改。
- 測試：新增 `test/mtoon-fixture.mjs` 與 `test/mtoon-lighting.test.mjs`。`test/vrm0-fixture.mjs` 匯出既有的 `readGlb`、`writeGlb`，並在 `test/studio-viewer.test.mjs` 新增一個子測試。
- 文件：`README.md`、`AGENTS.md`。
- 輸出：含 MToon 材質的模型，其 `render --style vrm` 的 `color.png`、`--svg-reference` 與 `--hand-detail` 由彩圖衍生的圖片，以及網頁 3D 畫面都會變暗、不再過曝。其他輸出不變。沒有相依套件、姿勢格式或 CLI 選項的變動。
