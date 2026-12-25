# Tasks

## 1. IK 輔助函式

- [x] 1.1 依 `design.md` 在 `src/ik.ts` 新增 `clampToPlane`、`bendDirection`、`targetFromWorld`。在 `test/ik.test.mjs` 以固定種子的隨機姿勢測試三個固定軸與兩種 VRM 版本：接上 `applyIK` 後第三軸偏移與末端誤差小於 1e-9 公尺，涵蓋過遠、過近、平面分量為零、肢體打直與旋轉後的髖部。執行 `npm run build && node --test test/ik.test.mjs`，全部通過。

## 2. 視角

- [ ] 2.1 在 `src/studio/viewport.ts` 加入四種視角與切換按鈕。新增 `test/studio-dragging.test.mjs`，以 `connectBackend()` 的瀏覽器測試切換後 `data-world` 不變、未儲存的調整保留、返回 3D 時標記投影位置恢復，以及 2D 視角拖曳空白處不旋轉視角。執行 `npm run build && node --test test/studio-dragging.test.mjs`，全部通過。

## 3. 拖曳

- [ ] 3.1 依「拖曳流程」實作直接拖曳。測試以 `grounding: none` 的姿勢在三個 2D 視角拖曳手腕，確認固定軸變化不超過 0.001 公尺，另外兩軸改變，拖到範圍外時仍成立。另測 3D 斜向拖曳時 `hips` 標記的投影位置不動、側面視角中重疊的左右腕會選到較近的一側、一次復原、打直手臂與腿的彎曲方向、已有左腕目標時按下不跳動且只解除左腕。以 `--clamp` 紀錄將左肘彎到 120 度，確認沒有錯誤的超限警告，手臂未變形。以 `grounding: auto` 的姿勢向下拖曳最低的腳踝，確認放開前 `hips` 的世界座標不變。以 VRM 0.x 測試模型重複一次正面拖曳。重跑 2.1 的命令，全部通過。
- [ ] 3.2 加入工具切換、單軸控制與快速鍵。測試 X 軸控制只改變 X、2D 視角沒有固定軸控制、移動工具選取頭部時顯示旋轉控制，2D 視角的旋轉工具仍有三個旋轉環。以 `grounding: auto` 的姿勢拖曳腳踝並儲存，再執行 CLI `preview`，網頁與 `report.json` 的關節相差不超過 0.001 公尺。重跑 2.1 的命令，全部通過。
- [ ] 3.3 在 `README.md` 說明四種視角、工具、快速鍵、解除 IK 目標與放開後貼地。逐條照文件操作一次，結果與說明相符。

## 4. 整合

- [ ] 4.1 執行 `npm test` 與 `npx openspec validate add-studio-limb-dragging --strict`，結束狀態皆為 0。
- [ ] 4.2 以內建人偶與一個本機 VRM 手動拖曳，依「人工檢視紀錄」填寫 `out/studio-review.md`，不提交本機產物。
