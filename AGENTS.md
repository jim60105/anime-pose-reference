# 專案維護

- 先閱讀 `openspec/specs/`。改動公開行為先建立 OpenSpec change，記錄 proposal、design、specs 和 tasks。實作後驗證並歸檔。
- 以繁體中文維護說明。保留 OpenSpec 結構標題、SHALL 和 WHEN/THEN。
- 修改 `src/pose.ts` 後用 `npm run build` 重建 Schema。不要手改產物或覆蓋私人模型。
- 以 `npm test` 檢查程式與規格。修改內建姿勢或人偶後執行 `npm run gallery` 並確認五個視圖檔。避免將私人模型的輸出納入版本管理。
- 操作與修姿流程見 `SKILL.md`，本機模型和下游校準見 `HANDOFF.md`。
