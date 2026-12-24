# Design

## Context

`src/studio/viewport.ts` 能顯示 `Current` 並標示關節。伺服器已提供 `POST /save`、`POST /preview`、409 的 `ConflictReply`，以及單調遞增的 `StudioState.revision`。`src/edits.ts` 的 `releasedTargets` 可由網頁使用。

## Goals / Non-Goals

**Goals:** 以可單獨測試的純函式管理編輯狀態，3D 事件只負責產生新角度。

**Non-Goals:** 不移動手腕或腳踝，不加入正交視角、數值輸入、鏡像編輯、相機或手勢編輯，不在瀏覽器保存草稿。

## Decisions

### 等價角度

在 `src/ik.ts` 新增：

```ts
export function nearestAngles(angles: Vec, previous: Vec): Vec;
```

XYZ 尤拉角 `[x, y, z]` 與 `[x + 180, 180 - y, z + 180]` 代表同一旋轉。兩組各軸先加減 360 的倍數靠近 `previous`，再取三軸絕對差總和較小者，平手取第一組。已用現有 `localAngles` 在兩種 VRM 版本共 40,000 組隨機旋轉確認可還原原本的分支。`localAngles` 本身不變，CLI 輸出不受影響。

寫入調整前先呼叫 `nearestAngles(localAngles(node.quaternion, legacy), previous)`，再四捨五入到三位小數。同一批資料中，兩節手臂的末端誤差約 0.00001 公尺。`previous` 為該骨骼的目前角度，依序取調整值、`pose.bones`、`presetBones`，最後為 `[0, 0, 0]`。

### 編輯狀態

新增 `src/studio/state.ts`，不得匯入 DOM 或 Three.js：

```ts
export type Edits = Pose['bones'];
export type History = { edits: Edits; past: Edits[]; future: Edits[] };
export type Basis = Pick<Current, 'pose' | 'presetBones'>;
export const emptyHistory: History;
export function commit(history: History, edits: Edits): History; // clears future
export function undo(history: History): History;
export function redo(history: History): History;
export const isDirty = (history: History) => Object.keys(history.edits).length > 0;
export type Incoming = 'apply' | 'conflict' | 'switch' | 'keep';
export function classify(shown: Current | null, dirty: boolean, incoming: Current | null): Incoming;
export function overlaps(edits: Edits, before: Basis, after: Basis): Bone[];
```

- `classify` 規則：`shown` 為 `null` 或沒有未儲存的調整時為 `apply`，`incoming` 為 `null` 時為 `keep`，`path` 不同為 `switch`，`version` 不同為 `conflict`，其餘為 `keep`。`modelKey`、`limits` 或 `clamp` 不同但版本相同時，回傳 `apply` 並保留調整。
- `overlaps` 比較 `{ ...presetBones, ...pose.bones }`，列出使用者調整過且前後角度不同的骨骼，再加入更新後才需要解除的 IK 目標所對應、且使用者調整過的骨骼。
- 選擇保留時只替換基準姿勢，`edits` 與歷程不變。選擇載入時清空歷程。
- 紀錄清單與連線狀態一律更新，`classify` 只決定 3D 畫面的基準姿勢。

### 旋轉

`createViewport` 改為接收 `{ onSelect, onRotateStart, onRotate, onRotateEnd }`，並提供 `select(bone | null)` 與 `pose(current, edits)`。後者以調整值覆蓋 `pose.bones`，從 `ikTargets` 移除 `releasedTargets` 的項目，再依 `add-pose-studio-viewer` 的順序檢查角度、展開並呼叫 `poseAvatar`。

- 點選：在容器的捕獲階段處理 `pointerdown`，移動不超過 4 px 才視為點選。先以同一座標呼叫 `transform.pointerHover({ x, y, button })`，`transform.axis` 不為 `null` 時交給旋轉控制，如此觸控也能正確判斷。否則選取投影距離 14 px 內最近的可見標記，都沒有時取消選取。
- 同一組標記也提供鍵盤操作：右側加入關節 `<select>`，選取結果與畫面同步。
- `TransformControls` 使用 `rotate` 模式與 `local` 空間，直接附加到 `vrm.humanoid.getNormalizedBoneNode(bone)`，將 `getHelper()` 加入場景，並設 `showXYZE = false`，避免中央的隱形區域攔截附近的標記。拖曳期間停用 `OrbitControls`。
- 選取的骨骼是 `chains[key]` 前兩節且目標仍存在時，在 `mouseDown` 先將 `Posed.solution.bones` 的兩節角度寫入暫時的調整。畫面外觀不變，`releasedTargets` 隨即包含該目標。
- `objectChange` 從節點取得角度並更新暫時的調整，以 `ground: posed.shift` 呼叫 `poseAvatar`，拖曳中不重新貼地。`mouseUp` 將暫時的調整作為一步 `commit`，再省略 `ground` 完整計算一次。
- 切換姿勢或模型前先 `detach()`。拖曳中收到 AI 更新時，等到放開後才處理。

### 儲存

- 儲存與重拍期間停用編輯與按鈕。收到的 SSE 狀態只保留 `revision` 最大的一筆，回應後再處理。
- 儲存成功後清空歷程並套用 `SaveReply.state`。`previewError` 不為 `null` 時顯示「已儲存，重拍失敗」。內建姿勢產生新檔時，顯示新路徑與複製按鈕。
- 409 使用 `ConflictReply.current` 顯示與 SSE 相同的衝突提示。其他錯誤保留全部調整。
- 重拍結果以 `URL.createObjectURL` 顯示，標示「你重拍，尚未儲存」，替換時釋放舊網址。之後調整改變即標示過期。
- `Ctrl+Z`、`Ctrl+Shift+Z` 對應復原與重做，焦點位於輸入元件時不攔截。只在有未儲存的調整時註冊 `beforeunload`。
- 供測試使用的 `data-testid`：`joint-select`、`angles`、`warnings`、`edits`、`undo`、`redo`、`discard`、`reshoot`、`save`、`conflict`、`conflict-load`、`conflict-keep`、`switch`、`saved-path`。

### AI 協作說明

`SKILL.md` 以英文加入：每次修改前重新讀取姿勢檔，將檔案中出現的角度視為使用者的決定，除非使用者要求，否則不還原。若 `ikTargets` 中的項目消失，不自行加回。

### 人工檢視紀錄

在 `out/studio-review.md` 記錄旋轉控制的大小、手指選取的難易、觸控操作，以及衝突提示是否容易理解。

## Risks / Trade-offs

- [保留調整可能與 AI 的新姿勢不協調] → 逐一列出重疊骨骼，並在儲存前顯示結果。
- [放開後才貼地，全身高度可能改變] → 這與 CLI 的結果一致，拖曳中保持穩定較容易操作。
- [關閉瀏覽器會遺失調整] → 離開前確認，不保存可能過期的草稿。
