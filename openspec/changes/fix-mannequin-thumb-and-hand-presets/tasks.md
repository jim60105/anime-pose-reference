# Tasks

第 1 至 3 組可自動驗證。第 4 組的審查需要使用者在本機比對 VRoid Studio 截圖；截圖與比對用的模型不提交。

## 1. 人偶拇指

- [x] 1.1 依 design.md D1 修改 `src/generate.ts` 的 `oval`、加入 `THUMB_DROP` 與大魚際外形，並改寫手指迴圈。驗證：`npm run build` 成功；`git diff --stat` 顯示 `models/studio.vrm` 改變。
- [x] 1.2 依 D3 在 `test/studio-model.test.mjs` 新增 `thumbs follow the VRM 1.0 T-pose`。驗證：`node --test test/studio-model.test.mjs` 通過，包含既有的「重建結果一致」測試。

## 2. 手勢角度表

- [x] 2.1 依 D2 在 `src/pose.ts` 照抄 `presetAngles` 程式碼並改寫 `expand`。驗證：`npm run build` 成功；`node -e "import('./dist/pose.js').then(m => console.log(JSON.stringify(m.expand({ handPreset: { right: 'fist' }, bones: {} }).rightThumbProximal)))"` 印出 `[0,-40,0]`。
- [x] 2.2 依 D3 修改 `test/pose.test.mjs` 的寫死角度斷言，並新增 `hand presets are mirror images`。驗證：`node --test test/pose.test.mjs` 通過。
- [ ] 2.3 實作者自查拇指：以 D6 的姿勢檔範本對 `fist`、`peace`、`point` 各渲染一次人偶右手（`env -u ANIME_POSE_MODEL ANIME_POSE_STUDIO_DIR=out/hand-review/studio node dist/cli.js render <檔案> --out out/hand-review/<手勢>`），開啟 `color.png` 確認拇指露在彎起的手指上、沒有陷進手掌。驗證：三張圖存在；若拇指陷進手掌，停止並回報，不自行改 D1 或 D2 的數值。

## 3. 圖片、文件與整合

- [ ] 3.1 依 D4 更新 `models/README.md`。驗證：`grep -n "45 度" models/README.md` 有一行結果。
- [ ] 3.2 執行 `npm test`，依 D5 處理手部幾何造成的失敗。驗證：`npm test` 全部通過，且除了 D3 指定替換的 `rightRingDistal` 斷言之外，`git diff` 中沒有放寬的容差、刪除的斷言或新增的 `skip`。
- [ ] 3.3 依 D4 以 `env -u ANIME_POSE_MODEL` 執行 `npm run gallery` 並重新產生 `examples/wave-casual/`。驗證：`git status --short previews/ examples/` 只列出既有檔案的修改（五張預覽圖與 `examples/wave-casual/` 的八個檔案），沒有新增檔案。

## 4. 人工審查

- [ ] 4.1 依 D6 渲染五種手勢的右手並建立 `openspec/changes/fix-mannequin-thumb-and-hand-presets/review.md`。驗證：`review.md` 列出的十個圖片路徑都存在，D5 若有重新計算的常數也已列出；結論由使用者填寫。

## Workflow follow-up

- 使用者在 `review.md` 要求調整角度時，只修改 `presetAngles`，再重做 3.2、3.3 與 4.1。
- 使用者接受後歸檔本變更並執行 `npm run spec`，之後才開始實作 `add-vroidpose-import`。
