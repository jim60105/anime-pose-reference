# Tasks

## 1. 角色目錄與使用方式

- [ ] 1.1 依設計新增 `characters/.gitignore`，保留根目錄 `.gitignore` 與 `models/studio.vrm`。更新 `README.md`「試姿與批次操作」段落，說明 `characters/`、`--model`、`ANIME_POSE_MODEL` 與圖庫的第一個位置參數。使用 `git check-ignore -q --` 分別驗證 `characters/probe.vrm`、`characters/.private`、`characters/nested/probe.json` 和 `out/private-probe/result.json`，四次皆須回傳 0。加入忽略規則至索引後，`git ls-files -- characters out` 只應列出 `characters/.gitignore`。

## 2. 自訂模型圖庫輸出

- [ ] 2.1 依設計更新 `scripts/gallery.mjs` 的路徑選擇與建目錄時機；參數錯誤須在啟動瀏覽器前回報。保留第一個位置參數優先於 `ANIME_POSE_MODEL` 的順序，以及原本的圖庫迴圈。同步更新 `HANDOFF.md` §2，納入設計的「§2 本機驗收」指令與人工檢查項目；不改動其他節。README 補上圖庫第二個位置參數及上層目錄必須存在的說明。
- [ ] 2.2 新增 `test/gallery.test.mjs`。使用 Node 測試執行器在獨立暫存工作目錄呼叫圖庫程式，清除繼承的 `ANIME_POSE_MODEL` 並將 `ANIME_POSE_CHROMIUM` 指向不存在的本機檔案，驗證兩種拒絕都發生在嘗試啟動瀏覽器前。傳入內建 VRM 路徑並讓第二個參數指向含有哨兵檔的既有目錄，驗證非零狀態、`EEXIST` 與哨兵檔未變；傳入空第一個參數、未設定模型變數時，驗證非零狀態、須指定模型的錯誤，以及指定目錄與 `previews/` 皆未建立。用 `npm run build` 準備匯入模組後，執行 `node --test test/gallery.test.mjs`。測試不使用私人資產。

## 3. §2 本機整合驗收

- [ ] 3.1 由有權存取模型的人在本機設定 `MODEL`，以原位路徑執行設計的「§2 本機驗收」。完成圖庫每項姿勢的 PNG、JSON 與欄位檢查，以及單張預覽、正式渲染、材質與姿勢檢查。比對取消環境變數後的內建人偶，確認 `previews/` 未變、驗收產物受 Git 忽略且不在索引。必要時只在本次忽略目錄新增衍生姿勢並重驗。通過狀態可回報，模型資訊、路徑及產物須留在本機。
