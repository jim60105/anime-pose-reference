# Design

## Context

動機與核准的數值見 proposal.md。

- 預設限制只定義在 `src/pose.ts` 的 `defaults`（第 297 至 306 行），`loadLimits(limitsFile?)` 回傳 `{ ...defaults, ...限制檔 }`，以骨骼為單位取代。其他模組都不另存預設值：
  - `check()`（`src/pose.ts`）供 `validate`、`import -o` 的警告與 `src/job.ts` 的 `poseJob`（`preview`、`render`、網頁重拍）使用。
  - `src/vroid.ts` 的 `convertVroid` 呼叫 `loadLimits()`，再以 `fitAngles` 在等價的角度組合中選用超出量最小的一組。
  - `src/stage.ts` 的 `poseAvatar` 以呼叫端傳入的 `limits` 對 IK 求解角度執行 `fitAngles` 與 `checkAngles`；`src/edits.ts`、`src/studio/viewport.ts`、`src/studio/page.ts` 也只使用傳入的 `limits`。
  - 網頁的 `limits` 由 `src/studio/server.ts` 以 `loadLimits(record.limitsFile ?? undefined)` 計算後經 `StudioState` 傳給瀏覽器。
  - 因此修改 `defaults` 就會改變所有路徑，瀏覽器打包的程式碼不含預設值。
- `checkAngles`（`src/limits.ts`）逐軸比較並在 `clamp` 時截斷，`fitAngles` 只在兩組等價表示之間選擇。兩者都不需修改。
- 規劃時在暫存目錄複製 `src/` 並只改 `defaults` 兩行，編譯後量測：
  - 以 `convertVroid` 重新轉換 `/tmp/pose` 的 52 份 `.vroidpose`，舊值與新值得到的 `bones` 都與已提交的 `poses/vroid-*.json` 逐值相同（0 筆差異）。
  - `check()` 的警告從 48 份 117 筆降為 39 份 65 筆（小腿 Z 37、小腿 Y 14、手部 X 8、手部 Z 6）。有小腿警告的 VRoid 姿勢從 46 份降為 34 份。五份手工姿勢仍為 0 筆。
  - 完整執行 `npm run build` 與 `node --test test/*.test.mjs`：171 項中只有 `test/pose.test.mjs:92`（預期截斷到 135）與 `test/render.test.mjs:776` 起的斷言（`leftLowerLeg: [150, 0, 0]` 不再超出，`report.warnings[0]` 不存在）失敗。改成 D3 的內容後兩個檔案都通過。
- `scripts/gallery.mjs` 不使用 `--clamp`，內建姿勢都沒有 `ikTargets`，所以 `previews/` 的圖片不受影響。

## Goals / Non-Goals

**Goals:**

- 只改 `defaults` 的數值，所有讀取預設限制的功能自動一致。
- 以測試固定新的膝蓋彎曲、小腿扭轉與手肘彎曲上限，以及維持不變的小腿側彎限制。
- 文件中關於 VRoid 姿勢小腿警告的原因描述與放寬後的結果相符。

**Non-Goals:**

- 不修改 `src/limits.ts`、`src/vroid.ts`、`src/stage.ts`、`src/ik.ts`、`src/edits.ts`、`src/studio/`、`src/cli.ts`、`src/job.ts`。
- 不修改 `poses/`、`previews/`、`schemas/`、`examples/`、`SKILL.md`、`AGENTS.md`、`README.md`、`docs/pose/format.md`、`docs/pose/ik.md`。
- 不新增隨膝蓋彎曲變化的限制、警告分級、依姿勢關閉警告的欄位，也不在文件列出預設值表格。
- 不新增測試去固定 VRoid 姿勢的警告數量。

## Decisions

### D1：只改 `defaults` 的兩行

`src/pose.ts` 迴圈內的兩行改成以下內容，其他行不動：

```ts
  defaults[`${s}LowerLeg`] = { x: [0, 155], y: [-30, 30], z: [-10, 10] };
  defaults[`${s}LowerArm`] = { y: s === 'left' ? [-165, 5] : [-5, 165], z: [-150, 150], x: [-95, 95] };
```

- 理由：所有路徑都經 `loadLimits()` 取得這份表格，改一處即全部一致。
- 替代方案：讓 `fitAngles` 或 `checkAngles` 依膝蓋彎曲角度調整扭轉上限。不採用，使用者沒有要求，且會改變 `headless-runtime` 的等價角度選擇規則。

### D2：已提交的 VRoid 姿勢維持原檔

52 份 `poses/vroid-*.json` 與 `previews/vroid-*.avif` 不重新產生。規劃時的量測顯示新值下重新匯入的角度與已提交內容相同；實作時以 tasks.md 2.1 的指令再確認一次。若結果出現差異，停止並回報差異清單，不覆寫姿勢檔。

- 理由：`import` 依 `fitAngles` 選擇等價表示，放寬限制理論上可能改變選擇；實測沒有改變，就沒有重新產生的必要。

### D3：測試

`test/pose.test.mjs` 的 `relative inheritance, presets, override and limits` 測試，把第 91、92 行改成：

```js
  assert.deepEqual(check(p).warnings, [
    { bone: 'leftLowerLeg', axis: 'x', value: 160, bounds: [0, 155], clamped: false },
  ]);
  assert.equal(check(p, true).pose.bones.leftLowerLeg[0], 155);
```

在同一檔案的這個測試之後新增：

```js
test('default limits for knee flexion, shin twist and elbow flexion', () => {
  const warn = (bones) =>
    check({ bones }).warnings.map(({ bone, axis, bounds }) => [bone, axis, bounds]);
  assert.deepEqual(warn({ leftLowerLeg: [90, 30, 0], rightLowerLeg: [90, -30, 0] }), []);
  assert.deepEqual(warn({ leftLowerLeg: [90, 35, 0] }), [['leftLowerLeg', 'y', [-30, 30]]]);
  assert.equal(check({ bones: { leftLowerLeg: [90, 35, 0] } }, true).pose.bones.leftLowerLeg[1], 30);
  assert.deepEqual(warn({ leftLowerLeg: [90, 0, 15] }), [['leftLowerLeg', 'z', [-10, 10]]]);
  assert.deepEqual(warn({ leftLowerArm: [0, -165, 0], rightLowerArm: [0, 165, 0] }), []);
  assert.deepEqual(warn({ leftLowerArm: [0, -170, 0] }), [['leftLowerArm', 'y', [-165, 5]]]);
  assert.deepEqual(warn({ rightLowerArm: [0, 170, 0] }), [['rightLowerArm', 'y', [-5, 165]]]);
});
```

`check()` 只讀取 `bones`，因此可直接傳入 `{ bones }`。左右手肘的上限在 `defaults` 中分開寫，因此兩側都要測超出上限的情況。這段測試在新值下通過，舊值下失敗。

`test/render.test.mjs` 第 776 行把 `leftLowerLeg: [150, 0, 0]` 改成 `leftLowerLeg: [170, 0, 0]`，其餘不變。這段測試要的是「`--clamp` 會截斷某個角度」，170 度在新值下仍超出並截斷到 155 度。

- 替代方案：在 render 測試改用 `--limits` 指定 135 度。不採用，要多寫一個限制檔，而改一個數字就能維持原本的測試意圖。

### D4：文件

`docs/pose/library.md` 第 19 行整行改成：

```md
VRoid Studio 不限制膝蓋的扭轉與側彎，因此多數姿勢的小腿會超出預設角度限制，其中以側彎（Z 軸）最常見，執行 `validate` 時會列出警告。這些姿勢保留原本的角度，警告不影響出圖。
```

`docs/pose/import.md` 第 50 行整行改成：

```md
VRoid Studio 不限制膝蓋的扭轉與側彎，因此多數姿勢的小腿會超出預設角度限制。匯入時保留原本的角度，若要比較截斷後的結果，可執行 `node dist/cli.js validate out/pose.json --clamp`。
```

- 根據：新值下有小腿警告的 VRoid 姿勢為 34／52 份，仍是多數；小腿警告 51 筆中 Z 軸占 37 筆。
- `docs/pose/format.md` 第 23 行的「角度限制只是經驗法則」仍成立，不修改。文件不寫入警告數量或預設值。

## Risks / Trade-offs

- [依賴 135 度截斷結果的既有使用者姿勢] → 專案尚未發布，不提供相容設定；需要舊值的人可用 `--limits` 指定。
- [IK 求解的角度可能改選另一組等價表示，`resolved.json` 的數字因而不同] → 旋轉相同，未加 `--clamp` 時畫面相同；`headless-runtime` 的等價角度規則不變，`test/ik.test.mjs` 與 Pose Studio 測試在新值下通過。
- [放寬後少了部分提醒，例如扭轉 20 度的小腿不再警告] → 使用者核准的取捨；小腿 Z 軸維持 ±10 度，膝蓋側彎仍會警告。
- [新數值被誤認為量測得到的人體範圍] → 文件沿用「經驗法則」的說法，不引用研究數據。

## Migration Plan

不需要遷移。回復時還原本變更的提交即可。
