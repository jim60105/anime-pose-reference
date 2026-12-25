# 放大手部並將描線放回原圖

```sh
node dist/cli.js render wave-casual --hand-detail --svg-reference -o out/hand-detail-reference
```

`render --hand-detail` 依角色的左右側輸出 `hand-left.png`、`hand-left.svg` 和 `hand-right.png`、`hand-right.svg`。若不需要全圖骨架，省略 `--svg-reference` 即可，手部的 PNG 與 SVG 照常輸出。原有的六張圖與 `keypoints.json` 保持不變。`preview` 不接受 `--hand-detail`。

將同側的透明 SVG 對齊手部 PNG 的左上角，兩者都維持原尺寸。程式先從 `color.png` 裁出不含骨架的手部彩圖，再以最近鄰插值放大四倍。SVG 只畫該側的手腕和手指，並沿用全圖的關節名稱、連線名稱與估算標記。放大只會複製像素，不會增加細節。裁切範圍可能包含其他肢體，骨架也可能標出被遮擋的手指。

## 裁切範圍

SVG 根節點的 `data-x`、`data-y` 是原圖裁切起點 `(x0, y0)`，`data-width`、`data-height` 是原圖裁切寬高，單位均為像素。`data-scale` 為 `4`。程式在每一軸上取手腕與該側全部有效的手指關節（含估算指尖）的最小值與最大值，裁切範圍為 `[floor(min) - 8, floor(max) + 9)`，包含起點、不含終點，超出原圖的部分會被裁掉。這段邊距從關節中心起算。原圖解析度較高時，手腕圓點的半徑可能超過 8 像素，圓點邊緣會有一部分落在裁切範圍外。

## 換算回原圖座標

在手部圖層描線後，將圖層縮至 25%，再把左上角放到原圖的 `(x0, y0)`。若要逐點換算，以左上角為原點，X 向右、Y 向下，局部座標 `(u, v)` 在原圖的位置為 `(x0 + u / 4, y0 + v / 4)`。例如裁切起點為 `(105, 171)` 時，局部的 `(180, 320)` 對應原圖的 `(150, 251)`。

## 略過的手部

使用 `--hand-detail` 時，成功回應的 `skippedHands` 會列出略過的 `left` 或 `right` 及其原因。雙手都有輸出時，這個欄位為 `{}`。程式對每一側依序檢查下列條件：

- `missing-wrist` 表示手腕缺失、深度無效或位於畫面外。
- `insufficient-fingers` 表示該側沒有任何有效的指根關節，或所有指根關節的投影位置都與手腕重疊。拇指的指根關節為 `Metacarpal`，其餘四指為 `Proximal`。
- `too-large` 表示原圖裁切範圍的寬或高超過 1024 像素。

略過某一側時，指令仍會輸出其他圖檔，也不會刪除該側先前輸出的檔案，因此請依 `files` 取用本次輸出的檔案。若某一側未略過卻缺少 PNG 或 SVG，或編碼、寫檔失敗，指令會以非零狀態結束。
