# Design

## Context

動機見 proposal.md。

- `src/generate.ts` 第 227 行起的手指迴圈中，每節指骨都只沿 X 軸前進，拇指從 `x = 0.024`、`z = 0.031` 開始，同樣沿 X 前進，所以在 T 姿勢與四指平行。VRM 1.0 的 T 姿勢規範（humanoid `tpose.md`）要求拇指位於 X 軸與 +Z 軸之間 45 度。
- `src/pose.ts` 的 `expand` 以公式產生手勢角度：四指為 `[0, sign·spread, −sign·curl]`，拇指為 `[0, sign·(spread + 0.55·curl), −sign·0.45·curl]`，左手 `sign = 1`、右手 `sign = −1`。`relaxed` 的四指彎曲都是 `[12, 18, 9]`，握拳類為 `[68, 86, 60]`。`src/job.ts`、`src/studio/server.ts`（`presetBones`）與日後的 VRoid 匯入都透過 `expand` 取得手勢角度。
- 使用者提供了 VRoid Studio 的右手截圖，在同一個符合 VRM 1.0 規範的模型上拍攝，模型與截圖都只留在本機、不提交。截圖包含六種手勢在強度 1.0 的手掌視角（手腕先轉 90 度）、強度 0.5 與 0.0 的 Grip 與 Thumbs Up，以及手臂下垂的側面視角。強度 0.0 時兩種手勢都是平直張開的手，0.5 時四指約為 1.0 的一半，符合 `add-vroidpose-import` 從 T 姿勢線性縮放的假設。
- 規劃時的觀察（目測，未量測）：在符合規範的模型上，舊的 `fist`、`peace`、`point` 拇指停在手側，VRoid 則橫跨彎起的四指；舊的 `relaxed` 拇指張得太開，VRoid 的 Natural 拇指靠近食指，四指彎曲由食指往小指遞增；舊的 `open` 拇指比 VRoid 的 Open 張開許多。

## Goals / Non-Goals

**Goals:**

- 人偶的拇指靜止方向符合 VRM 1.0 規範，讓同一組角度在人偶與符合規範的模型上擺出相近的手形。
- 五種手勢在符合規範的模型上與 VRoid 對應手勢大致相同，並保持左右對稱。

**Non-Goals:**

- 不改 `handPreset` 的種類、姿勢 Schema、角度限制或 `bones` 優先於手勢的規則。
- 不新增 VRoid 的 Beast Hand 或 Thumbs Up 手勢；比讚只在 `add-vroidpose-import` 中以指骨角度表示。
- 不調整四指的骨骼位置、長度或外形，也不重做其他身體部位。
- 不保證角度與 VRoid 內部數值相同（VRoid 沒有公開數值）。

## Decisions

### D1：人偶拇指沿 45 度排列

修改 `src/generate.ts`，照抄以下內容：

```ts
function oval(id: number, offset: Vec, radii: Vec, c = 0, yaw = 0) {
  const n = radii[0] < 0.03 ? 12 : 28;
  const geometry = new SphereGeometry(1, n, n / 2 + 2).scale(...radii);
  // Rotating by zero would still touch every vertex, so other parts keep their exact bytes.
  if (yaw) geometry.rotateY(yaw);
  add(id, geometry.translate(...offset), c);
}
```

手指迴圈與其前方改為：

```ts
const THUMB_DROP = -0.016; // thumb chain sits on the palm side, below the finger roots
// Thenar pad: bridges the palm and the lowered thumb root.
oval(wrist, [s * 0.026, THUMB_DROP * 0.6, 0.02], [0.024, 0.011, 0.014]);
for (const [i, name] of ['Thumb', 'Index', 'Middle', 'Ring', 'Little'].entries()) {
  // VRM 1.0 T-pose: the thumb points halfway between the outward X axis and +Z.
  const [dx, dz] = i === 0 ? [Math.SQRT1_2, Math.SQRT1_2] : [1, 0];
  let x = i === 0 ? 0.024 : 0.062;
  let z = [0.031, 0.023, 0.0075, -0.0085, -0.023][i];
  let parent = wrist;
  for (const [j, seg] of (i === 0
    ? ['Metacarpal', 'Proximal', 'Distal']
    : ['Proximal', 'Intermediate', 'Distal']
  ).entries()) {
    const len = [0.027, 0.02, 0.016][j] * [0.88, 1, 1.09, 1, 0.83][i];
    parent = bone(side + name + seg, parent, s * (0.57 + x), i === 0 ? 1.25 + THUMB_DROP : 1.25, z);
    oval(parent, [s * len * 0.5 * dx, 0, len * 0.5 * dz], [len * 0.64, 0.007, 0.007], 0, i === 0 ? (-s * Math.PI) / 4 : 0);
    x += len * dx;
    z += len * dz;
  }
}
```

- 四指的 `dx = 1`、`dz = 0`，計算結果與舊程式相同；只有拇指與新增的大魚際外形改變。`rotateY(−s·π/4)` 把沿 X 的橢球轉到 `(s, 0, 1)` 方向（左手 `s = 1`、右手 `s = −1`）。
- 拇指三節的 Y 座標從 `1.25` 改為 `1.25 + THUMB_DROP`，並新增大魚際（拇指根部）外形。理由：手掌外形 `oval(wrist, [s * 0.034, 0, 0], [0.042, 0.015, 0.032])` 比拇指（半徑 0.007）厚很多；若拇指與指根同高，`fist`、`peace`、`point` 只繞 Y 收拇指時會陷進手掌。規劃時在暫存目錄建置修改後的人偶並渲染，拇指往掌心側（−Y）移 0.016 公尺並加上大魚際後，三種手勢的拇指都露在手指外側，`relaxed` 與 `open` 的拇指也不再與手掌分離。拇指尖端約在前臂軸線前方 7 公分。外形是否自然列入 D6 的人工審查。
- 替代方案：保留平行拇指並把差異寫進手勢角度。不採用，因為角度只會在人偶上看起來正確，在符合規範的模型上仍然錯誤。

### D2：手勢改用左手角度表

在 `src/pose.ts` 以模組層級常數 `presetAngles` 取代 `expand` 內的公式，鍵依舊公式的輸出順序排列（拇指、食指、中指、無名指、小指，每指由近而遠），值為左手的 `[x, y, z]`（度）。右手取 `[x, −y, −z]`，並以 `|| 0` 去掉 `−0`。`expand` 的介面與合併規則（`{ ...presetBones, ...p.bones }`）不變：

```ts
export function expand(p: Pose) {
  const result: Pose['bones'] = {};
  for (const side of ['left', 'right'] as const) {
    const style = p.handPreset?.[side];
    if (!style) continue;
    for (const [joint, [x, y, z]] of Object.entries(presetAngles[style]))
      result[(side + joint) as Bone] = side === 'left' ? [x, y, z] : [x, -y || 0, -z || 0];
  }
  return { ...result, ...p.bones };
}
```

起始值如下（左手；Y 為張開，四指 Z 為負表示彎曲，拇指 Y 為正表示往四指方向收，Metacarpal 的 X 為正、Z 為負會把拇指抬離掌心）。實作時照抄這段程式碼，不要從其他格式轉寫：

```ts
const presetAngles: Record<z.infer<typeof preset>, Record<string, Vec>> = {
  relaxed: {
    ThumbMetacarpal: [0, 10, 0],
    ThumbProximal: [0, 15, 0],
    ThumbDistal: [0, 10, 0],
    IndexProximal: [0, -3, -8],
    IndexIntermediate: [0, 0, -10],
    IndexDistal: [0, 0, -6],
    MiddleProximal: [0, 0, -14],
    MiddleIntermediate: [0, 0, -20],
    MiddleDistal: [0, 0, -10],
    RingProximal: [0, 4, -30],
    RingIntermediate: [0, 0, -40],
    RingDistal: [0, 0, -22],
    LittleProximal: [0, 8, -42],
    LittleIntermediate: [0, 0, -50],
    LittleDistal: [0, 0, -28],
  },
  open: {
    ThumbMetacarpal: [0, 8, 0],
    ThumbProximal: [0, 0, 0],
    ThumbDistal: [0, 0, 0],
    IndexProximal: [0, -7, -3],
    IndexIntermediate: [0, 0, -2],
    IndexDistal: [0, 0, -1],
    MiddleProximal: [0, -2, -3],
    MiddleIntermediate: [0, 0, -2],
    MiddleDistal: [0, 0, -1],
    RingProximal: [0, 4, -3],
    RingIntermediate: [0, 0, -2],
    RingDistal: [0, 0, -1],
    LittleProximal: [0, 10, -3],
    LittleIntermediate: [0, 0, -2],
    LittleDistal: [0, 0, -1],
  },
  fist: {
    ThumbMetacarpal: [30, 20, -30],
    ThumbProximal: [0, 40, 0],
    ThumbDistal: [0, 30, 0],
    IndexProximal: [0, 0, -78],
    IndexIntermediate: [0, 0, -92],
    IndexDistal: [0, 0, -62],
    MiddleProximal: [0, 0, -78],
    MiddleIntermediate: [0, 0, -92],
    MiddleDistal: [0, 0, -62],
    RingProximal: [0, 0, -78],
    RingIntermediate: [0, 0, -92],
    RingDistal: [0, 0, -62],
    LittleProximal: [0, 0, -78],
    LittleIntermediate: [0, 0, -92],
    LittleDistal: [0, 0, -62],
  },
  peace: {
    ThumbMetacarpal: [20, 30, -40],
    ThumbProximal: [0, 50, 0],
    ThumbDistal: [0, 30, 0],
    IndexProximal: [0, -13, 0],
    IndexIntermediate: [0, 0, 0],
    IndexDistal: [0, 0, 0],
    MiddleProximal: [0, 11, 0],
    MiddleIntermediate: [0, 0, 0],
    MiddleDistal: [0, 0, 0],
    RingProximal: [0, 0, -78],
    RingIntermediate: [0, 0, -92],
    RingDistal: [0, 0, -62],
    LittleProximal: [0, 0, -78],
    LittleIntermediate: [0, 0, -92],
    LittleDistal: [0, 0, -62],
  },
  point: {
    ThumbMetacarpal: [30, 20, -30],
    ThumbProximal: [0, 40, 0],
    ThumbDistal: [0, 30, 0],
    IndexProximal: [0, -2, 0],
    IndexIntermediate: [0, 0, 0],
    IndexDistal: [0, 0, 0],
    MiddleProximal: [0, 0, -78],
    MiddleIntermediate: [0, 0, -92],
    MiddleDistal: [0, 0, -62],
    RingProximal: [0, 0, -78],
    RingIntermediate: [0, 0, -92],
    RingDistal: [0, 0, -62],
    LittleProximal: [0, 0, -78],
    LittleIntermediate: [0, 0, -92],
    LittleDistal: [0, 0, -62],
  },
};
```

- 擬合方式：規劃時以暫存腳本在符合規範的本機 VRM 上渲染右手（`rightHand: [-90, 0, 0]` 讓手掌朝向相機、相機在手前方 1 公尺、焦距 130 mm、`rollDeg: -40`、640 × 640），和同一模型的 VRoid 截圖逐一目測比對，調整兩輪。先確認軸向：右手拇指的 Proximal 與 Distal 以 −Y 旋轉會收到四指上方（左手為 +Y），Metacarpal 的 −Y 讓拇指往四指靠攏，+Z 則讓拇指離開四指。
- `fist`、`peace`、`point` 的 Metacarpal 必須帶 X 與 Z（右手為 +X、+Z）。只繞 Y 收拇指時，拇指在符合規範的模型上會壓在四指底下；先抬離掌心再收，拇指才會像 VRoid 一樣壓在四指外側。這三組拇指角度已在符合規範的本機模型與修改後的人偶上各渲染一次確認。人偶的拇指較短，只橫跨到食指附近。
- 規劃時也以修改後的人偶（含 D1 的拇指下移與大魚際）渲染這組角度，確認拇指不會陷進手掌。
- 這些值是起始值。實作者完成 D1 後在人偶上重拍，使用者依 D6 審查時可要求調整；調整只改這張表，再重新產生 D4 的圖片。
- 替代方案：保留公式、只調係數。不採用，因為 `relaxed` 需要四指各自不同的彎曲，拇指也需要獨立的軸向，公式已無法簡潔表達。

### D3：測試

- `test/studio-model.test.mjs` 新增測試 `thumbs follow the VRM 1.0 T-pose`：以既有的 `gltfJson` 讀取 `models/studio.vrm`，對四個節點 `leftThumbProximal`、`leftThumbDistal`、`rightThumbProximal`、`rightThumbDistal` 取 `gltf.nodes[humanBones[name].node].translation`，與 `(s, 0, 1)` 的夾角都小於 1 度（左手 `s = 1`，右手 `s = −1`）。這只檢查骨骼節點；`Distal` 之後的外形方向由 D6 的人工審查確認。
- `test/pose.test.mjs` 的 `relative inheritance, presets, override and limits` 測試：把 `assert.equal(expand(p).rightRingDistal[2], 60);` 改成 `assert.deepEqual(expand(p).rightRingDistal, expand({ handPreset: { right: 'fist' }, bones: {} }).rightRingDistal);`，不在測試中寫死手勢角度。
- `test/pose.test.mjs` 新增測試 `hand presets are mirror images`：對五種手勢分別以 `expand({ handPreset: { left: s }, bones: {} })` 與 `{ right: s }` 展開，兩側各有 15 根指骨；每根右手指骨等於對應左手值的 `[x, −y || 0, −z || 0]`，且所有值都不是 `−0`（以 `Object.is(v, -0)` 檢查）。

### D4：重新產生的圖片與文件

- `npm run build` 重建 `models/studio.vrm`。
- 以 `env -u ANIME_POSE_MODEL npm run gallery` 重繪，提交五張 `previews/*.png`。
- `examples/wave-casual/` 的檔案由 `render` 與 `preview` 產生：`env -u ANIME_POSE_MODEL ANIME_POSE_STUDIO_DIR=out/examples-studio node dist/cli.js render wave-casual --out examples/wave-casual`，再執行 `env -u ANIME_POSE_MODEL ANIME_POSE_STUDIO_DIR=out/examples-studio node dist/cli.js preview wave-casual --out out/wave-casual-preview` 並把 `out/wave-casual-preview/report.json` 複製到 `examples/wave-casual/report.json`。完成後 `git status --short examples/` 只能出現既有的八個檔案，不得多出新檔。
- `models/README.md` 的「比例」一節加一句：拇指依 VRM 1.0 T 姿勢規範，從手掌側緣朝 +X（右手為 −X）與 +Z 之間 45 度伸出，內建手勢的角度以此為準。

### D5：其他測試失敗時的處理

執行 `npm test`。若除 D3 以外的測試失敗：

- 斷言比較的是由舊拇指幾何或舊手勢角度算出的常數（例如手部像素座標、關節位置），以新輸出重新計算該常數，並在 `review.md` 列出檔案、行號與新舊值。
- 不放寬容差、不刪除斷言、不跳過測試。
- 斷言依賴手部幾何但沒有可重新計算的常數（例如 `test/render.test.mjs` 要求食指根部連線同時出現 `occluded` 與 `unknown` 線段，或依賴手部裁切範圍與截圖的 Pose Studio 測試）時，停止並回報給使用者，不改相機、姿勢或斷言。
- 失敗原因不是手部幾何（例如崩潰或缺檔）時停止，回報給使用者。

規劃時未逐一執行，可能受影響的檔案有 `test/render.test.mjs`、`test/hand-detail-reference.test.mjs`、`test/skeleton-occlusion.test.mjs`、`test/studio-*.test.mjs` 與 `test/vrm0-fixture.mjs`（只改名拇指骨骼，不受方向影響）。

### D6：人工審查文件

實作者建立 `openspec/changes/fix-mannequin-thumb-and-hand-presets/review.md`：

- 以下列姿勢檔範本，對五種手勢各渲染一次人偶的右手，存到 `out/hand-review/<手勢>/`。執行 CLI 時把 `ANIME_POSE_STUDIO_DIR` 指向 `out/hand-review/studio`，避免占用使用者的執行紀錄。

```json
{
  "schemaVersion": "1.0",
  "id": "hand-<手勢>",
  "grounding": "none",
  "handPreset": { "right": "<手勢>" },
  "bones": { "rightHand": [-90, 0, 0] },
  "camera": { "position": [-0.62, 1.25, 1], "target": [-0.62, 1.25, 0], "focalLengthMm": 130, "rollDeg": -40, "resolution": [640, 640] }
}
```

- 列出五張 `color.png` 與五張新預覽圖的路徑，以及檢查項目：握拳、比 YA、指向時拇指是否橫跨彎起的手指；`relaxed` 的拇指是否靠近食指、四指彎曲是否由食指往小指遞增；`open` 的拇指與手指張開程度是否接近 VRoid；拇指外形是否穿進手掌；五張預覽圖的手是否仍然合理。
- 使用者可另以本機符合規範的模型（`--model`）重拍同樣的姿勢檔比對 VRoid 截圖。私人模型的檔名、路徑、尺寸、渲染圖與截圖都不得寫入 `review.md` 或任何追蹤檔案；比對輸出只放在 Git 忽略的 `out/`。`review.md` 提到該模型時只寫「符合規範的本機模型」。
- 結論欄留給使用者；使用者要求的角度調整依 D2 回到角度表修改。

## Risks / Trade-offs

- [目測擬合，角度與 VRoid 不完全相同] → 列為起始值並以 D6 審查；VRoid 匯入只依賴手勢名稱對應，不依賴精確角度。
- [既有姿勢與參考圖的手形改變] → 專案在預發布階段，不提供相容措施；五張預覽圖與範例圖在本變更內重新產生。
- [其他測試依賴舊手部幾何] → 依 D5 只重新計算常數，不放寬檢查。
- [只用手掌視角擬合] → D6 也檢查預覽圖的全身視角；使用者可在 Pose Studio 從其他角度檢查。
