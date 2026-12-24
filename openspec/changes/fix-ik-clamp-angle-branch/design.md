# Design

## Context

`src/ik.ts` 的 `localAngles` 以非負的餘弦值還原角度，Y 只會落在正負 90 度之間。左前臂 `[0, -120, -4]` 因此成為旋轉相同的 `[-180, -60, 176]`。`window.renderPose` 接著以 `checkAngles` 對照預設限制（X 為正負 95 度，Z 為正負 150 度），將它截斷成 `[-95, -60, 150]`，旋轉就不再相同。

## Goals / Non-Goals

**Goals:** 只修正等價角度造成的誤判，合法結果的輸出逐位元不變。

**Non-Goals:** 不修改 `localAngles`、`applyIK`、`checkAngles` 或預設限制，不在截斷後重新求解，不更動 FK 輸入，不改用四元數限制。

## Decisions

### 選擇等價角度

在 `src/limits.ts` 新增：

```ts
export function fitAngles(angles: Vec, bounds: Limits[Bone]): Vec;
```

1. 候選為 `[x, y, z]` 與 `[x + 180, 180 - y, z + 180]`。
2. 對有限制的軸，從 `c`、`c - 360`、`c + 360` 中選超出量最小的值，平手取排列在前者。沒有限制的軸不變。
3. 超出量為各軸 `max(lo - c, c - hi, 0)` 的總和。第二組嚴格小於第一組才採用，否則採用第一組。
4. `bounds` 為 `undefined` 時回傳原角度。

先以原值比較並使用嚴格小於，可確保原本合法的角度不變。已用現有的 `localRotation`、`localAngles` 在兩種 VRM 版本、五種骨骼共 50,000 組合法角度測試：全部還原為符合限制的角度，旋轉相同，超出量從未增加，原本合法者完全不變。其中 14% 在修正前會被誤判。

不採用「最接近 FK 角度」的規則，因為 FK 起點可能與求解結果相距很遠，無法保證選到符合限制的那一組。`add-studio-joint-rotation` 的 `nearestAngles` 用於維持手動編輯的連續性，兩者用途不同，不合併。

### 呼叫位置

在 `applyIK` 之後、`checkAngles(solution.bones, limits, clamp)` 之前，將 `solution.bones` 的每項替換為 `fitAngles(angles, limits[bone])`。

- 尚未實作 `add-pose-studio-viewer` 時，修改 `src/browser.ts` 的 `window.renderPose`。
- 已實作時，修改 `src/stage.ts` 的 `poseAvatar`，並放在複製 `solvedBones` 之前。

後續的套用、警告與 `resolved.json` 都使用同一份 `solution.bones`，不需另外處理。

### 重現案例

使用內建人偶原身型時的輸入如下。修正前加上 `--clamp` 的 `ik.leftWrist.errorM` 約為 0.217：

```json
{
  "schemaVersion": "1.0",
  "id": "elbow",
  "extends": "standing-neutral",
  "bones": { "leftUpperArm": [0, 0, -60], "leftLowerArm": [0, -120, -4] },
  "ikTargets": {
    "leftWrist": {
      "relativeTo": "hips",
      "offset": [0.254, 0.258, 0.225],
      "poleDirection": [0.113, -0.177, -0.112]
    }
  }
}
```

人偶尺寸可能由 `refine-studio-proportions` 改變，測試不可寫死 `offset`。先移除 `ikTargets` 執行一次 `preview`，由 `joints` 取 `leftHand − hips` 作為 `offset`，以 `leftLowerArm` 減去 `leftUpperArm` 與 `leftHand` 的中點作為 `poleDirection`，再執行含目標的版本。

## Risks / Trade-offs

- [使用者依賴原本的角度表示] → 只有原本超限的求解結果會改變，旋轉在未截斷時相同。
- [自訂限制很窄時，兩組都超限] → 選超出量較小者，截斷後仍可能偏離目標，由 `errorM` 與警告反映。
