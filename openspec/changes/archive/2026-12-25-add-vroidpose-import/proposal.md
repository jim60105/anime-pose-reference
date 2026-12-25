# Proposal

## Batch:

- depends-on: fix-mannequin-thumb-and-hand-presets
- 實作順序：`fix-mannequin-thumb-and-hand-presets` → 本變更 → `import-vroid-pose-collection`。本變更以修正後的手勢角度表為準，須在手勢修正歸檔後再實作。
- 後續變更 `import-vroid-pose-collection` 依賴本變更的 `import` 指令，須在本變更歸檔後再實作。
- 衝突：本變更修改 `src/`、`test/vroid-import.test.mjs`、`README.md`、`SKILL.md`、`AGENTS.md`（程式架構清單）、`docs/_sidebar.md`、`docs/pose/format.md` 並新增 `docs/pose/import.md`。後續變更修改 `poses/`、`previews/`、`test/pose.test.mjs`、`docs/pose/library.md`、`docs/license.md` 與 `AGENTS.md` 的預覽圖檢查行。兩者只共用 `AGENTS.md` 且修改不同段落，依序實作即可，不會衝突。`fix-mannequin-thumb-and-hand-presets` 修改 `src/pose.ts` 的 `expand`、`src/generate.ts` 與圖片，本變更只呼叫 `expand`，沒有共同修改的檔案。

## Why

使用者想取用網路上現成的 VRoid Studio 姿勢集（`.vroidpose`），目前只能手動逐骨骼抄寫角度。專案決定繼續以 1.0 版 `pose.json` 作為唯一的儲存格式，因此需要一個在入口轉換的指令，下游的 `validate`、`preview`、`render` 與 `studio` 都不必認識新格式。

## What Changes

- 新增 CLI 指令 `import <file>`，把 VRoid Studio 的 `.vroidpose`（`Version` 為 1）轉成獨立的 1.0 版姿勢檔：不含 `extends`，寫入完整相機（取自內建 `standing-neutral`），`grounding` 為 `auto`，`hipsOffset` 為零。
- 22 根身體骨骼的四元數從 Unity 左手座標鏡射成 VRM 1.0 座標，再轉成局部 XYZ 角度。換算不使用任何經驗修正值；以姿勢集附帶的關節位置驗證，四肢方向誤差小於 1 度。
- 左右手勢依名稱對應到現有的 `handPreset`。權重小於 1 或 `Good`（比讚）時，改寫明確的指骨角度，不新增格式欄位；`Good` 使用本變更自訂的拇指角度。
- 選項 `--id` 指定姿勢 ID（預設取自檔名），`-o/--out` 寫入新檔且拒絕覆寫既有檔案；未指定 `--out` 時把姿勢 JSON 印到 stdout。
- 新增說明頁 `docs/pose/import.md`，並更新 `docs/_sidebar.md`、`README.md` 指令表、`SKILL.md`、`AGENTS.md` 與 `docs/pose/format.md`。
- 不支援 `.vrma`、VPD、BVH 匯入或任何匯出；預覽、渲染與 Pose Studio 不讀取 `.vroidpose`。

## Capabilities

### New Capabilities

- `pose-import`: 將外部姿勢格式轉換成 1.0 版姿勢檔的 CLI 行為，本變更先涵蓋 VRoid Studio `.vroidpose` 的骨骼換算、手勢對應、輸出位置與錯誤處理。

### Modified Capabilities

（無）

## Impact

- 新增 `src/vroid.ts`（轉換邏輯）與 `test/vroid-import.test.mjs`；修改 `src/cli.ts`。
- 沿用 `src/ik.ts` 的 `localAngles`、`src/limits.ts` 的 `fitAngles`、`src/pose.ts` 的 `expand`、`documentJson`、`parseSource`、`check`、`loadLimits`、`libraryDirectory`、`readSource`；不新增相依套件，不改姿勢 Schema。
- 不引用第三方讀取器的程式碼或修正常數。測試內嵌姿勢集中一份檔案的數值，並在測試檔註明作者與來源；使用者已確認授權允許使用。
- 手勢近似程度與匯入結果的外觀屬於人工審查，記錄在 design.md 指定的 `review.md`，由使用者判斷，不列入自動測試。
