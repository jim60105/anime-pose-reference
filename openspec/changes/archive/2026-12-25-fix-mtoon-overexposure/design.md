# Design

## Context

問題與量測見 proposal.md 的 Why。以下是決定做法的現況：

- `src/stage.ts` 的 `loadAvatar` 建立 `T.Scene`，依序加入 `vrm.scene`、`HemisphereLight(0xfffaff, 0xd5dbe2, 1.25)` 與三盞 `DirectionalLight`（位置與強度為 `[3, 5, 4, 2.1]`、`[-4, 2, 2, 0.9]`、`[1, 4, -4, 2.3]`）。無頭渲染（`src/browser.ts`）與網頁 3D 畫面（`src/studio/viewport.ts`）都使用這個場景。
- `src/browser.ts` 的 `setPass(pass)` 透過 `src/materials.ts` 的 `material()` 替換每個網格的材質。只有 `color` 保留原材質，其他通道都改用新的 `MeshStandardMaterial`：
  - `mannequin`（`--style mannequin` 的彩圖）與 `debug`（`preview` 四視圖，經由 `src/sheet.ts` 渲染）只改寫 `diffuseColor`，仍經過光照計算，所以**依賴現有光源**。
  - `silhouette`、`depth`、`normal`、`part_id` 在 `opaque_fragment` 之前直接寫入 `gl_FragColor`，結果與光源無關。
- `src/sheet.ts` 加入的 `GridHelper` 用 `LineBasicMaterial`，不受光源影響。網頁 3D 畫面只渲染原材質，另外加入的 `GridHelper`、空的 `proxy` 與 `TransformControls` 都不受光源影響。
- `@pixiv/three-vrm` 3.7.0 的 MToon 著色器（`RE_Direct_MToon`）中，每盞方向光都加上 `lightColor * mix(shadeColor, litColor, shading) / PI`，與受光面朝向無關。半球光則以 `irradiance * litColor / PI` 計入間接光。因此 MToon 的參考光源是一盞強度 π 的方向光，受光面會剛好呈現作者設定的顏色。
- 載入後的 MToon 材質都是 `MToonMaterial`，具有 `isMToonMaterial === true`。VRM 0.x 的 `materialProperties` 中 `shader` 為 `VRM/MToon` 者，會先由 `VRMMaterialsV0CompatPlugin` 轉成 `VRMC_materials_mtoon`，再建立同一種材質。本機以 Node 執行 `GLTFLoader.parseAsync` 已確認兩種版本都會得到 `isMToonMaterial === true` 的材質，內建人偶則是 `MeshStandardMaterial`。
- Three.js 0.188 的 `WebGLRenderer.projectObject` 遇到 `visible === false` 的物件會直接返回，隱藏的光源因此不會計入光照。
- `dist/stage.js` 可以在 Node 中匯入，`MToonMaterial` 也能在 Node 中建立，所以偵測與切換的邏輯可以寫成不需 WebGL 的單元測試。

## Goals / Non-Goals

**Goals:**

- 含 MToon 材質的模型，`--style vrm` 彩圖與網頁 3D 畫面改用一盞強度 π 的方向光。
- 不含 MToon 材質的模型，所有輸出逐位元組不變。
- 含 MToon 材質的模型，`--style mannequin` 彩圖、四視圖與資料通道逐像素不變。
- 測試只用由內建人偶轉出的模型，不讀取 `characters/`。

**Non-Goals:**

- 不依材質分別打光，混合材質的模型整體使用同一組光源（見 Risks）。
- 光源不跟隨網頁相機轉動，也不提供調整光源的選項或 UI。
- 不修改 `src/materials.ts`、`src/sheet.ts`、`src/studio/viewport.ts`、`src/studio/page.ts`。
- 不調整 MToon 材質本身的參數，例如 `giEqualizationFactor`、`v0CompatShade`、外框或邊緣光。
- 不新增 CLI 選項、`report.json` 或 `keypoints.json` 欄位。

## Decisions

### 1. 兩組光源都留在場景中，以 `visible` 切換

`loadAvatar` 照舊依序加入半球光與三盞方向光，收集成 `standardLights`。模型含 MToon 材質時，再加入一盞方向光，收集成 `toonLights`。`selectLights` 依照要渲染的是原材質還是替代材質，切換兩組光源的 `visible`。

- 不用 `T.Group` 包住光源，是為了讓不含 MToon 材質的模型保持完全相同的場景子物件順序與光源順序，確保內建人偶的輸出逐位元組不變。
- 另一個做法是只在場景放一組光源，由 `browser.ts` 在 `mannequin` 與 `debug` 通道前重建光源。這需要在 `browser.ts` 複製光源參數，與「只在 `src/stage.ts` 載入模型」的架構規則衝突，因此不採用。

### 2. 依通道選擇光源

`src/browser.ts` 的 `setPass` 在替換材質前呼叫 `selectLights(avatar, pass === 'color' ? 'model' : 'replacement')`。`color` 使用原材質，所以用模型的光源。`mannequin`、`debug` 與四個資料通道都使用替代的 `MeshStandardMaterial`，所以用現有光源。資料通道不受光源影響，選哪一組結果都相同，但一律使用 `'replacement'`，規則比較單純。

`loadAvatar` 在回傳前先呼叫 `selectLights(avatar, 'model')`，網頁 3D 畫面因此不需修改就會使用正確的光源。

### 3. 載入後依材質偵測 MToon

`usesMToon(meshes)` 檢查 `loadAvatar` 收集的可見網格。只要任一網格的任一材質（包括材質陣列中的元素）`isMToonMaterial === true`，就判定為含 MToon 材質。

- 載入後再判斷，VRM 0.x 轉換而來的 MToon 也會一併涵蓋，不必另外解析 glTF JSON 的 `extensionsUsed` 或 `materialProperties`。
- 以 `in` 檢查旗標，不用 `instanceof MToonMaterial`。即使套件重複安裝也能判斷，`src/stage.ts` 也不必匯入 MToon 類別。
- 只要有一個 MToon 材質就切換。MToon 的過曝與材質數量無關，只要有一個 MToon 材質，該部位就會過曝。

### 4. MToon 光源參數

一盞白色 `DirectionalLight`，強度 `Math.PI`，位置 `(1, 1.5, 2)`，目標保持預設原點。這是使用者核可的試作參數，並已以目視比對確認。光源固定在世界座標，與現有光源相同，因此網頁 3D 畫面轉動視角時，光照與 `render` 彩圖一致。以無頭渲染的結果為基準。

### 5. 不採用整體調暗

整體調暗所有光源必須調得很暗才能消除純白區域，也會讓內建人偶變暗，違反「內建人偶輸出不變」，因此不採用。

### 6. 測試用 MToon 模型

`test/mtoon-fixture.mjs` 以 `test/vrm0-fixture.mjs` 的 GLB 讀寫函式改寫內建人偶的材質，只用 Node 標準函式庫，不讀取 `characters/`：

- VRM 1.0：在 `pbrMetallicRoughness.baseColorFactor` 寫入主色，加上 `VRMC_materials_mtoon` 擴充與陰影色，並在 `extensionsUsed` 加入 `VRMC_materials_mtoon`。可指定只轉換部分材質，用來測試混合材質。
- VRM 0.x：先以 `writeVrm0` 轉出，再為每個材質寫入 `shader: 'VRM/MToon'` 的 `materialProperties`。VRM 0.x 的顏色以 sRGB 儲存，載入時會轉回線性值。

選用偏暖的淺色作為主色。背景與格線的紅色都低於藍色，測試因此能以「紅減藍」辨認模型像素。選用淺色，是因為現有光源下 MToon 的受光面與陰影面都會超過 1.0 而變成純白，修正後最亮的通道約為 240，測試因此能明確分辨修正前後。

## 程式契約

### `src/stage.ts`

匯入不變，不必匯入 `MToonMaterial`。`Avatar` 新增兩個欄位，其餘欄位不變：

```ts
export type Avatar = {
  vrm: VRM;
  scene: T.Scene;
  legacy: boolean;
  origin: T.Vector3; // vrm.scene.position right after loading
  meshes: T.Mesh[];
  standardLights: T.Light[]; // tuned for MeshStandardMaterial: the dummy and replacement passes
  toonLights: T.Light[] | null; // MToon's reference light, only for models with MToon materials
};
```

新增兩個匯出函式：

```ts
/** True when any material of `meshes` is MToon, including VRM 0.x materials converted on load. */
export function usesMToon(meshes: readonly T.Mesh[]): boolean {
  return meshes.some((mesh) =>
    (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).some(
      (material) => 'isMToonMaterial' in material && material.isMToonMaterial === true,
    ),
  );
}

/**
 * Shows the lights for the model's own materials ('model') or for the replacement
 * MeshStandardMaterial passes ('replacement'). The renderer skips hidden lights.
 */
export function selectLights(
  avatar: Pick<Avatar, 'standardLights' | 'toonLights'>,
  materials: 'model' | 'replacement',
): void {
  const toon = materials === 'model' && avatar.toonLights !== null;
  for (const light of avatar.standardLights) light.visible = !toon;
  for (const light of avatar.toonLights ?? []) light.visible = toon;
}
```

`loadAvatar` 從 `const scene = new T.Scene();` 到 `return` 改為以下內容。`meshes` 迴圈原樣保留，場景子物件順序與修改前相同：

```ts
  const scene = new T.Scene();
  const hemisphere = new T.HemisphereLight(0xfffaff, 0xd5dbe2, 1.25);
  scene.add(vrm.scene, hemisphere);
  const standardLights: T.Light[] = [hemisphere];
  for (const [x, y, z, power] of [
    [3, 5, 4, 2.1],
    [-4, 2, 2, 0.9],
    [1, 4, -4, 2.3],
  ]) {
    const light = new T.DirectionalLight(0xffffff, power);
    light.position.set(x, y, z);
    scene.add(light);
    standardLights.push(light);
  }
  const meshes: T.Mesh[] = [];
  vrm.scene.traverseVisible((node) => {
    if (node instanceof T.Mesh) {
      node.frustumCulled = false;
      meshes.push(node);
    }
  });
  let toonLights: T.Light[] | null = null;
  if (usesMToon(meshes)) {
    // MToon adds every directional light in full whatever the facing, so it expects one light at PI.
    const light = new T.DirectionalLight(0xffffff, Math.PI);
    light.position.set(1, 1.5, 2);
    scene.add(light);
    toonLights = [light];
  }
  const avatar: Avatar = {
    vrm,
    scene,
    legacy: vrm.meta.metaVersion === '0',
    origin: vrm.scene.position.clone(),
    meshes,
    standardLights,
    toonLights,
  };
  selectLights(avatar, 'model');
  return avatar;
```

`poseAvatar` 不修改。

### `src/browser.ts`

匯入改為 `import { loadAvatar, poseAvatar, selectLights } from './stage.js';`，`setPass` 改為：

```ts
  function setPass(pass: Pass) {
    // Only the colour pass keeps the model's materials; the others use MeshStandardMaterial.
    selectLights(avatar, pass === 'color' ? 'model' : 'replacement');
    for (const [mesh, original] of meshes) {
      const make = (m: T.Material) => material(m, pass, min, max, normalX, normalY);
      mesh.material = Array.isArray(original) ? original.map(make) : make(original);
    }
  }
```

`browser.ts` 的其他部分不修改。

### `test/vrm0-fixture.mjs`

只在既有的 `readGlb` 與 `writeGlb` 前加上 `export`，函式內容與 `writeVrm0` 都不修改。

### `test/mtoon-fixture.mjs`（新檔）

```js
// Gives the built-in dummy MToon materials for lighting tests, as VRM 1.0 or VRM 0.x files.
import { readFileSync, writeFileSync } from 'node:fs';
import { readGlb, writeGlb, writeVrm0 } from './vrm0-fixture.mjs';

export const LIT = [0.87, 0.72, 0.65]; // linear RGB
export const SHADE = [0.6, 0.45, 0.42]; // linear RGB

/** Writes a VRM 1.0 copy of `source` whose materials at `indices` (all by default) use MToon. */
export function writeMToon(source, destination, indices) {
  const { json, bin } = readGlb(readFileSync(source));
  json.materials.forEach((material, i) => {
    if (indices && !indices.includes(i)) return;
    material.pbrMetallicRoughness = { ...material.pbrMetallicRoughness, baseColorFactor: [...LIT, 1] };
    material.extensions = {
      ...material.extensions,
      VRMC_materials_mtoon: { specVersion: '1.0', shadeColorFactor: SHADE },
    };
  });
  json.extensionsUsed = [...new Set([...(json.extensionsUsed ?? []), 'VRMC_materials_mtoon'])];
  writeFileSync(destination, writeGlb(json, bin));
}

const srgb = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

/** Writes a VRM 0.x copy of `source` whose materials all use the VRM/MToon shader. */
export function writeMToonVrm0(source, destination) {
  writeVrm0(source, destination);
  const { json, bin } = readGlb(readFileSync(destination));
  json.extensions.VRM.materialProperties = json.materials.map((_, i) => ({
    name: 'mtoon-' + i,
    shader: 'VRM/MToon',
    renderQueue: 2000,
    keywordMap: {},
    tagMap: { RenderType: 'Opaque' },
    floatProperties: {},
    // VRM 0.x stores these colours in sRGB; the loader converts them back to linear.
    vectorProperties: { _Color: [...LIT.map(srgb), 1], _ShadeColor: [...SHADE.map(srgb), 1] },
    textureProperties: {},
  }));
  writeFileSync(destination, writeGlb(json, bin));
}
```

### `test/mtoon-lighting.test.mjs`（新檔）

所有暫存檔寫在 `mkdtempSync(join(tmpdir(), 'mtoon-'))` 建立的目錄，並以 `t.after` 刪除。執行 CLI 時，環境變數為 `{ ...process.env, TMPDIR: dir, ANIME_POSE_STUDIO_DIR: join(dir, 'studio') }`，並刪除 `ANIME_POSE_MODEL`，寫法同 `test/studio-model.test.mjs`。模型都由 `join(root, 'models/studio.vrm')` 轉出，`root` 取自 `../dist/pose.js`。

1. `MToon detection covers mixed and VRM 0.x models`：以 `new GLTFLoader().register((p) => new VRMLoaderPlugin(p)).parseAsync(arrayBuffer, '')` 載入模型，以 `gltf.userData.vrm.scene.traverseVisible` 收集 `isMesh` 節點，再呼叫 `usesMToon`。內建人偶為 `false`，`writeMToon(src, file, [0])` 轉出的混合模型為 `true`，`writeMToonVrm0` 轉出的模型為 `true`。
2. `selectLights shows the toon light only for model materials`：以 `{ standardLights: [new T.HemisphereLight(), new T.DirectionalLight()], toonLights: [new T.DirectionalLight()] }` 呼叫。`'model'` 時標準光源全部隱藏、MToon 光源顯示，`'replacement'` 時相反。`toonLights: null` 時，兩種模式下標準光源都顯示。
3. `MToon colour renders are not blown out`：姿勢檔為 `{ schemaVersion: '1.0', id: 'mtoon-light', extends: 'standing-neutral', camera: { resolution: [300, 400] } }`，分別以 `writeMToon` 與 `writeMToonVrm0` 的輸出執行 `render <pose> --model <file> --style vrm -o <dir>`。以 pngjs 解碼 `silhouette.png` 與 `color.png`。前景是 `silhouette` 紅色通道為 255 的像素。斷言前景數大於 0，`color` 中三個通道都 ≥ 254 的前景像素少於前景的 1%，前景紅色通道平均值介於 200 到 250，且前景紅色通道平均值減去藍色通道平均值大於 15。修正後主色的受光面約為 (240, 221, 211)，陰影面約為 (203, 179, 173)。背景色 (243, 245, 246) 的紅減藍為負值，過曝的白色為 0，強度太低的光源會讓紅色平均值低於 200，所以這三個條件能分辨模型未畫出、過曝與光源太暗。
4. `replacement passes keep the standard lights for MToon models`：同一姿勢檔，分別以內建人偶與 `writeMToon` 的全 MToon 輸出執行 `render --style mannequin` 與 `preview`。斷言 `color`、`silhouette`、`depth`、`normal`、`part_id` 與 `debug_sheet` 解碼後的 `data` 以 `Buffer.equals` 比對相同。

測試 3 與 4 各次 CLI 呼叫的逾時設為 60000 ms，兩個測試各設 `{ timeout: 180000 }`。

### `test/studio-viewer.test.mjs`

匯入 `import { writeMToon } from './mtoon-fixture.mjs';`，並在 `'a removed model shows a message while pose details keep updating'` 之前加入：

```js
  await t.test('an MToon model is lit without blowing out light colours', async () => {
    const toon = join(modelDir, 'toon.vrm');
    writeMToon(v1, toon);
    const version = write('standing');
    await record(live, toon);
    await posed(version, (await state()).current.modelKey);
    const style = await page.addStyleTag({ content: '.markers { display: none !important; }' });
    try {
      await frames();
      const shot = PNG.sync.read(await page.getByTestId('viewport-canvas').screenshot());
      // The fixture colour is warm (red well above blue); the background, grid and white are not.
      let model = 0;
      let white = 0;
      for (let i = 0; i < shot.data.length; i += 4) {
        const [r, g, b] = [shot.data[i], shot.data[i + 1], shot.data[i + 2]];
        if (r - b > 15) model++;
        if (r >= 254 && g >= 254 && b >= 254) white++;
      }
      assert.ok(model >= 0.01 * shot.width * shot.height, `model ${model}`);
      assert.ok(white < 0.01 * model, `white ${white} of ${model}`);
    } finally {
      await style.evaluate((node) => node.remove());
    }
  });
```

## 目視審查：MToon 前後比對

使用者同意實作代理檢視本機授權模型的渲染結果，因此這份審查由實作代理執行。審查屬於目視判斷，不寫成自動化需求，也不提交任何結果。實作代理在修改前後，以 `characters/` 中的本機授權 MToon 模型，用同一姿勢與相機比對 `render --style vrm` 彩圖，再比對網頁 3D 畫面。除了 standing-neutral，也比對舉起右手的 wave-casual 及其半身構圖。確認項目如下：

- 膚色不再泛白，腮紅仍然可見。
- 頸部陰影與布料皺褶重新出現。
- 深色頭髮與衣物仍清楚可辨，沒有變得過暗。
- 轉動網頁視角時，光照方向固定在世界座標，與彩圖一致。

模型檔、檔名、量測數字與渲染圖都只留在 Git 忽略的 `out/` 或專案外，不寫入任何受追蹤的檔案。

## Risks / Trade-offs

- [混合材質的模型中，非 MToon 的 `MeshStandardMaterial` 只受一盞方向光照明，沒有環境光，背光面偏暗] → VRM 模型通常全部使用 MToon 或不受光照影響的 unlit 材質，影響有限。依材質分別打光列為 Non-Goal，需要時另開變更。
- [每個通道切換光源數量，會讓 Three.js 為不同光源數量各編譯一次著色器] → 每次 `render` 最多多編譯幾個程式，相對於模型載入可忽略，結果不受影響。
- [只加一盞方向光，MToon 的邊緣光（`rimLightingMixFactor`）也會變暗] → 這是 MToon 在參考光源下的預期外觀，與作者在其他 MToon 環境中看到的一致。
- [內建人偶的輸出若有任何變動，代表光源順序或場景結構被改動] → tasks 1.1 與 2.4 以 `cmp` 比對修改前後的 PNG，必須逐位元組相同。
- [CLI 可能連到其他簽出目錄的常駐 worker，渲染出舊的 bundle] → 手動驗收一律將 `TMPDIR` 指向新的暫存目錄。
