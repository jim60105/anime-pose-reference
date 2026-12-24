# Tasks

## 1. 套用調整

- [x] 1.1 新增 `src/edits.ts`，匯出 `src/ik.ts` 的 `chains`，在 `src/pose.ts` 匯出骨骼結構並新增 `documentJson`。新增 `test/studio-saving.test.mjs`，測試欄位順序保留、輸入不被修改、手指只寫入單節、繼承的雙腕只解除左腕、解除最後一個目標得到 `{}`、只調整手掌時保留目標、字串中的方括號不受格式化影響。執行 `npm run build && node --test test/studio-saving.test.mjs`，全部通過。
- [x] 1.2 新增 `src/job.ts` 並讓 `src/cli.ts` 使用 `poseJob`。執行 `node --test test/render.test.mjs`，全部通過，CLI 行為不變。

## 2. 寫入介面

- [x] 2.1 在 `src/studio/server.ts` 加入請求檢查、已知紀錄的 `Map` 與循序佇列。以假的 `render` 測試 401、403、415、413、400、404，並在每種情形後比對姿勢檔位元組不變。執行 1.1 的命令，全部通過。
- [x] 2.2 實作 `POST /save` 與姿勢庫的衍生檔。測試姿勢檔或父姿勢改變後回傳 409、兩個同版本請求只有一個成功、符號連結保留、檔案權限保留、紀錄被清理後仍可儲存、內建姿勢兩次產生不同檔案且通過 `validate`。測試只在暫存的 `ANIME_POSE_STUDIO_DIR` 建立檔案，結束後 `git status --short poses` 無輸出。重跑 1.1 的命令，全部通過。

## 3. 重拍

- [x] 3.1 實作 `POST /preview` 與儲存後重拍。以假的 `render` 測試未儲存的重拍不新增紀錄也不改檔，儲存成功新增來源為 `studio` 的紀錄，渲染失敗時回應含 `previewError` 且紀錄沒有圖片。檢查傳給假 `render` 的姿勢，確認未儲存的重拍也解除左腕目標。將紀錄目錄改為無法寫入後儲存內建姿勢，確認 `state.current.path` 指向新檔。另以真實瀏覽器儲存一次左臂角度，解除左腕目標後重新出圖，確認關節位置與送出的角度相符，誤差不超過 0.001 公尺。重跑 1.1 的命令，全部通過。
- [x] 3.2 在 `README.md` 說明寫回規則、衝突、衍生檔位置與 IK 目標解除，在 `AGENTS.md` 加入 `src/edits.ts` 與 `src/job.ts` 的職責。

## 4. 整合

- [x] 4.1 執行 `npm test` 與 `npx openspec validate add-pose-studio-saving --strict`，結束狀態皆為 0。
