# Proposal

## Batch:

- depends-on: none
- 實作順序：本變更 → `add-vroidpose-import` → `import-vroid-pose-collection`。這樣新的手勢角度定案後才產生 VRoid 姿勢集的 52 張預覽圖，只需產生一次。
- 衝突：本變更修改 `src/generate.ts`、`src/pose.ts`、`models/studio.vrm`（建置產物）、`models/README.md`、`test/pose.test.mjs` 的 `relative inheritance, presets, override and limits` 測試、`test/studio-model.test.mjs`、`previews/` 的五張預覽圖與 `examples/wave-casual/`。`import-vroid-pose-collection` 也修改 `test/pose.test.mjs`，但改的是另一個測試，依序實作不會衝突。`add-vroidpose-import` 不修改這些檔案。

## Why

內建人偶的拇指在 T 姿勢與四指平行，但 VRM 1.0 的 T 姿勢規範要求拇指位於 +X 與 +Z 之間 45 度（右手為 −X 與 +Z）。因此同一組手勢角度，在人偶與符合規範的模型上會擺出不同的拇指。使用者比較 VRoid Studio 截圖後也發現，五種內建手勢與 VRoid 的對應手勢差距明顯：握拳時拇指沒有橫跨四指，`relaxed` 的拇指張得太開且四指彎曲程度相同，`open` 的拇指張得比 VRoid 的 Open 大很多。VRoid 匯入功能會把這些手勢當成對應目標，所以要先修正。

## What Changes

- `src/generate.ts`：人偶兩手的拇指三節改沿 VRM 1.0 規範的 45 度方向排列，拇指外形也隨之轉向；其餘骨骼與外形不變。
- `src/pose.ts` 的 `expand`：改用一張左手角度表定義五種手勢（`relaxed`、`open`、`fist`、`peace`、`point`），右手由 `(x, −y, −z)` 鏡射產生。新角度是以 VRoid Studio 截圖為目標、在符合規範的 VRM 上目測擬合的起始值，不保證與 VRoid 完全相同。`relaxed` 的四指彎曲改為由食指往小指遞增。
- 已有姿勢只要使用 `handPreset`，手形都會改變。重新產生五張內建預覽圖與 `examples/wave-casual/`。
- 不改姿勢 Schema、`handPreset` 的種類或角度限制。
- **BREAKING**（專案仍在預發布階段，不提供相容措施）：沿用舊手勢角度或舊人偶拇指位置的姿勢與參考圖，重新出圖後手形會改變。

## Capabilities

### New Capabilities

（無）

### Modified Capabilities

- `headless-runtime`: 「內建人偶」需求加上拇指在 T 姿勢的排列方向，並可由重建後的模型檔驗證。

## Impact

- 程式：`src/generate.ts`、`src/pose.ts`；建置產物 `models/studio.vrm`。
- 測試：`test/studio-model.test.mjs` 新增拇指方向檢查；`test/pose.test.mjs` 改寫一處寫死舊角度的斷言，並新增左右對稱檢查。其他測試若因手指幾何改變而失敗，依 design.md D5 處理。
- 圖片：`previews/*.png`（五張）、`examples/wave-casual/` 的參考圖與報告。
- 文件：`models/README.md`。
- 手勢外觀屬於人工審查：實作者依 design.md D6 建立 `review.md`，由使用者與 VRoid Studio 截圖比對後判斷。截圖與比對用的模型留在本機，不提交。
