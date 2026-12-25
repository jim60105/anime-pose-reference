# 指定手腕或腳踝的位置

把以下姿勢存成 `waist.json`。這個例子把左腕目標放在髖部左方 16 公分、上方 6 公分、前方 7 公分處，手肘朝外側偏後方彎曲。

```json
{
  "schemaVersion": "1.0",
  "id": "waist",
  "extends": "standing-neutral",
  "ikTargets": {
    "leftWrist": { "relativeTo": "hips", "offset": [0.16, 0.06, 0.07], "poleDirection": [1, 0, -0.4] }
  }
}
```

`ikTargets` 可以指定 `leftWrist`、`rightWrist`、`leftAnkle`、`rightAnkle`。`offset` 是相對於 `hips` 或 `chest` 的位移，單位為公尺。`poleDirection` 指定手肘或膝蓋的彎曲方向，不能是零向量。這兩個向量都會跟著 `relativeTo` 指定的骨骼旋轉。

省略 `ikTargets` 時，姿勢沿用父姿勢的整組目標。指定 `ikTargets` 時，新的一組目標會整組取代舊目標，寫成 `{}` 即可清空。`mirror` 會交換左右目標，並反轉這兩個向量的 X 分量。

## 求解方式

`validate` 不載入模型，所以無法判斷目標是否可達。`preview` 和 `render` 會先套用各骨骼的局部角度，也就是正向運動學（FK），再依模型的骨骼長度，以反向運動學（IK）求解手臂的上臂與前臂，或腿部的大腿與小腿。手腕與腳踝的局部旋轉維持不變。目標超出肢體能到達的範圍時，手腕或腳踝會停在最接近目標的位置，程式不會拉長骨骼。檢查角度限制前，程式會從代表相同旋轉的角度中選出最符合限制的一組，以免把手肘彎曲超過 90 度的姿勢誤判為超出限制。加上 `--clamp` 時，程式也會截斷求解後超出限制的角度，但截斷後不會重新求解，因此手腕或腳踝可能偏離目標。

## 檢查求解結果

`report.json` 與 `keypoints.json` 的 `ik` 欄位以 `lengthsM` 記錄上下兩節骨骼的長度，以 `reachable` 記錄肢體在這組骨骼長度下能否到達目標，目標太遠或太近都可能無法到達。`targetM` 與 `actualM` 是貼地後的世界座標，分別代表原本的目標與實際的關節中心，`errorM` 則是兩點的距離。長度、座標與距離的單位皆為公尺。即使目標可達，角度限制或模型本身的約束仍可能造成誤差。即使關節中心對準目標，手掌表面也不一定碰到身體，請在四視圖檢查手掌與腰側的間隙。

```sh
node dist/cli.js preview waist.json --out out/waist-check
node dist/cli.js render waist.json --svg-reference --hand-detail --out out/waist
node dist/cli.js validate out/waist/resolved.json
node dist/cli.js render out/waist/resolved.json --svg-reference --out out/replay
```

姿勢含有 `ikTargets` 目標時，`render` 會另存 `resolved.json`。這份姿勢檔只含局部角度，不含 IK 目標。程式已將內建手勢展開為指骨角度，相機、位移與貼地設定則保留原值。以這份檔案重新出圖時，請使用同一個模型，且不要再加 `--clamp`。其他模型的骨骼長度不同，因此改用其他模型時，請以原本含目標的姿勢重新求解。
