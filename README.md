<div align="center">

# anime-pose-reference

**讓 AI 自己擺好 3D 人偶的姿勢，產生描繪 SVG 用的人體參考圖**

[![License: AGPL-3.0-or-later](https://img.shields.io/badge/license-AGPL--3.0--or--later-0e7178)](LICENSE)
[![Node.js 24+](https://img.shields.io/badge/Node.js-24%2B-435059)](.nvmrc)
[![Platform: Linux](https://img.shields.io/badge/platform-Linux-435059)](docs/getting-started.md)

[說明文件](https://jim60105.github.io/anime-pose-reference/) · [安裝](#安裝) · [姿勢庫](docs/pose/library.md) · [Agent Skill](SKILL.md)

</div>

## 安裝

```bash
npx skills add https://github.com/jim60105/anime-pose-reference
```

安裝後直接請 AI 畫圖，例如「用 anime-pose-reference 產生參考圖，畫一張揮手的人物 SVG」。AI 第一次使用時會自行安裝相依套件並建置，過程需要網路。執行環境為 Linux，並需要 Node.js 24 以上版本與 npm。

## 輸出範例

| 彩圖 | 深度 | 法線 | 剪影 | 骨架 | 部位 |
| :---: | :---: | :---: | :---: | :---: | :---: |
| ![彩圖](examples/wave-casual/color.png) | ![深度](examples/wave-casual/depth.png) | ![法線](examples/wave-casual/normal.png) | ![剪影](examples/wave-casual/silhouette.png) | ![骨架](examples/wave-casual/openpose.png) | ![部位](examples/wave-casual/part_id.png) |

## 為什麼需要這個專案

請 AI 直接繪製人物 SVG 時，它很難一次畫對肢體，手腳的比例、關節位置與前後關係都容易出錯。提供參考圖可以改善結果，但每換一個姿勢，就得重新尋找合適的圖片。

我做這個專案，是為了讓 AI 自己產生參考圖。AI 以 JSON 調整一具固定的 3D 人偶，從四視圖檢查姿勢，再輸出彩圖、骨架與手部特寫，然後照著這些圖描繪 SVG。骨架與肢體比例都取自同一個 3D 模型，因此 AI 描線時有準確的位置可以依循，不必憑空推測人體結構。

## 運作方式

1. AI 依照 [SKILL.md](SKILL.md) 的說明，挑選相近的內建姿勢，再以 JSON 調整關節與相機。
2. AI 執行 `preview` 產生四視圖與檢查報告，反覆修正到姿勢自然為止。
3. 若有需要手動調整的地方，使用者可以在 [Pose Studio](docs/studio/overview.md) 網頁拖曳關節並儲存，AI 會從儲存後的姿勢接續修改。
4. AI 執行 `render` 輸出參考圖，再依彩圖與骨架描繪 SVG。

[輸出範例](#輸出範例)的六張圖就是 `render` 的輸出，採用同一部相機與相同的解析度，因此可以直接疊合。這支 CLI 在 Linux 無頭環境執行，並附有 [Studio 關節人偶](models/README.md)，安裝完成後不需準備其他模型，即可離線出圖。

## 功能

- **姿勢檔**以 JSON 描述骨骼角度、手勢與相機，並支援繼承與左右鏡射。編輯器可依 [JSON Schema](schemas/pose.v1.schema.json) 檢查內容。
- **反向運動學**依模型的骨骼長度計算四肢角度，讓手腕或腳踝到達指定位置，並在報告中列出誤差。
- **SVG 骨架**可疊在彩圖上編輯，也能標示連線的遮擋狀態。手部另可輸出放大四倍的特寫，供描繪細節後放回原圖。
- **Pose Studio** 是在瀏覽器操作的網頁，會跟隨 AI 最近一次出圖的姿勢。使用者可以拖曳關節，再把調整存回姿勢檔，讓 AI 接續修改。

## 直接使用 CLI

不透過 AI 也能自行操作。若系統已安裝 Chromium，可略過 `npx playwright install chromium`。

```bash
git clone https://github.com/jim60105/anime-pose-reference.git
cd anime-pose-reference
npm ci
npx playwright install chromium
npm run build

node dist/cli.js preview wave-casual   # 四視圖與檢查報告，寫入 out/preview/
node dist/cli.js render wave-casual    # 六種參考圖，寫入 out/render/
```

若要改用自己的模型，在 `preview` 和 `render` 加上 `--model /path/to/avatar.vrm`。接著可以參考[自訂姿勢](docs/pose/format.md)，撰寫第一份姿勢檔。

## 指令

| 指令 | 用途 |
| --- | --- |
| `list` | 列出內建姿勢 |
| `validate` | 檢查姿勢檔，不載入模型 |
| `mirror` | 交換姿勢的左右兩側，存成新檔 |
| `import` | 將 VRoid Studio 的 .vroidpose 轉成姿勢檔 |
| `preview` | 產生四視圖與檢查報告 |
| `render` | 輸出六種參考圖與關節座標 |
| `studio` | 啟動 Pose Studio 網頁 |
| `worker` | 啟動常駐行程，重用同一個瀏覽器 |
| `doctor` | 檢查 WebGL2 與實際使用的渲染器 |

執行 `node dist/cli.js help <指令>` 可查看各指令的選項。

## 說明文件

完整文件發布於 [jim60105.github.io/anime-pose-reference](https://jim60105.github.io/anime-pose-reference/)，原始檔位於 [`docs/`](docs/README.md)。

| 主題 | 內容 |
| --- | --- |
| 開始使用 | [安裝與第一張圖](docs/getting-started.md)、[調整姿勢與批次出圖](docs/workflow.md) |
| 姿勢 | [自訂姿勢](docs/pose/format.md)、[指定手腕或腳踝的位置](docs/pose/ik.md)、[匯入 VRoid Studio 姿勢](docs/pose/import.md)、[姿勢庫](docs/pose/library.md) |
| 參考圖 | [輸出檔案](docs/output/files.md)、[編輯骨架](docs/output/skeleton-svg.md)、[手部特寫](docs/output/hand-detail.md)、[遮擋狀態](docs/output/occlusion.md) |
| Pose Studio | [查看姿勢](docs/studio/overview.md)、[調整關節](docs/studio/joints.md)、[視角與移動工具](docs/studio/view-and-move.md)、[儲存與重拍](docs/studio/saving.md)、[API](docs/studio/api.md)、[連線與安全性](docs/studio/connection.md) |
| 專案 | [開發與規格](docs/development.md)、[授權](docs/license.md) |

## 開發

程式以 TypeScript、Zod、Three.js、[@pixiv/three-vrm](https://github.com/pixiv/three-vrm) 與 Playwright 實作。`npm test` 會重新建置、執行單元測試與無頭整合測試，並驗證 [OpenSpec 行為規格](openspec/specs/)。修改流程見[開發與規格](docs/development.md)。

## 授權

Copyright (C) 2026 Jim Chen

本專案採用 [GNU Affero General Public License v3.0 或更新版本](LICENSE)。內建人偶 `models/studio.vrm` 與另行載入的模型適用各自的授權，詳見[授權說明](docs/license.md)。
