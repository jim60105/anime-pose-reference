# 開發與規格

## 建置與測試

```bash
npm test
npm run gallery
npm run spec
npx openspec list --specs
```

`npm test` 會重新建置程式、Schema 和測試人偶，執行單元測試與無頭整合測試，最後以嚴格模式檢查 OpenSpec。若只想測試姿勢輸入，可在建置後執行 `node --test test/pose.test.mjs`。未指定自訂模型時，`npm run gallery` 會重建[姿勢庫](pose/library.md)的預覽圖。

## 行為規格

目前的行為規格記錄在 [pose-contract](https://github.com/jim60105/anime-pose-reference/blob/master/openspec/specs/pose-contract/spec.md)、[headless-runtime](https://github.com/jim60105/anime-pose-reference/blob/master/openspec/specs/headless-runtime/spec.md)、[reference-output](https://github.com/jim60105/anime-pose-reference/blob/master/openspec/specs/reference-output/spec.md)、[pose-studio](https://github.com/jim60105/anime-pose-reference/blob/master/openspec/specs/pose-studio/spec.md)。新增功能時執行 `npx openspec new change <name>`，再依照 `npx openspec status --change <name>` 的指示建立提案、設計、差異規格及工作清單。完成後執行 `npm test` 與 `npx openspec archive <name>`，再跑一次 `npm run spec`。

## 文件網站

說明文件放在 `docs/`，以 [docsify](https://docsify.js.org/) 在瀏覽器中直接呈現 Markdown，不需建置。修改後在專案根目錄執行以下指令，再開啟 `http://localhost:3000` 預覽：

```bash
python3 -m http.server 3000 --directory docs
```

新增頁面時，在 `docs/_sidebar.md` 加入連結。側邊欄的連結以 `/` 開頭，頁面之間則使用相對路徑，讓連結在 GitHub 上也能開啟。

文件中的範例圖取自 GitHub 上 `master` 分支的 `examples/` 與 `previews/`，由 jsDelivr 提供。重建圖片並推送後，網站會在 CDN 快取更新後顯示新圖。
