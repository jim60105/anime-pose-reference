# Design

## Context

`src/ik.ts` 的 `applyIK` 依 `offset` 與 `poleDirection` 求解，超出範圍時將末端放在根部到目標的直線上。這會讓二維拖曳的第三個座標偏移。`src/studio/viewport.ts` 已有選取、暫時的調整、`ground` 固定貼地與旋轉控制，`poseAvatar` 會回傳截斷前的 `solvedBones`。`editedAngles` 已統一處理等價角度、四捨五入與截斷。

## Goals / Non-Goals

**Goals:** 重用 `applyIK`，讓網頁拖曳與 CLI 求解採用相同的骨骼規則。

**Non-Goals:** 不移動髖部、手肘、膝蓋、手指或頭部，不調整彎曲方向，不處理接觸或穿模，不寫入新的 `ikTargets`，不提供同時顯示的多格視角。

## Decisions

### IK 輔助函式

在 `src/ik.ts` 新增下列函式，並將既有的 `Key` 型別匯出為 `ChainKey`：

```ts
export type Axis = 'x' | 'y' | 'z';
export function clampToPlane(root: Vector3, lengths: [number, number], target: Vector3, axis: Axis): Vector3;
export function bendDirection(root: Vector3, middle: Vector3, end: Vector3): Vector3 | null;
export function targetFromWorld(
  reference: Object3D,
  point: Vector3,
  pole: Vector3,
  legacy: boolean,
): NonNullable<NonNullable<Pose['ikTargets']>[ChainKey]>;
```

- `clampToPlane`：令 k 為 `target` 與 `root` 在 `axis` 上的差，兩節長為 a、b。`target − root` 去除 `axis` 分量後的長度限制在 `sqrt(max(0, (a−b)² − k²))` 與 `sqrt(max(0, (a+b)² − k²))` 之間，最後將 `axis` 座標設回 `target` 的值。平面分量長度 ≤ 1e-8 時，方向取剩餘兩軸中的第一軸。
- `bendDirection`：回傳 `middle − root` 垂直於 `end − root` 的分量，已正規化。該分量長度小於 0.01 公尺，或 `end` 與 `root` 重合時回傳 `null`。
- `targetFromWorld`：`relativeTo` 固定為 `hips`，因為 VRM 不保證有 `chest`。取參照骨的世界旋轉，`legacy` 時右乘 `Quaternion(0, 1, 0, 0)`，以其反旋轉轉換 `point − 參照骨位置` 與 `pole`，正好反轉 `applyIK` 的計算。

上述公式已接上現有的 `applyIK`，在兩種 VRM 版本共 40,000 組隨機姿勢測試，第三軸偏移與末端誤差都小於 1e-14 公尺。

### 拖曳流程

1. 在容器捕獲階段的 `pointerdown` 命中可拖曳標記時，先將目前視角的 `OrbitControls.enabled` 設為 `false`，再讓事件傳到畫布，避免同時旋轉視角。`pointerup` 與 `pointercancel` 時恢復。畫布取得指標捕獲，離開畫面仍能繼續拖曳。按下時記錄正規化末端位置 C0、指標在拖曳平面的位置 P0，以及目前的調整。3D 平面的法線為相機方向，2D 平面的法線為固定軸，兩者都通過 C0。
2. 以正規化節點計算 `bendDirection`。結果為 `null` 時，手臂使用髖部座標的 `[0, 0, -1]`，腿使用 `[0, 0, 1]`，直接填入 `poleDirection`。整次拖曳都使用這個方向，避免彎曲方向隨手抖切換。
3. 每次移動取射線與平面的交點 P，期望位置為 C0 + (P − P0)。射線與平面平行時沿用前次位置。2D 視角將固定軸設回 C0 的值，再呼叫 `clampToPlane`。3D 視角交由 `applyIK` 限制距離。
4. 用按下時的調整組成姿勢，將該肢體的 `ikTargets` 換成 `targetFromWorld` 的結果，以 `clamp: false` 與 `ground` 呼叫 `poseAvatar`。`ground` 是按下時的 `posed.shift`，整次拖曳固定不變。參照骨與目標同時含貼地位移，因此相對偏移不受影響。
5. 從 `solvedBones` 取上下兩節，各以按下時的角度為 `previous` 呼叫 `editedAngles`，寫入暫時的調整。再以 `pose(current, edits, { ground })` 重新套用，讓畫面與儲存內容一致。這一步若省略 `ground`，向下拖曳最低的腳踝時全身會逐格上移，C0 與拖曳平面卻仍在原位，誤差會持續累積。不可使用截斷後的 `solution.bones`，因為手肘彎曲超過 90 度時，求解結果可能是另一組等價角度，先截斷會使手臂變形。臨時的目標不會儲存，既有目標由 `releasedTargets` 解除。
6. 放開時 `commit` 一步，此時才省略 `ground` 重新貼地。直接拖曳與單軸控制都使用旋轉既有的開始與結束回呼，拖曳中同樣延後處理 AI 的更新。移動不超過 4 px 視為點選。`pointercancel` 還原按下時的狀態。

每個動畫影格最多求解一次，只保留最後一個指標位置。

實作補充：

- 肢體由 IK 控制時，求解以按下時的求解角度為起點，與旋轉相同，因此按下不會跳動。
- 打直肢體的預設彎曲方向與肢體本身接近平行時，改用第二組方向：手臂為髖部座標的 `[0, -1, 0]`，腿依朝前或朝後為 `[0, 1, 0]` 或 `[0, -1, 0]`。
- 第 5 步若依 `previous` 選出的等價角度超出限制，`fitAngles` 選出的角度卻沒有，改以後者為 `previous`，避免錯誤的警告與截斷。
- 移動不超過 4 px 時不求解，點選不會出現暫時的調整。

`clamp` 啟用時，`editedAngles` 可能截斷角度，第三軸因此可能改變。此時顯示既有的超限警告，以 `--clamp` 的結果為準。

### 視角

| 視角 | 相機位置 | 上方 | 固定軸 |
| --- | --- | --- | --- |
| 3D | 使用者自訂，透視投影 | +Y | 無 |
| 正面 XY | +Z，正交投影 | +Y | Z |
| 側面 YZ | −X，正交投影 | +Y | X |
| 俯視 XZ | +Y，正交投影 | −Z | Y |

側面沿用四視圖的角色右側。每種視角各有一組相機與 `OrbitControls`，建立控制前先設定 `camera.up`，因為控制器在建構時就會記錄上方向。同一時間只啟用一組，2D 視角設 `enableRotate = false`，並以左鍵與單指拖曳平移。切換視角時更新 `TransformControls.camera`，並先結束進行中的拖曳。首次進入 2D 視角時依角色邊界調整範圍，之後保留使用者的平移與縮放。

### 工具

- 移動工具為預設。直接拖曳適用於 `leftHand`、`rightHand`、`leftFoot`、`rightFoot` 的標記，命中範圍與重疊時的選取順序沿用 `add-studio-joint-rotation`。
- 3D 視角選取末端時，將 `TransformControls` 設為 `translate` 與 `world`，附加到已加入場景、位於末端的空物件，`showXY`、`showYZ`、`showXZ` 設為 `false`，只留三個單軸控制。中央控制的名稱含 `XY`，也會一併隱藏，自由移動由直接拖曳標記提供。位移經由上述第 4、5 步求解。放開後將空物件移回實際末端。2D 視角將固定軸的 `showX`、`showY` 或 `showZ` 設為 `false`。切換到旋轉控制前將三者恢復為 `true`，否則會隱藏對應的旋轉環。
- 移動工具中，按下的位置同時落在可拖曳的標記與箭頭上時，標記優先，因為箭頭的命中範圍從標記中心開始向外延伸。按下的位置落在其他關節的旋轉圓環上時，則照舊由圓環優先，避免圓環在畫面上蓋住手腕或腳踝時無法旋轉。
- 選取其他關節或使用旋轉工具時，沿用旋轉控制。快速鍵 `G` 為移動、`R` 為旋轉，焦點位於輸入元件時不攔截。
- 供測試使用的 `data-testid`：`view-3d`、`view-front`、`view-side`、`view-top`、`tool-move`、`tool-rotate`。按鈕以 `aria-pressed` 表示狀態。

### 人工檢視紀錄

在 `out/studio-review.md` 記錄四種視角的拖曳方向是否直覺、肘膝彎曲是否自然、本機 VRM 的流暢度與觸控操作。

## Risks / Trade-offs

- [拖曳經過彎曲方向與目標軸平行的位置時，肘膝可能突然轉向] → 使用者可復原，或改用旋轉工具修正，本變更不加入彎曲方向控制。
- [模型約束改寫原始骨骼，標記可能偏離指標] → 拖曳以正規化骨骼計算，標記仍顯示實際位置。
- [放開後貼地使腳踝的 Y 座標改變] → 與 CLI 結果一致，並在 `README.md` 說明。
