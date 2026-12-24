# Tasks

## 1. 人偶

- [x] 1.1 依 `design.md` 的「骨架與幾何」修改 `src/generate.ts` 並執行 `npm run build`。新增 `test/studio-model.test.mjs`：在兩個含 `models/`、`schemas/` 的暫存工作目錄執行 `dist/generate.js`，其中一個另放入 `characters/other.vrm`，比對產生的 `studio.vrm` 位元組相同。再以 `grounding: none` 的站姿比較 `upperChest` 繞 X 軸旋轉 20 度前後的 `report.json`，確認頭部與雙手移動，髖部、`chest` 與雙腳不變。執行 `node --test test/studio-model.test.mjs`，全部通過。
- [x] 1.2 更新 `models/README.md` 的比例、授權與衣物限制說明。執行 `git ls-files '*.vrm'`，只列出 `models/studio.vrm`。

## 2. 姿勢與產物

- [x] 2.1 依「內建姿勢」修改兩份姿勢檔。執行 `node --test test/pose.test.mjs test/ik.test.mjs test/render.test.mjs`，全部通過。
- [x] 2.2 取消設定 `ANIME_POSE_MODEL` 後執行 `npm run gallery`，更新五張預覽。執行 `render wave-casual --out examples/wave-casual`，再將 `preview wave-casual --out out/example` 的 `report.json` 複製到該目錄。確認五個姿勢都沒有 `clipped`、`missingBones` 為空，範例目錄的檔名清單不變。

## 3. 整合

- [x] 3.1 執行 `npm test` 與 `npx openspec validate refine-studio-proportions --strict`，結束狀態皆為 0。
- [x] 3.2 以內建人偶與一個本機角色模型預覽五個姿勢，依「人工檢視紀錄」填寫 `out/studio-model-review.md`。執行 `git status --short`，確認沒有角色模型或其產物。
