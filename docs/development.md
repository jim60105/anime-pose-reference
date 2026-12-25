# 開發與規格

## 建置與測試

```bash
npm test
npm run gallery
npm run spec
npx openspec list --specs
```

`npm test` 會重新建置程式、Schema 和測試人偶，執行單元測試與無頭整合測試，最後以嚴格模式檢查 OpenSpec。若只想測試姿勢輸入，可在建置後執行 `node --test test/pose.test.mjs`。未指定自訂模型時，`npm run gallery` 會重建[姿勢庫](pose/library.md)的預覽圖。圖庫輸出的 PNG 由 Git 忽略，儲存庫只提交 AVIF。執行圖庫前先以 `rm -f previews/*.png` 清除舊的 PNG，以免已刪除或改名的姿勢留下舊圖。重建後，在 `previews/` 目錄內以 [format-converter.sh](https://github.com/jim60105/sd-image-format-converter) 轉換受影響姿勢的圖片，例如 `format-converter.sh 'wave-casual.png' .avif`。以 `extends` 繼承所改姿勢的其他姿勢也算受影響；人偶、光源或渲染程式改變時，以 `'*.png'` 轉換全部圖片。這支工具需要 ImageMagick 與 ExifTool 12.81 以上版本，它會覆寫同名的 AVIF，並對每個檔案印出可以忽略的 `Warning: No writable tags set`。刪除內建姿勢時，一併刪除 `previews/` 下同名的 PNG 與 AVIF。

## 行為規格

目前的行為規格記錄在 [pose-contract](https://github.com/jim60105/anime-pose-reference/blob/master/openspec/specs/pose-contract/spec.md)、[headless-runtime](https://github.com/jim60105/anime-pose-reference/blob/master/openspec/specs/headless-runtime/spec.md)、[reference-output](https://github.com/jim60105/anime-pose-reference/blob/master/openspec/specs/reference-output/spec.md)、[pose-studio](https://github.com/jim60105/anime-pose-reference/blob/master/openspec/specs/pose-studio/spec.md)。新增功能時執行 `npx openspec new change <name>`，再依照 `npx openspec status --change <name>` 的指示建立提案、設計、差異規格及工作清單。完成後執行 `npm test` 與 `npx openspec archive <name>`，再跑一次 `npm run spec`。

## 文件網站

說明文件放在 `docs/`，以 [docsify](https://docsify.js.org/) 在瀏覽器中直接呈現 Markdown，不需建置。修改後在專案根目錄執行以下指令，再開啟 `http://localhost:3000` 預覽：

```bash
python3 -m http.server 3000 --directory docs
```

新增頁面時，在 `docs/_sidebar.md` 加入連結。側邊欄的連結以 `/` 開頭，頁面之間則使用相對路徑，讓連結在 GitHub 上也能開啟。

文件中的範例圖取自 GitHub 上 `master` 分支的 `examples/` 與 `previews/`，由 jsDelivr 提供。重建圖片（預覽圖須轉成 AVIF）並推送後，網站會在 CDN 快取更新後顯示新圖。
