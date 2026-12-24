# Tasks

## 1. 輸入與數學測試（自動）

- [x] 1.1 依設計修改 `src/pose.ts` 的 `documentSchema`、`schema` 和 `mirror`。在 `test/pose.test.mjs` 以暫存父子文件測試省略、取代、清空、雙重鏡像、零方向與非法欄位。執行 `npm run build && node --test test/pose.test.mjs`，由 `src/generate.ts` 重建 `schemas/pose.v1.schema.json`，確認測試通過。
- [x] 1.2 將 `check` 的逐軸運算移至 `src/limits.ts`，由 `src/pose.ts` 合併限制。新增 `src/ik.ts` 的 `solveTwoBone` 與 `applyIK`。在 `test/ik.test.mjs` 用 Three.js 節點測不同骨長、過近、過遠、等長折返、共線、反向、缺骨、零長、旋轉胸骨與 VRM 0.x 轉換往返。執行 `npm run build && node --test test/ik.test.mjs test/pose.test.mjs`，檢查長度不變、結果有限且可重現。

- [x] 1.3 在 `test/ik.test.mjs` 檢查方向倍率 1e300 與 1e-300 產生相同彎曲平面。用兩公尺骨段、非零 Z 與 Y 接近正負 89.99 度的旋轉驗證 XYZ 回套後末端誤差 ≤ 0.0001 公尺。

## 2. 渲染與重播（自動）

- [x] 2.1 擴充 `src/backend.ts` 的 `Job`、`Output` 與 `src/cli.ts` 的 `preview`、`render` 處理，傳遞限制及截斷設定。在 `src/browser.ts` 的 `window.renderPose` 依設計接入 FK、IK、角度檢查、回套、貼地及 `info.ik`。CLI 同步最終警告，用 `save` 登記純 FK 檔。無目標沿用舊流程。
- [x] 2.2 在 `test/render.test.mjs` 沿用 Chromium 測試工具，以第 3 節輸入及髖部 Y 轉 30 度的變體驗證雙腕與左踝誤差 ≤ 0.0001 公尺、肘膝方向、目標順序、兩種貼地、未指定鏈與末端局部旋轉。另測右踝、過遠手腕及 `{"leftLowerLeg":{"x":[0,0]}}` 搭配與不搭配 `--clamp`，比較警告、幾何可達性和實際誤差。
- [x] 2.3 以 `validate` 讀取匯出檔，再用相同模型重播，逐關節比較世界位置與畫面內投影（容差 0.0001 公尺、0.1 像素），沿用 SVG、手部與遮擋測試的幾何比對。確認預覽檔案集合不變、純 FK 不新增診斷或檔案。更新 `README.md` 的欄位、限制與重播範例。執行 `npm run build && node --test test/pose.test.mjs test/ik.test.mjs test/render.test.mjs` 及 `openspec validate add-two-bone-ik --strict`，皆須成功。

- [x] 2.4 在 `test/render.test.mjs` 將 `hipsOffset` 的 Y 增加一公尺，比較 `none` 與 `auto` 的 `targetM` 差值是否等於貼地位移。將診斷計算抽為 `src/ik.ts` 純函式，以偏離目標的最終原始關節座標驗證 `actualM`、`errorM`，確認 `reachable` 仍為真。重跑第 2.3 項命令。

## 3. 內建 Studio 驗收（本機人工，無須私人模型）

- [x] 3.1 在專案根目錄執行以下命令。確認預覽與正式輸出都有三筆可達結果，`files` 列出 `resolved.json`，重播不需原始目標。

```sh
unset ANIME_POSE_MODEL
mkdir -p out
cat > out/ik.json <<'JSON'
{"schemaVersion":"1.0","id":"ik-check","extends":"standing-neutral","ikTargets":{
  "leftWrist":{"relativeTo":"hips","offset":[0.16,0.06,0.07],"poleDirection":[1,0,-0.4]},
  "rightWrist":{"relativeTo":"hips","offset":[-0.16,0.06,0.07],"poleDirection":[-1,0,-0.4]},
  "leftAnkle":{"relativeTo":"hips","offset":[0.091,-0.70,0.12],"poleDirection":[0,0,1]}}}
JSON
node dist/cli.js preview out/ik.json --out out/ik-preview
node dist/cli.js render out/ik.json --svg-reference --hand-detail --skeleton-occlusion --out out/ik-render
node dist/cli.js validate out/ik-render/resolved.json
node dist/cli.js render out/ik-render/resolved.json --svg-reference --out out/ik-replay
```

- [x] 3.2 比對四視圖、彩圖和疊圖，依 `design.md` 的「人工檢視紀錄」填寫 `out/ik-review.md`，不提交本機產物。
