# 在彩圖上編輯骨架

```sh
node dist/cli.js render wave-casual --svg-reference -o out/svg-pose-reference
```

`render` 加上 `--svg-reference` 後，除了原有的六張圖與 `keypoints.json`，還會輸出合成圖 `skeleton-overlay.png` 和透明圖層 `skeleton.svg`。這個選項可以搭配 `--style`、`--normal-x`、`--normal-y` 使用，`preview` 則不接受。

## 圖層對齊與選取

將 SVG 以原尺寸疊在 `color.png` 上，並對齊左上角。兩者的寬高相同，座標以像素為單位，X 向右、Y 向下。骨架的連線放在 `edges` 群組（例如 `edge-leftLowerArm-leftHand`），關節則放在上層的 `joints` 群組（例如 `joint-leftHand`），可依這些 ID 選取。左右以角色本身為準。手臂和手指的連線共用同一個手腕關節點。

估算點帶有 `data-estimated="true"`。關節點缺失、深度無效或超出畫面時，程式會略過該點與相連的連線，也不會越過該點把前後兩點連起來。落在畫面邊界上的點會保留，超出畫布的筆畫則會被裁切。骨架標示的是關節中心，預設不判斷遮擋（見[依遮擋狀態描線](occlusion.md)），也不一定貼合衣物輪廓。

## 核對輸出檔案

重新執行時，程式會覆寫同名檔案。若先前執行時使用了其他選項，這次沒有選用，當時產生的檔案仍會留在目錄中。請以成功回應中的 `files` 確認本次輸出的檔案。若缺少指定的輸出，或 SVG 序列化、解碼、寫檔失敗，指令會以非零狀態結束，輸出目錄中可能留下部分檔案。
