# 姿勢庫

專案內建五份姿勢，可以直接以 ID 出圖，也可以在[自訂姿勢](format.md)的 `extends` 指定 ID 來繼承。點選圖片可放大四視圖。

| 四視圖 | 姿勢 ID | 說明 |
| --- | --- | --- |
| ![站姿四視圖](https://cdn.jsdelivr.net/gh/jim60105/anime-pose-reference@master/previews/standing-neutral.png ':size=200') | [`standing-neutral`](https://github.com/jim60105/anime-pose-reference/blob/master/poses/standing-neutral.json) | 自然站姿，用來檢查全身比例與服裝輪廓。 |
| ![坐姿四視圖](https://cdn.jsdelivr.net/gh/jim60105/anime-pose-reference@master/previews/seated.png ':size=200') | [`seated`](https://github.com/jim60105/anime-pose-reference/blob/master/poses/seated.json) | 坐姿，從側前方檢視膝蓋和大腿的縮短透視，畫面不含椅子。 |
| ![回頭四視圖](https://cdn.jsdelivr.net/gh/jim60105/anime-pose-reference@master/previews/look-back.png ':size=200') | [`look-back`](https://github.com/jim60105/anime-pose-reference/blob/master/poses/look-back.json) | 從背側回頭，用來檢視肩線和頸部扭轉。 |
| ![揮手四視圖](https://cdn.jsdelivr.net/gh/jim60105/anime-pose-reference@master/previews/wave-casual.png ':size=200') | [`wave-casual`](https://github.com/jim60105/anime-pose-reference/blob/master/poses/wave-casual.json) | 右手張掌招呼，用來檢查指節、手腕與臉部的間距。 |
| ![叉腰四視圖](https://cdn.jsdelivr.net/gh/jim60105/anime-pose-reference@master/previews/hands-on-hips.png ':size=200') | [`hands-on-hips`](https://github.com/jim60105/anime-pose-reference/blob/master/poses/hands-on-hips.json) | 雙手叉腰，用來檢查手肘外張與腰線，接觸點須依模型微調。 |

執行 `node dist/cli.js list` 可列出所有 ID。用法見[調整姿勢與批次出圖](../workflow.md)。
