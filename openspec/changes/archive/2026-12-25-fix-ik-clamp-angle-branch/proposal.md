# Proposal

## Why

姿勢使用 `ikTargets` 並加上 `--clamp` 時，手肘彎曲超過 90 度可能被誤判超限，截斷後手臂變形。以內建人偶原身型重現時，目標可達且未截斷時誤差為 0，加上 `--clamp` 後手腕偏離 0.217 公尺。未加 `--clamp` 時，也會出現不該有的超限警告。

## What Changes

- 檢查關節限制前，為 IK 求解角度選擇最符合限制的等價表示。
- 確實超限的角度仍會警告，加上 `--clamp` 時仍會截斷。
- 使用者在 `bones` 中直接指定的角度不變，仍依原本的數值檢查。

## Batch

獨立變更，不屬於 `pose-studio` 批次，沒有前置變更。

- 衝突：與 `add-pose-studio-viewer` 都會修改擺姿流程，不可同時實作。先後皆可，修改位置見 `design.md`。
- 衝突：與 `add-studio-joint-rotation` 都會在 `test/ik.test.mjs` 新增測試，須依序合併。

## Capabilities

### New Capabilities
- 無。

### Modified Capabilities
- `headless-runtime`：新增求解角度的等價表示規則。

## Impact

修改 `src/limits.ts`、`src/browser.ts`、`test/ik.test.mjs`、`test/render.test.mjs`，並在 `README.md` 說明求解角度的表示方式。求解角度原本就符合限制時，輸出不變。原本誤判超限時，`warnings`、`resolved.json` 的角度數值會改變，加上 `--clamp` 時圖片也會改變。
