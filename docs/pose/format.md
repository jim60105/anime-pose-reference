# 自訂姿勢

將下例存成專案根目錄的 `draft.json`，再以 `node dist/cli.js validate draft.json` 檢查。專案以同一套 Zod 定義推導 TypeScript 型別，並產生 JSON Schema（Draft 2020-12）。支援 JSON Schema 的編輯器能依 `$schema` 驗證文件結構，繼承鏈與相機位置則由 CLI 另行檢查。

```json
{
  "$schema": "./schemas/pose.v1.schema.json",
  "schemaVersion": "1.0",
  "id": "greeting",
  "extends": "wave-casual",
  "handPreset": { "right": "peace" },
  "bones": { "head": [-4, -5, -8], "rightIndexDistal": [0, 0, 3] },
  "camera": { "resolution": [1024, 1366] }
}
```

## 欄位說明

- CLI 解析 `extends` 時，先把它當成相對於目前 JSON 檔的路徑尋找檔案，找不到再比對內建姿勢 ID，繼承最多 32 層。合併時依骨骼名稱、左右手與相機欄位逐項覆蓋，向量值則整組取代。`handPreset` 套用內建手勢，若 `bones` 另外指定了指骨角度，則以 `bones` 為準。完整欄位範例見[站姿](https://github.com/jim60105/anime-pose-reference/blob/master/poses/standing-neutral.json)。
- `bones` 的角度以 T 姿勢為基準，代表各骨骼在局部座標中繞 X、Y、Z 軸旋轉的角度，單位為度。程式內部會將角度轉為四元數。座標軸以 +Y 為上、+Z 為前，角色的左方為 +X。
- `hipsOffset` 以公尺為單位指定全身位移。`grounding` 預設為 `auto`，程式會依變形後的最低頂點讓模型貼齊地面。若要保留垂直位移，請改用 `none`。
- `camera` 以 `position`、`target`、`focalLengthMm` 與 `resolution` 定義相機。Three.js 依 35 mm 的 `filmGauge` 將焦距換算為視角，這 35 mm 對應畫面長邊。`rollDeg` 預設為 0。`resolution` 的寬與高各限 32 至 4096 像素。
- `validate`、`preview`、`render` 都接受 `--limits limits.json` 指定角度限制，例如 `{"leftLowerLeg":{"x":[0,120]}}` 會取代左小腿的預設限制。角度超出限制時，程式預設只發出警告，加上 `--clamp` 才會把角度截斷到範圍內。角度限制只是經驗法則，姿勢通過檢查後，手腳仍可能沒有碰到目標或發生穿模。
- `mirror` 交換姿勢的左右兩側，並將結果寫入新檔。新檔已展開繼承鏈，並保留原本的相機設定。
- `import` 將 VRoid Studio 的 `.vroidpose` 轉成一般的姿勢檔，欄位與上述說明相同，詳見[匯入 VRoid Studio 姿勢](import.md)。
