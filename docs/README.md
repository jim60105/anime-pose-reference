# anime-pose-reference

anime-pose-reference 讓 AI 自己擺好 3D 人偶的姿勢，產生描繪 SVG 用的人體參考圖。它是一支在 Linux 無頭環境執行的 CLI，以 JSON 調整 VRM 模型的姿勢，先輸出四視圖供檢查，再以相同的相機設定輸出參考圖。專案附有可重建的 [Studio 關節人偶](https://github.com/jim60105/anime-pose-reference/blob/master/models/README.md)，不需準備其他模型即可離線調整姿勢。

```bash
npx skills add https://github.com/jim60105/anime-pose-reference
```

以上指令會將它安裝為 AI 的 skill。安裝後直接請 AI 畫圖即可，詳見[安裝與第一張圖](getting-started.md)。

## 為什麼需要這個專案

請 AI 直接繪製人物 SVG 時，它很難一次畫對肢體，手腳的比例、關節位置與前後關係都容易出錯。提供參考圖可以改善結果，但每換一個姿勢，就得重新尋找合適的圖片。

我做這個專案，是為了讓 AI 自己產生參考圖。AI 以 JSON 調整一具固定的 3D 人偶，從四視圖檢查姿勢，再輸出彩圖、骨架與手部特寫，然後照著這些圖描繪 SVG。骨架與肢體比例都取自同一個 3D 模型，因此 AI 描線時有準確的位置可以依循，不必憑空推測人體結構。

## 從姿勢到 SVG

1. AI 依照 [SKILL.md](https://github.com/jim60105/anime-pose-reference/blob/master/SKILL.md) 的說明，從[姿勢庫](pose/library.md)挑選相近的姿勢，再撰寫[姿勢檔](pose/format.md)調整關節與相機。
2. AI 執行 `preview` 產生四視圖與檢查報告，反覆修正到姿勢自然為止。
3. 若有需要手動調整的地方，使用者可以在 [Pose Studio](studio/overview.md) 網頁拖曳關節並儲存，AI 會從儲存後的姿勢接續修改。
4. AI 執行以下指令，輸出六種參考圖、[SVG 骨架](output/skeleton-svg.md)與[手部特寫](output/hand-detail.md)，並標示[被遮擋的線段](output/occlusion.md)。
5. AI 以彩圖為底、骨架為準描繪 SVG，再把手部的描線縮小放回原圖。

```bash
node dist/cli.js render wave-casual --svg-reference --hand-detail --skeleton-occlusion -o out/reference
```

骨架標示的是關節中心，不一定貼合衣物輪廓，因此外形仍以彩圖為準。內建人偶沒有頭髮與衣物，若角色的服裝或髮型會影響輪廓，可以[改用自己的 VRM 模型](workflow.md#使用其他模型)。

## 輸出範例

以下六張圖由內建姿勢 `wave-casual` 產生，採用同一部相機與相同的解析度，因此可以直接疊合。各通道的數值定義見[輸出檔案](output/files.md)。

| 彩圖 | 深度 | 法線 |
| --- | --- | --- |
| ![彩圖](https://cdn.jsdelivr.net/gh/jim60105/anime-pose-reference@master/examples/wave-casual/color.png) | ![深度](https://cdn.jsdelivr.net/gh/jim60105/anime-pose-reference@master/examples/wave-casual/depth.png) | ![法線](https://cdn.jsdelivr.net/gh/jim60105/anime-pose-reference@master/examples/wave-casual/normal.png) |
| **剪影** | **骨架** | **部位** |
| ![剪影](https://cdn.jsdelivr.net/gh/jim60105/anime-pose-reference@master/examples/wave-casual/silhouette.png) | ![骨架](https://cdn.jsdelivr.net/gh/jim60105/anime-pose-reference@master/examples/wave-casual/openpose.png) | ![部位](https://cdn.jsdelivr.net/gh/jim60105/anime-pose-reference@master/examples/wave-casual/part_id.png) |

## 依需求選擇文件

| 需求 | 頁面 |
| --- | --- |
| 安裝工具並產生第一張圖 | [安裝與第一張圖](getting-started.md) |
| 重用瀏覽器來加快多輪調整，或改用自己的 VRM 模型 | [調整姿勢與批次出圖](workflow.md) |
| 撰寫姿勢檔，設定骨骼角度、手勢與相機 | [自訂姿勢](pose/format.md) |
| 讓手腕或腳踝到達指定位置 | [指定手腕或腳踝的位置](pose/ik.md) |
| 挑選內建姿勢作為起點 | [姿勢庫](pose/library.md) |
| 將骨架以 SVG 圖層疊在彩圖上 | [在彩圖上編輯骨架](output/skeleton-svg.md) |
| 描繪手部細節，再放回原圖 | [放大手部並將描線放回原圖](output/hand-detail.md) |
| 分辨骨架中被遮擋的線段 | [依遮擋狀態描線](output/occlusion.md) |
| 在網頁查看並手動調整 AI 正在操作的姿勢 | [在瀏覽器查看姿勢](studio/overview.md) |
| 從其他電腦連線到 Pose Studio | [連線與安全性](studio/connection.md) |
| 修改程式或行為規格 | [開發與規格](development.md) |
