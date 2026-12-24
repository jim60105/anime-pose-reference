# Design

## Context

`src/browser.ts` 的 `window.renderPose` 依序載入 VRM、套用 FK、以 `applyIK` 求解、呼叫 `vrm.update(0)`、更新蒙皮、貼地並收集 `joints`。這段流程假設只執行一次，會直接累加 `vrm.scene.position`。`add-pose-studio-server` 已提供 `StudioState`、授權與 `<main id="viewport">`。

## Goals / Non-Goals

**Goals:** 無頭渲染與網頁共用同一套擺姿計算，且能重複套用姿勢。

**Non-Goals:** 不提供關節選取、旋轉、拖曳或正交視角，不修改拍攝相機，不模擬彈簧骨，不改 `src/sheet.ts` 與各輸出通道。

## Decisions

### 共用擺姿模組

新增 `src/stage.ts`：

```ts
export type Avatar = {
  vrm: VRM;
  scene: T.Scene;
  legacy: boolean;
  origin: T.Vector3; // vrm.scene.position right after loading
  meshes: T.Mesh[];
};
export type Posed = {
  joints: Joints; // raw bones, world space, after grounding
  shift: number;
  box: T.Box3 | null; // null when `ground` is given
  solution?: ReturnType<typeof applyIK>; // bones after clamping
  solvedBones: Pose['bones']; // copy of solution.bones before clamping, {} without IK
  warnings: ReturnType<typeof checkAngles>; // IK angles only
  missingBones: string[];
};
export async function loadAvatar(url: string): Promise<Avatar>;
export function poseAvatar(
  avatar: Avatar,
  pose: Pose, // bones already expanded
  options: { limits: Limits; clamp: boolean; ground?: number },
): Posed;
```

- `loadAvatar` 承接載入、`rotateVRM0`、燈光，以及收集可見網格並關閉 `frustumCulled`。`assignParts` 與材質替換留在 `src/browser.ts`。
- `poseAvatar` 先呼叫 `vrm.humanoid.resetNormalizedPose()`，將 `vrm.scene.position` 設回 `origin` 再加 `hipsOffset`，其餘順序照搬 `renderPose`。
- `ground` 省略時照原流程計算邊界與位移。提供數值時直接加上該高度並略過邊界計算，回傳的 `shift` 等於 `ground`，供 `add-studio-limb-dragging` 在拖曳中避免逐頂點計算。
- `renderPose` 改用這兩個函式，將 `Posed.warnings` 附加到原 `warnings`，診斷仍由 `diagnostics(solution.measurements, joints, shift)` 產生。
- `src/stage.ts` 只能以 `import type` 匯入 `src/pose.ts`，後者依賴 `node:fs`，不能進入瀏覽器套件。

### 擴充狀態與模型路由

`Current` 增加下列欄位，由伺服器在 `refresh()` 計算：

```ts
pose: Pose; // readSource().pose, before clamping and preset expansion
presetBones: Pose['bones']; // expand({ ...pose, bones: {} })
limits: Limits; // loadLimits(run.limitsFile ?? undefined)
clamp: boolean;
modelKey: string | null; // first 16 hex chars of sha256(path + mtimeMs + size), null when unreadable
```

網頁重現 CLI 的順序：複製 `pose.bones`，用 `checkAngles(bones, limits, clamp)` 取得警告並截斷，再合併為 `{ ...presetBones, ...bones }`。限制檔讀取失敗時沿用 `error` 的既有規則。模型無法讀取時只將 `modelKey` 設為 `null`，其他欄位照常更新，不設定 `error`，也不傳送含路徑的系統錯誤。網頁在 3D 區顯示固定訊息「找不到模型檔」，讓姿勢資訊與四視圖繼續運作。

新增 `GET /runs/:id/model`，以 `createReadStream` 回傳 `application/octet-stream` 與 `Content-Length`。只從 `listRuns()` 找到的紀錄取得路徑，檔案不存在時回傳 404。

### 3D 畫面

新增 `src/studio/viewport.ts`，匯出 `createViewport(container: HTMLElement)`，回傳 `{ show(current: Current): Promise<Posed>, setFingers(visible: boolean): void, dispose(): void }`。

- 使用 `WebGLRenderer`、透視相機與 `OrbitControls`，像素比上限為 2，以 `ResizeObserver` 調整尺寸。姿勢、視角、尺寸、標記或附加的控制改變時要求重繪，同一影格只重繪一次。保留 VRM 原材質，加上與四視圖相同的地面格線。
- `modelKey` 改變時載入新模型，並以遞增序號丟棄過時的載入結果。替換後用 `VRMUtils.deepDispose` 釋放舊模型，再依邊界重設視角。`modelKey` 不變時只呼叫 `poseAvatar`。
- 標記使用疊在畫布上的 SVG，`pointer-events` 為 `none`。每個 `<circle>` 有 `data-joint` 與以空格分隔、六位小數的 `data-world`，每次重繪時更新投影位置，位於相機後方時隱藏。
- 身體標記包含 `hips`、`spine`、`chest`、`upperChest`、`neck`、`head`，以及左右的 `Shoulder`、`UpperArm`、`LowerArm`、`Hand`、`UpperLeg`、`LowerLeg`、`Foot`、`Toes`。手指為名稱含 `Thumb`、`Index`、`Middle`、`Ring`、`Little` 的骨骼。模型缺少的骨骼不建立標記。
- 目前圖片移到右側欄，左側改放 3D 畫面。3D 失敗時只在該區顯示錯誤。

### VRM 0.x 測試模型

內建人偶只有 VRM 1.0。新增 `test/vrm0-fixture.mjs`，匯出 `writeVrm0(source, destination)`，在測試的暫存目錄由 `models/studio.vrm` 轉出 0.x 版本：

- 將節點位移、`POSITION`、`NORMAL` 與反向綁定矩陣的位移（索引 12、14）的 X、Z 反號，並交換更新 `POSITION` 的 `min`、`max`，讓模型靜止時朝 −Z。
- 以 `extensions.VRM` 取代 `VRMC_vrm`，`humanBones` 改為 `{ bone, node, useDefaultValues }` 陣列。拇指的 `ThumbMetacarpal`、`ThumbProximal` 分別改名為 `ThumbProximal`、`ThumbIntermediate`。

已用這個方法產生模型並執行 `preview wave-casual`，`vrmVersion` 為 `0`，51 個關節與原模型的座標差小於 1e-15 公尺。

### 人工檢視紀錄

在 `out/studio-review.md` 記錄內建人偶與 `characters/` 中 VRM 的載入時間、材質、標記辨識度及觸控操作。

## Risks / Trade-offs

- [重構改變既有輸出] → 重構前先保存基準，重構後逐位元比對 PNG 與 JSON。
- [瀏覽器與無頭環境的顯示卡不同] → 只要求關節座標一致，不比較像素。
- [大型 VRM 每次貼地都逐頂點計算] → 只在姿勢改變時執行一次。
