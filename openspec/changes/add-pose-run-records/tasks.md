# Tasks

## 1. 姿勢來源

- [x] 1.1 依 `design.md` 的「姿勢來源」在 `src/pose.ts` 新增 `PoseSource`、`locatePose`、`parseSource`、`readSource`，改寫 `readPose` 與 `loadPose`。在 `test/pose.test.mjs` 以暫存父子文件測試：`path` 為實際路徑、`raw` 保留原欄位順序、只改父姿勢時 `version` 改變、內容不變時 `version` 相同，並保留既有循環繼承測試。執行 `npm run build && node --test test/pose.test.mjs`，全部通過。

## 2. 執行紀錄

- [x] 2.1 依「紀錄格式」新增 `src/runs.ts`。新增 `test/runs.test.mjs`，每項測試以暫存目錄設定 `ANIME_POSE_STUDIO_DIR`，涵蓋寫入與讀回、同一 `mode` 達 21 筆時只移除該 `mode` 最舊一筆、由新到舊排序、略過損壞的 `run.json`、拒絕含 `../` 的 ID、目錄不存在時回傳空陣列、`image` 與參數不一致時拋錯。執行 `npm run build && node --test test/runs.test.mjs`，全部通過。

## 3. CLI 接入

- [ ] 3.1 依「CLI 接入」修改 `src/cli.ts` 與 `test/render.test.mjs` 的共用 `env`。在 `test/render.test.mjs` 新增測試：分別執行 `preview` 與 `render`，比對紀錄圖片與輸出檔位元組相同，從另一個工作目錄以相對路徑執行時 `poseFile` 正確，無效姿勢不新增紀錄，將 `ANIME_POSE_STUDIO_DIR` 指向普通檔案時指令成功且 stderr 含「執行紀錄寫入失敗」。執行 `npm run build && node --test test/render.test.mjs`，全部通過。
- [ ] 3.2 在 `README.md` 的「產物」說明紀錄位置、兩種指令各保留 20 筆與 `ANIME_POSE_STUDIO_DIR`，在 `AGENTS.md` 的架構段落加入 `src/runs.ts`。依文件執行一次 `node dist/cli.js preview wave-casual --out out/check`，確認 `out/.studio/runs/` 新增一筆且 `git status --short` 未列出它。

## 4. 整合

- [ ] 4.1 執行 `npm test` 與 `npx openspec validate add-pose-run-records --strict`，結束狀態皆為 0。
