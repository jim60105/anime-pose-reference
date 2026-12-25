# Design

## Context

動機見 proposal.md。以下是規劃時在儲存庫與使用者提供的 52 份 `.vroidpose`（`/tmp/pose`，僅供開發使用，不提交）量到的事實。

- 格式：所有檔案都是無 BOM 的 UTF-8 JSON，頂層鍵為 `Version`（皆為 1）、`LeftHandAnimationName`、`LeftHandAnimationWeight`、`RightHandAnimationName`、`RightHandAnimationWeight`、`BoneDefinition`、`VRoidCustomData`。`BoneDefinition` 含 `HipsPosition`、`SpineControlPointDeltaPosition` 兩個向量，以及 22 根骨骼的 `{x, y, z, w}` 四元數，沒有指骨。手勢名稱的前綴都與左右相符。
- 座標驗證：`VRoidCustomData.Types` 是 Unity `HumanBodyBones` 的列舉值（0 為 Hips、13 為 LeftUpperArm、54 為 UpperChest 等），`Positions` 是擺姿後各關節相對於 Hips 的世界座標（Unity 軸向）。規劃時把 `BoneDefinition` 的四元數從 Hips 逐層相乘，套用在 T 姿勢的靜止方向（左臂 Unity −X、右臂 +X、腿 −Y）上，52 份檔案的上臂、前臂、大腿、小腿方向與 `Positions` 的差距最大 1.0 度、平均約 0.4 度。因此這些四元數就是「以世界軸向對齊的 T 姿勢為基準」的局部旋轉，和 three-vrm 正規化骨骼的定義相同，只差 Unity 左手座標。
- 前置變更：`fix-mannequin-thumb-and-hand-presets` 歸檔後，`expand` 改用左手角度表並鏡射出右手，人偶拇指也改為 VRM 1.0 的 45 度方向。本設計只透過 `expand` 取得手勢角度，不依賴表中的具體數值。
- 專案端：`src/stage.ts` 的 `poseAvatar` 以 `src/ik.ts` 的 `localRotation(angles, false)` 把角度套到 VRM 1.0 正規化骨骼（+Y 上、+Z 前、角色左方 +X）。`localAngles(q, false)` 是其反函式，並避開 Three 的萬向鎖分支。`src/limits.ts` 的 `fitAngles(angles, bounds)` 在等價角度中選出最符合限制的一組。`src/pose.ts` 的 `expand` 把 `handPreset` 展開成每手 15 根 VRM 1.0 指骨，`documentJson` 把數字陣列寫在同一行，`parseSource` 驗證尚未寫入磁碟的姿勢文字。
- 第三方讀取器 comfyui-vrm-pose-editor（MIT）對 VRM 1.0 另外右乘手調的 X 軸修正（Spine −10 度、Chest 18 度等）。上述位置驗證顯示不加修正就已吻合，所以本設計不採用那些常數，也不引用其程式碼。另外兩個讀取器 web-vrm-poser（k3peta，commit ce7d553）與 VRoidSuperConverter（CSTestCS，commit c968813，未見授權檔）同樣只做 `(x, -y, -z, w)`、不加修正；後者的 README 表示曾以 VRoid Studio 存出的姿勢驗證。兩者只作參考，不複製程式碼。
- 靜止骨架：以 `Positions` 反推每根骨骼在父骨骼座標中的靜止位移，52 份檔案的結果一致，脊椎、胸、頸、頭的位移都接近 +Y（Z 分量最大約 0.014 公尺，Chest 約後傾 8 度），手臂沿 ±X、腿沿 −Y。也就是說 VRoid 的零旋轉骨架就是 T 姿勢，不存在需要修正補償的彎曲脊椎；脊椎的輕微曲線屬於骨骼位置，由各模型自己的骨架呈現。

## Goals / Non-Goals

**Goals:**

- `import` 指令輸出可直接 `validate`、`preview`、`render`、在 Pose Studio 開啟的獨立姿勢檔。
- 換算結果以測試證明四肢方向與來源一致。

**Non-Goals:**

- 不改 `documentSchema`、JSON Schema、`poseAvatar`、`poseJob`、Pose Studio，也不讓它們讀取 `.vroidpose`。
- 不使用 `HipsPosition`、`HipPositionDelta`、`SpineControlPointDeltaPosition`、`PresetPose`、`PoseGizmoDefinitions` 與 `VRoidCustomData` 的其他欄位。
- 不提供 `--clamp`、`--limits`、批次匯入、資料夾輸入或覆寫選項。
- 不支援 `.vrma`、VPD、BVH 或任何匯出；不新增 `handPreset` 種類或權重欄位。
- 不把姿勢集放進 `poses/`，那是後續變更 `import-vroid-pose-collection` 的工作。

## Decisions

### D1：轉換放在新模組 `src/vroid.ts`，CLI 只負責檔案與輸出

`src/vroid.ts` 只在 Node 執行（會從 `src/pose.ts` 匯入值），匯出以下內容，名稱與簽章照抄：

```ts
export const vroidBones = [
  'Hips', 'Spine', 'Chest', 'UpperChest', 'Neck', 'Head',
  'LeftShoulder', 'LeftUpperArm', 'LeftLowerArm', 'LeftHand',
  'RightShoulder', 'RightUpperArm', 'RightLowerArm', 'RightHand',
  'LeftUpperLeg', 'LeftLowerLeg', 'LeftFoot', 'LeftToes',
  'RightUpperLeg', 'RightLowerLeg', 'RightFoot', 'RightToes',
] as const;
export const vroidHands = {
  Natural: 'relaxed', Grip: 'fist', V: 'peace', Open: 'open', Index: 'point', Good: 'fist',
} as const;
/** Thumb angles for VRoid's thumbs-up, left hand; the right hand uses [x, -y, -z]. Fitted by eye on a spec-compliant VRM. */
export const vroidGoodThumb = {
  ThumbMetacarpal: [0, -15, 0], ThumbProximal: [0, 0, 0], ThumbDistal: [0, 0, 0],
} as const;
export type VroidOptions = {
  id: string;
  description: string;
  camera: Pose['camera'];
  schema?: string; // written as `$schema` when given
};
/** Converts a parsed .vroidpose value into a pose document in output key order. Throws ZodError on bad input. */
export function convertVroid(input: unknown, options: VroidOptions): Record<string, unknown>;
/** Pose ID derived from a file name: extension removed, lower case, runs outside [a-z0-9] become '-'. */
export function defaultId(file: string): string;
```

替代方案：直接寫在 `src/cli.ts`。不採用，因為測試需要不經子行程呼叫轉換函式，且日後的 VRMA 匯入可並列在同一層。

### D2：輸入以 Zod 4 驗證，未使用的欄位保留不檢查

```ts
const quaternion = z
  .looseObject({ x: z.number(), y: z.number(), z: z.number(), w: z.number() })
  .refine((q) => magnitude(q) > 1e-6 && Number.isFinite(magnitude(q)), {
    message: '四元數長度為零或超出數值範圍',
  }); // magnitude = Math.hypot(x, y, z, w)
const hand = (prefix: 'L' | 'R') => z.string().regex(new RegExp(`^${prefix}_(Natural|Grip|V|Open|Index|Good)$`));
const weight = z.number().min(0).max(1);
const vroidSchema = z.looseObject({
  Version: z.literal(1),
  LeftHandAnimationName: hand('L'),
  LeftHandAnimationWeight: weight,
  RightHandAnimationName: hand('R'),
  RightHandAnimationWeight: weight,
  BoneDefinition: z.looseObject(Object.fromEntries(vroidBones.map((b) => [b, quaternion]))),
});
```

`convertVroid` 第一行呼叫 `vroidSchema.parse(input)`。ZodError 的訊息含欄位路徑，例如 `LeftLowerLeg`、`RightHandAnimationName`，CLI 既有的 `catch` 會把它印到 stderr 並設定結束碼 1。`z.number()` 已拒絕 `NaN` 與無限值。

### D3：骨骼換算只做座標鏡射，不加經驗修正

對 `vroidBones` 的每個名稱 `B`（依陣列順序寫入 `bones`）：

```ts
const name = (B[0].toLowerCase() + B.slice(1)) as Bone;
const n = magnitude(v);
const q = new Quaternion(v.x / n, -v.y / n, -v.z / n, v.w / n);
bones[name] = fitAngles(localAngles(q, false), limits[name]).map(round) as Vec;
```

- `round = (a: number) => Math.round(a * 1000) / 1000 || 0`（`|| 0` 把 −0 變成 0，與 `src/edits.ts` 的 `editedAngles` 一致）。
- 以 `Math.hypot` 自行正規化，不用 Three 的 `normalize()`：後者先計算平方和，分量極大時會溢位，把旋轉變成零四元數並默默輸出靜止角度。
- `limits = loadLimits()`，只用預設限制挑選等價角度；`fitAngles` 對沒有限制的骨骼原樣回傳。
- 理由：Unity 與 VRM 1.0 的差別只有 X 軸方向相反（角色左方在 Unity 為 −X、在 VRM 1.0 為 +X）。以 M = diag(−1, 1, 1) 共軛後的四元數就是 `(x, −y, −z, w)`，和 `mirror` 的註解 `M R M` 相同。Context 的位置驗證證明不需要額外修正。
- 替代方案：沿用第三方讀取器的手調修正。不採用，因為不加修正時四肢方向已與來源吻合，在脊椎或肩膀多乘的旋轉會改變下游四肢的世界方向。

### D4：手勢與權重寫成既有欄位

每一側（`side` 為 `left` 或 `right`，名稱去掉 `L_`/`R_` 後為 `shape`，權重為 `w`）：

| 條件 | `handPreset[side]` | 該側寫入的指骨 |
| --- | --- | --- |
| `w === 0` | 不寫 | 無 |
| `w === 1` 且 `shape !== 'Good'` | `vroidHands[shape]` | 無 |
| `w === 1` 且 `shape === 'Good'` | `fist` | 三根拇指骨，角度取 `vroidGoodThumb`（右手為 `[x, −y, −z]`） |
| `0 < w < 1` | 不寫 | 15 根指骨，角度為該手勢的 15 根角度乘以 `w` 後 `round` |

- 寫入的每個指骨向量（包含 `Good` 的三根拇指骨）都要經過 `round`，因為鏡射或縮放可能產生 `-0`（例如 `vroidGoodThumb` 的 `[0, 0, 0]` 鏡射成右手時），而 `node:assert/strict` 的 `deepEqual` 會區分 `-0` 與 `0`。
- 手勢的指骨角度一律由 `expand({ handPreset: { [side]: preset }, bones: {} } as unknown as Pose)` 產生，不另寫一套角度表。`Good` 的 15 根角度是 `fist` 的結果，再以 `vroidGoodThumb` 的三根拇指（左手原值，右手 `[x, −y, −z]`）取代。
- `vroidGoodThumb` 的來源：規劃 `fix-mannequin-thumb-and-hand-presets` 時，在符合規範的本機 VRM 上以 `fist` 加上不同拇指角度渲染，和使用者在本機拍攝的 VRoid Thumbs Up 截圖目測比對，左手 Metacarpal 的 Y 為 −15 度時拇指伸直並略離四指，最接近截圖。舊設計借用 `open` 的拇指，但修正後的 `open` 拇指收得較近，與 VRoid 比讚的伸直拇指不符。
- 指骨依 `expand` 的回傳順序寫在身體骨骼之後，先左手再右手。`handPreset` 只在至少一側有值時寫入，且只含有值的那側。
- 理由：`bones` 的指骨角度本來就優先於 `handPreset`，不必改 Schema。VRoid 在權重低於 1 時從哪個手形混合並無文件；本設計假設從 T 姿勢的平直手指（全部為 0）線性縮放，列為使用者可推翻的決定。
- 副作用：權重低於 1 或 `Good` 的那側寫的是明確指骨，子姿勢只改 `handPreset` 時該側的手指不會改變（`Good` 只有拇指維持原值）。說明文件與 `SKILL.md` 須提醒改用指骨角度覆寫。
- 替代方案：新增第六種 `handPreset`。不採用，因為比讚只出現在匯入流程，不值得擴充 Schema。
- 替代方案：權重一律忽略、`Good` 對應最接近的 `fist` 並只發出警告。較簡單但會讓 37/104 隻手過度彎曲，且失去比讚的拇指。

### D5：輸出文件的欄位與順序

`convertVroid` 回傳的物件依序含：`$schema`（只在 `options.schema` 有值時）、`schemaVersion: '1.0'`、`id`、`description`、`eulerOrder: 'XYZ'`、`grounding: 'auto'`、`hipsOffset: [0, 0, 0]`、`handPreset`（見 D4）、`bones`、`camera`（`options.camera` 的複本）。不寫 `extends` 與 `ikTargets`。

- `HipsPosition` 是 VRoid 骨架上的絕對位置（Y 介於 0.72 到 0.98 公尺），和本專案模型無關；高度交給 `grounding: auto`，水平位移最多約 0.1 公尺，直接捨棄。
- 不寫 `extends` 的理由：若繼承 `standing-neutral`，日後該檔修改骨骼時會改變匯入結果；22 根骨骼都已明確寫入，相機也完整複製。

### D6：CLI 指令

在 `src/cli.ts` 的 `mirror` 指令之後加入，照抄以下行為：

```ts
cli
  .command('import <file>')
  .description('將 VRoid Studio 的 .vroidpose 轉成獨立的姿勢 JSON')
  .option('--id <id>', '姿勢 ID，預設取自檔名')
  .option('-o, --out <file>', '輸出的姿勢檔，已存在時不覆寫')
  .action((file: string, { id, out }: { id?: string; out?: string }) => {
    const target = out === undefined ? undefined : resolve(out);
    const document = convertVroid(JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, '')), {
      id: id ?? defaultId(file),
      description: `由 VRoid Studio 姿勢檔 ${basename(file)} 轉換。`,
      camera: readSource(join(libraryDirectory(), 'standing-neutral.json')).pose.camera,
      schema: target && relative(dirname(target), join(root, 'schemas/pose.v1.schema.json')).split(sep).join('/'),
    });
    const text = documentJson(document);
    // Validated before anything is written, so a failed import never leaves a file behind.
    const source = parseSource(target ?? resolve('import.json'), text);
    if (!target) return void process.stdout.write(text);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, text, { flag: 'wx' });
    print({ id: source.pose.id, file: target, warnings: check(source.pose).warnings });
  });
```

- `defaultId` 的實作：`basename(file).replace(/\.vroidpose$/i, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 100)`，結果為空字串時丟出 `Error('無法從檔名產生姿勢 ID，請以 --id 指定')`。
- `writeFileSync` 的 `wx` 讓既有檔案觸發 `EEXIST`，指令以結束碼 1 結束且不改內容。
- 描述只含檔名，不含路徑，避免把本機目錄寫進姿勢檔。
- 匯入不寫執行紀錄（`src/runs.ts` 只用於 `preview` 與 `render`）。

### D7：測試

新增 `test/vroid-import.test.mjs`，只匯入 `dist/` 的模組並以 `spawnSync(process.execPath, [cli, 'import', ...], { cwd: tmp, encoding: 'utf8' })` 執行 CLI，其中 `tmp` 是 `mkdtempSync` 建立的暫存目錄，`cli` 是 `dist/cli.js` 的絕對路徑；相對的 `-o` 路徑因此落在暫存目錄內，測試不得在儲存庫內寫檔。檔案開頭以英文註解註明真實資料的來源：initialK 的 VRoid Pose Collection（<https://brand-new-tokyo.booth.pm/items/4662062>），作者允許自由使用。

- `fixture(patch)` 產生最小的有效文件：`Version: 1`、兩手 `L_Natural`/`R_Natural` 權重 1、22 根骨骼都是 `{x:0,y:0,z:0,w:1}`，再以 `patch` 覆寫。
- 真實資料測試使用 `075_Suwari02.vroidpose` 的 `BoneDefinition` 與 12 個關節位置（下列數值照抄，取自使用者確認授權可用的姿勢集），寫入 fixture 的 `BoneDefinition` 與 `VRoidCustomData.Positions`，比較時以 `dist/ik.js` 的 `localRotation(angles, false)` 從 `hips` 逐層相乘：上臂鏈為 hips→spine→chest→upperChest→{side}Shoulder→{side}UpperArm（前臂再乘 {side}LowerArm），腿鏈為 hips→{side}UpperLeg（小腿再乘 {side}LowerLeg）。靜止方向為左臂 `[1,0,0]`、右臂 `[-1,0,0]`、腿 `[0,-1,0]`，來源方向為子關節減父關節後 X 取相反數。

```json
{
  "Hips": {"x": 0.0634515658, "y": 0.0148863187, "z": 0.09759665, "w": 0.993089736},
  "Spine": {"x": 0.153046966, "y": -0.121077709, "z": -0.07298252, "w": 0.9780544},
  "Chest": {"x": 0.005720198, "y": -0.108861908, "z": -0.09019615, "w": 0.98994},
  "UpperChest": {"x": -0.03882429, "y": -0.0576262325, "z": -0.0765636, "w": 0.9946406},
  "Head": {"x": -0.164192617, "y": 0.103859395, "z": 0.0148350354, "w": 0.980833352},
  "Neck": {"x": -0.102278583, "y": 0.089652136, "z": -0.0326656029, "w": 0.9901689},
  "LeftShoulder": {"x": 0.1755198, "y": 0.1165612, "z": 0.0471009836, "w": 0.976415753},
  "LeftUpperArm": {"x": -0.110497266, "y": 0.594782233, "z": 0.5033496, "w": 0.6169795},
  "LeftLowerArm": {"x": -0.05280397, "y": -3.33785965e-06, "z": 5.45382454e-06, "w": 0.9986049},
  "LeftHand": {"x": 0.127903536, "y": -0.291096777, "z": -0.4551682, "w": 0.8317002},
  "RightShoulder": {"x": 0.157348469, "y": 0.140125558, "z": -0.0909239352, "w": 0.97331357},
  "RightUpperArm": {"x": -0.5122275, "y": 0.08264173, "z": 0.0956541151, "w": 0.8494961},
  "RightLowerArm": {"x": -0.3417719, "y": -0.8001152, "z": 0.343761057, "w": 0.353321254},
  "RightHand": {"x": -0.652787864, "y": -0.00360497786, "z": 0.18192178, "w": 0.735363543},
  "LeftUpperLeg": {"x": -0.47584796, "y": 0.10349986, "z": 0.379905254, "w": 0.7864659},
  "LeftLowerLeg": {"x": 0.950951457, "y": -0.0297871083, "z": 0.22964783, "w": 0.2050999},
  "LeftFoot": {"x": 0.0910076, "y": 0.002075499, "z": 0.0435091332, "w": 0.9948972},
  "LeftToes": {"x": 0.00217238, "y": 0.0, "z": 0.0, "w": 0.9999977},
  "RightUpperLeg": {"x": -0.457351118, "y": 0.09583636, "z": 0.3562765, "w": 0.809143},
  "RightLowerLeg": {"x": 0.9604533, "y": -0.05630499, "z": 0.137473151, "w": 0.2355005},
  "RightFoot": {"x": -0.0386036634, "y": 0.005456349, "z": 0.02221148, "w": -0.9989928},
  "RightToes": {"x": 0.00217238, "y": 0.0, "z": 0.0, "w": 0.9999977}
}
```

關節位置（Unity 軸向，公尺；括號內為 `Types` 值）：

```json
{
  "LeftUpperArm (13)": [-0.06269714, 0.349506617, 0.1282792],
  "LeftLowerArm (15)": [-0.0794185251, 0.14125073, 0.1849787],
  "LeftHand (17)": [-0.0956677347, -0.0611201525, 0.240075767],
  "RightUpperArm (14)": [0.108826376, 0.280076981, 0.152338445],
  "RightLowerArm (16)": [0.31810075, 0.233332872, 0.123708837],
  "RightHand (18)": [0.255278051, 0.4296825, 0.1656443],
  "LeftUpperLeg (1)": [-0.06680739, -0.0531473756, -0.00241686031],
  "LeftLowerLeg (3)": [0.189259365, -0.119837344, 0.2062115],
  "LeftFoot (5)": [-0.00119660981, -0.1126979, -0.1414982],
  "RightUpperLeg (2)": [0.0819674, -0.0234482288, -0.00502386549],
  "RightLowerLeg (4)": [0.3320307, -0.115053475, 0.20144473],
  "RightFoot (6)": [0.167073563, -0.09334171, -0.158501416]
}
```

規劃時以同樣的計算得到這份資料的最大誤差 0.38 度，門檻定為 2 度。

這項保證只針對輸出的角度資料。模型缺少 `upperChest`、`shoulder` 或 `neck` 等選用骨骼時（不少 VRM 0.x 模型沒有 `upperChest`），`poseAvatar` 會略過該骨骼並記入 `report.json` 的 `missingBones`，下游的手臂與頭部方向就會偏離來源；內建人偶有這些骨骼。說明文件須提到這點，重新分配旋轉不在範圍內。

### D8：人工審查文件

實作者在取消設定 `ANIME_POSE_MODEL` 的環境下（使用內建人偶）建立 `openspec/changes/add-vroidpose-import/review.md`，列出下列三份本機姿勢的 `preview` 輸出路徑與檢查項目，由使用者填寫結論；這份文件不屬於自動測試，也不阻擋 `npm test`。

- `075_Suwari02`（坐姿、雙手 `Natural` 權重 0.5）：雙腿交疊方向與坐姿高度是否合理，頭與胸是否朝前。
- `070_Tachi20`（右手 `Good` 權重 0.87、左手 `Natural` 權重 0.42）：拇指是否伸直、其餘手指是否大致握起。
- `007_GalPeace01`（雙手 `V` 權重 1）：左右手是否沒有對調，兩指是否張開。

## Risks / Trade-offs

- [多數 VRoid 姿勢會觸發角度警告：52 份中只有 4 份在預設限制內，主要是小腿的 Y/Z 扭轉，VRoid 的腳部 IK 不限制膝蓋扭轉] → 匯入保留原值並在回應的 `warnings` 列出，與 `validate` 的預設行為一致；使用者可自行以 `validate --clamp` 比較。
- [權重的混合起點與 VRoid 不同] → 只影響指骨，人工審查記錄在 `review.md`；使用者可推翻 D4。
- [`standing-neutral` 的全身相機不一定適合坐姿或大動作] → 輸出是一般姿勢檔，使用者可修改相機；自動構圖不在範圍內。
- [其他版本的 `.vroidpose` 可能含指骨或不同的 `Version`] → 指骨等多餘欄位會被忽略，`Version` 不是 1 時拒絕。
