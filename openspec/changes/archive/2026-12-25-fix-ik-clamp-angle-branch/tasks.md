# Tasks

## 1. 重現

- [x] 1.1 在 `test/render.test.mjs` 的 IK 測試中，依 `design.md` 的「重現案例」動態計算目標，斷言有無 `--clamp` 都沒有 `leftLowerArm` 警告，且 `errorM` 不超過 0.0001 公尺。執行 `npm run build && node --test test/render.test.mjs`，確認新斷言在修正前失敗。

## 2. 修正

- [x] 2.1 在 `src/limits.ts` 新增 `fitAngles`。在 `test/ik.test.mjs` 以固定種子的隨機角度測試兩種 VRM 版本：旋轉相同、超出量不增加、合法角度不變、缺少 `bounds` 時回傳原值，並包含左前臂 `[0, -120, -4]` 與兩組都超限的案例。執行 `npm run build && node --test test/ik.test.mjs`，全部通過。
- [x] 2.2 依「呼叫位置」接入擺姿流程。在 `test/render.test.mjs` 加入 `resolved.json` 搭配 `--clamp` 重播、確實超限仍截斷，以及直接指定的 FK 角度仍依原數值警告。執行 `npm run build && node --test test/render.test.mjs`，包含 1.1 的斷言全部通過。

## 3. 整合

- [x] 3.1 執行 `npm test` 與 `npx openspec validate fix-ik-clamp-angle-branch --strict`，結束狀態皆為 0。
