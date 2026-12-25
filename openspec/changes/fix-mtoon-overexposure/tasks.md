# Tasks

所有指令都在本變更的工作目錄根目錄執行，不得重建或改動主簽出目錄的 `dist/`、`out/.studio/`，也不得停止使用者在 4178 埠執行的 studio。每個 shell 先執行下列設定，CLI 才不會連到其他簽出目錄的常駐 worker，也不會寫入使用者的執行紀錄：

```sh
export S=/tmp/fix-mtoon-overexposure   # keep the same path for 1.1 and 2.4
mkdir -p "$S/tmp"
export TMPDIR="$S/tmp" ANIME_POSE_STUDIO_DIR="$S/studio"
unset ANIME_POSE_MODEL
```

標示「自動」的工作可以只靠專案內容驗證；標示「本機資產」的工作需要 `characters/` 中的授權模型。使用者同意實作代理檢視這個模型的渲染結果，因此由實作代理執行。

## 1. 修改前的基準

- [x] 1.1 （自動）在修改任何 `src/` 檔案之前執行 `npm run build`，再執行 `node dist/cli.js render wave-casual --out "$S/before-vrm"`、`node dist/cli.js render wave-casual --style mannequin --out "$S/before-mannequin"` 與 `node dist/cli.js preview wave-casual --out "$S/before-preview"`。驗證：三個目錄都存在，`before-vrm` 內有 `color.png`、`silhouette.png`、`depth.png`、`normal.png`、`part_id.png`、`openpose.png`，`before-preview` 內有 `debug_sheet.png`。

- [x] 1.2 （本機資產，由實作代理執行）以 1.1 建置的未修改版本執行 `node dist/cli.js render standing-neutral --model <授權模型的絕對路徑> --out out/mtoon-before`，作為 3.2 目視比對的修改前彩圖。驗證：`out/mtoon-before/color.png` 存在，`git status --short` 不列出 `out/`。

## 2. 依模型材質切換光源

- [x] 2.1 （自動）依 `design.md` 的「程式契約 / `src/stage.ts`」修改 `Avatar` 型別與 `loadAvatar`，並新增匯出的 `usesMToon` 與 `selectLights`，`poseAvatar` 不修改。依「程式契約 / `src/browser.ts`」修改匯入與 `setPass`。`src/materials.ts`、`src/sheet.ts`、`src/studio/` 都不修改。驗證：`npm run build` 成功，`git diff --stat` 只列出 `src/stage.ts` 與 `src/browser.ts`。
- [x] 2.2 （自動）在 `test/vrm0-fixture.mjs` 的 `readGlb` 與 `writeGlb` 前加上 `export`，並照「程式契約 / `test/mtoon-fixture.mjs`」新增該檔。依「程式契約 / `test/mtoon-lighting.test.mjs`」新增四個測試。驗證：`node --test test/mtoon-lighting.test.mjs` 全部通過。另將 `src/stage.ts` 暫時改回單一 `standardLights` 的舊行為（例如讓 `usesMToon` 固定回傳 `false`）並重新建置，`MToon colour renders are not blown out` 與 `MToon detection covers mixed and VRM 0.x models` 都必須失敗。確認後還原並重新建置。
- [x] 2.3 （自動）依「程式契約 / `test/studio-viewer.test.mjs`」加入匯入與子測試 `an MToon model is lit without blowing out light colours`。驗證：`node --test test/studio-viewer.test.mjs` 全部通過，且 `pageErrors` 仍為空陣列。另將 `usesMToon` 暫時固定回傳 `false` 並重新建置，這個子測試必須失敗。確認後還原並重新建置。
- [x] 2.4 （自動）以 1.1 相同的三條指令輸出到 `"$S/after-vrm"`、`"$S/after-mannequin"`、`"$S/after-preview"`，再執行 `for d in vrm mannequin preview; do for f in "$S/before-$d"/*.png; do cmp "$f" "$S/after-$d/$(basename "$f")" || echo "DIFF $f"; done; done`。驗證：沒有任何 `DIFF` 輸出，內建人偶的 PNG 逐位元組相同。
- [x] 2.5 （自動）在 `README.md`「產物」表格中，把 `color.png` 列的用途改為「`--style vrm` 保留模型材質，模型含 MToon 材質時只用一盞強度 π 的方向光，否則以三點打光。`mannequin` 改用灰模，以三點打光」。在 `AGENTS.md` 中 `src/stage.ts` 那一項的結尾加上「模型含 MToon 材質時，`loadAvatar` 另加一盞強度 π 的方向光，並以 `selectLights` 切換：`--style vrm` 彩圖與網頁 3D 畫面使用模型的光源，替代材質的通道沿用三點光源。」驗證：`git diff README.md AGENTS.md` 只有這兩處修改，且都沒有提到 `characters/` 中的檔名或量測數字。

## 3. 整合驗證

- [x] 3.1 （自動）執行 `npm test`。驗證：建置、全部 Node.js 測試與 `openspec validate --all --strict` 都通過。`git status --short` 不含 `characters/`、`out/`，也沒有任何模型或渲染圖。
- [x] 3.2 （本機資產，由實作代理執行）依 `design.md` 的「目視審查：MToon 前後比對」，以本機授權 MToon 模型執行 `node dist/cli.js render standing-neutral --model <授權模型的絕對路徑> --out out/mtoon-check`，與 1.2 的 `out/mtoon-before/color.png` 比對，並在本工作目錄以 `node dist/cli.js studio --port <4178 以外的埠>` 開啟網頁比對。驗證：實作代理逐項確認審查項目都符合，輸出只留在 Git 忽略的 `out/`，未加入版本控制。

## Workflow follow-up

- 完成 3.2 的目視比對後，再歸檔本變更並執行 `npm run spec`。
