# Design

## Context

`src/studio/viewport.ts` 能顯示 `Current` 並標示關節，`src/edits.ts` 的 `releasedTargets` 可由網頁使用。`src/ik.ts` 的 `localAngles` 只回傳 Y 介於正負 90 度的那組角度。以左肘 `[0, -120, -4]` 為例，轉換後是 `[-180, -60, 176]`，雖然旋轉相同，卻會誤報超限，若再截斷則變成 `[-95, -60, 150]`，手臂明顯變形。

## Goals / Non-Goals

**Goals:** 以可單獨測試的純函式管理角度與編輯狀態，3D 事件只負責產生新旋轉。

**Non-Goals:** 不呼叫 `POST /save` 或 `POST /preview`，不提供衝突選擇，不移動手腕或腳踝，不加入正交視角、數值輸入、鏡像編輯、相機或手勢編輯，不在瀏覽器保存草稿。不修改 CLI 對 `ikTargets` 求解結果的截斷行為。

## Decisions

### 寫入調整的角度

在 `src/ik.ts` 新增 `nearestAngles`，在 `src/edits.ts` 新增 `editedAngles`：

```ts
export function nearestAngles(angles: Vec, previous: Vec): Vec;
export function editedAngles(bone: Bone, angles: Vec, previous: Vec, limits: Limits, clamp: boolean): Vec;
```

XYZ 尤拉角 `[x, y, z]` 與 `[x + 180, 180 - y, z + 180]` 代表同一旋轉。`nearestAngles` 將兩組的各軸先加減 360 的倍數靠近 `previous`，再取三軸絕對差總和較小者，平手取第一組。已在兩種 VRM 版本共 40,000 組隨機旋轉確認可還原原本的分支。

`editedAngles` 依序呼叫 `nearestAngles`、四捨五入到三位小數、`checkAngles`，`clamp` 為真時回傳截斷後的值。順序不可調換。所有寫入調整的角度都須經過它，畫面與儲存內容才會一致。四捨五入造成的末端誤差約 0.00001 公尺。

`previous` 為拖曳開始時的角度，依序取調整值、`pose.bones`、`presetBones`，最後為 `[0, 0, 0]`。`localAngles` 本身不變，CLI 輸出不受影響。

### 編輯狀態

新增 `src/studio/state.ts`，不得匯入 DOM 或 Three.js：

```ts
export type Edits = Pose['bones'];
export type History = { edits: Edits; past: Edits[]; future: Edits[] };
export const emptyHistory: History;
export function commit(history: History, edits: Edits): History; // clears future
export function undo(history: History): History;
export function redo(history: History): History;
export const isDirty = (history: History) => Object.keys(history.edits).length > 0;
```

網頁分開保存 `shown`（3D 畫面的基準 `Current`）與 `latest`（最近收到的 `StudioState`）。收到狀態、歷程改變或拖曳結束時，都呼叫同一個 `settle()`：沒有未儲存的調整且不在拖曳中時，便將 `shown` 改為 `latest.current`。`path`、`version`、`modelKey`、`limits`、`clamp` 任一不同時才清空歷程，`limits` 以 `JSON.stringify` 比較。上述欄位都相同時，不論有無未儲存的調整都更新 `shown` 以取得新的 `runId`，但保留歷程與重做步驟，因為姿勢內容沒有改變。紀錄清單、四視圖與連線狀態一律依 `latest` 更新。姿勢內容不同而暫不套用時顯示「AI 已更新，完成或放棄調整後套用」。

### 旋轉

`createViewport` 改為接收 `{ onSelect, onEditStart, onEdit, onEditEnd }`，並提供 `select(bone | null)` 與 `pose(current, edits, options?: { ground?: number })`。`ground` 直接傳給 `poseAvatar`，省略時完整貼地。後者以調整值覆蓋 `pose.bones`，從 `ikTargets` 移除 `releasedTargets` 的項目，再依 `add-pose-studio-viewer` 的順序檢查角度、展開並呼叫 `poseAvatar`。

- **點選**：在容器的捕獲階段處理 `pointerdown`，移動不超過 4 px 才視為點選。先呼叫 `transform.pointerHover({ x, y, button })`，`x`、`y` 為 −1 到 1 的標準化裝置座標，不是像素。`transform.axis` 不為 `null` 時交給旋轉控制，如此觸控也能正確判斷。
- **挑選標記**：考慮投影距離 14 px 內的可見標記。與最近者的距離相差不超過 2 px 的視為重疊，依序選取已選取的關節、最靠近相機的關節。範圍內沒有標記時取消選取。
- **鍵盤操作**：右側加入關節 `<select>`，選取結果與畫面同步。
- **控制**：`TransformControls` 使用 `rotate` 模式與 `local` 空間，直接附加到 `vrm.humanoid.getNormalizedBoneNode(bone)`，將 `getHelper()` 加入場景，並設 `showXYZE = false`，避免中央的隱形區域攔截附近的標記。`attach`、`detach` 與 `change` 事件都要求重繪，因為控制的位置與命中範圍只在渲染時更新。拖曳期間停用 `OrbitControls`。
- **IK 肢體**：選取的骨骼是 `chains[key]` 前兩節且目標仍存在時，在 `mouseDown` 將 `Posed.solvedBones` 的兩節各自經 `editedAngles` 轉換，放入暫時的調整。不可使用截斷後的 `solution.bones`。
- **更新**：`objectChange` 從節點取得 `localAngles`，經 `editedAngles` 寫入暫時的調整，再以 `pose(current, edits, { ground })` 套用。`ground` 是按下時的 `posed.shift`，整次拖曳固定不變，拖曳中不重新貼地。
- **結束**：`mouseUp` 時，曾發生 `objectChange` 才將暫時的調整作為一步 `commit`，並省略 `ground` 完整計算一次。未曾發生時捨棄暫時的調整。
- 切換姿勢或模型前先 `detach()`。

### 介面

`Ctrl+Z`、`Ctrl+Shift+Z` 對應復原與重做，焦點位於輸入元件時不攔截。只在有未儲存的調整時註冊 `beforeunload`。變更清單列出骨骼、角度與將解除的 IK 目標。供測試使用的 `data-testid`：`joint-select`、`angles`、`warnings`、`edits`、`undo`、`redo`、`discard`、`pending`。

### 人工檢視紀錄

在 `out/studio-review.md` 記錄旋轉控制的大小、手指選取的難易與觸控操作。

## Risks / Trade-offs

- [放開後才貼地，全身高度可能改變] → 這與 CLI 的結果一致，拖曳中保持穩定較容易操作。
- [CLI 對含 `ikTargets` 的姿勢使用 `--clamp` 時，手肘彎曲超過 90 度可能已變形] → 這是既有行為，由 `fix-ik-clamp-angle-branch` 另行修正。在修正前從這種姿勢開始調整時，手臂會改用未變形的求解角度，因此外觀可能改變。
- [關閉瀏覽器會遺失調整] → 離開前確認，不保存可能過期的草稿。
