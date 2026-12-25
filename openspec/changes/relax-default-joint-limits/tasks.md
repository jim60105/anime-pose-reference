# Tasks

第 1、3、4 組可自動驗證，只需要專案根目錄的 `npm ci` 與可用的 Chromium。第 2 組需要使用者本機的 `/tmp/pose`（52 份 `.vroidpose`，只讀取，不修改、不提交）；目錄不存在或不足 52 份時停止並請使用者提供，不跳過。執行 CLI 或測試時取消設定 `ANIME_POSE_MODEL`，並把 `ANIME_POSE_STUDIO_DIR` 指向暫存目錄。不修改 design.md Non-Goals 列出的檔案；使用者尚未核准提交的 `SKILL.md` 修改**已經在索引中**（`git status --short` 顯示 `M  SKILL.md`），保持原樣，不提交、不還原、不移出索引。因此提交本變更時一律以明確路徑提交，例如 `git commit -s -F - -- src/pose.ts test/pose.test.mjs ...`，不可只執行 `git add` 加上不帶路徑的 `git commit`。1.1、1.2、3.2 的 `git diff --numstat` 檢查比對的是工作目錄與索引，須在暫存或提交這些檔案之前執行。

## 1. 預設限制與測試

- [ ] 1.1 依 design.md D1 修改 `src/pose.ts` 的 `defaults` 迴圈中 `LowerLeg` 與 `LowerArm` 兩行，並依 D3 修改 `test/pose.test.mjs`（第 91、92 行改為三行斷言，在 `relative inheritance, presets, override and limits` 測試之後新增 `default limits for knee flexion, shin twist and elbow flexion` 測試）。驗證：`npm run build && node --test test/pose.test.mjs` 全部通過；`git diff --numstat -- src/` 只列出 `src/pose.ts`，且新增與刪除各 2 行。
- [ ] 1.2 依 D3 把 `test/render.test.mjs` 第 776 行的 `leftLowerLeg: [150, 0, 0]` 改為 `leftLowerLeg: [170, 0, 0]`。驗證：`env -u ANIME_POSE_MODEL ANIME_POSE_STUDIO_DIR="$(mktemp -d)" node --test test/render.test.mjs` 全部通過；`git diff --numstat -- test/render.test.mjs` 為新增與刪除各 1 行。

## 2. 已提交的 VRoid 姿勢（需要本機 `/tmp/pose`）

- [ ] 2.1 依 D2 在專案根目錄執行下列指令，確認新值下重新轉換的角度與已提交的 `poses/vroid-*.json` 相同。驗證：最後一行為 `52 files, 0 differences`，且沒有任何 `DIFF` 行；`git status --short -- poses/ previews/` 沒有輸出。若出現 `DIFF`，停止並把輸出回報給使用者，不修改姿勢檔。

  ```sh
  node --input-type=module -e '
  import { readFileSync } from "node:fs";
  import { execSync } from "node:child_process";
  import { convertVroid, defaultId } from "./dist/vroid.js";
  const files = execSync("find /tmp/pose -name \"*.vroidpose\"").toString().trim().split("\n");
  let diff = 0;
  for (const f of files) {
    const committed = JSON.parse(readFileSync(`poses/vroid-${defaultId(f)}.json`, "utf8")).bones;
    const input = JSON.parse(readFileSync(f, "utf8").replace(/^\uFEFF/, ""));
    const bones = convertVroid(input, { id: "x", description: "x", camera: {} }).bones;
    for (const bone of new Set([...Object.keys(bones), ...Object.keys(committed)]))
      if (JSON.stringify(bones[bone]) !== JSON.stringify(committed[bone])) {
        diff++;
        console.log("DIFF", f, bone, JSON.stringify(committed[bone]), JSON.stringify(bones[bone]));
      }
  }
  console.log(files.length, "files,", diff, "differences");
  '
  ```

## 3. 文件

- [ ] 3.1 在專案根目錄執行下列指令重新計算內建姿勢的警告，作為 3.2 文件敘述的依據。驗證：沒有 `HAND-MADE` 行，輸出為 `{"total":65,"poses":39,"leg":34,"axes":{...}}`，`axes` 只含 `LowerLeg.z` 37、`LowerLeg.y` 14、`Hand.x` 8、`Hand.z` 6（鍵的順序不拘）。把輸出寫進實作回報；若數字不同，回報實際數字，且只有在 `leg` 仍超過 26（52 份的一半）、`LowerLeg.z` 仍多於 `LowerLeg.y` 時才繼續 3.2，否則停止並請使用者決定文件寫法。

  ```sh
  node --input-type=module -e '
  import { readdirSync } from "node:fs";
  import { check, loadPose } from "./dist/pose.js";
  let total = 0, poses = 0, leg = 0;
  const axes = {};
  for (const f of readdirSync("poses")) {
    const w = check(loadPose(`poses/${f}`)).warnings;
    if (!f.startsWith("vroid-") && w.length) console.log("HAND-MADE", f, w.length);
    if (!w.length) continue;
    total += w.length;
    poses++;
    if (w.some((x) => x.bone.endsWith("LowerLeg"))) leg++;
    for (const x of w) {
      const k = x.bone.replace(/^(left|right)/, "") + "." + x.axis;
      axes[k] = (axes[k] ?? 0) + 1;
    }
  }
  console.log(JSON.stringify({ total, poses, leg, axes }));
  '
  ```

- [ ] 3.2 依 D4 整行取代 `docs/pose/library.md` 第 19 行與 `docs/pose/import.md` 第 50 行。驗證：`grep -c '不限制膝蓋的扭轉與側彎' docs/pose/library.md docs/pose/import.md` 兩個檔案各為 1；`grep -rn '不限制膝蓋扭轉' docs/` 沒有輸出；`git diff --numstat -- docs/` 只列出這兩個檔案，各新增與刪除 1 行。

## 4. 整合

- [ ] 4.1 執行 `env -u ANIME_POSE_MODEL ANIME_POSE_STUDIO_DIR="$(mktemp -d)" npm test`。驗證：建置、全部 Node.js 測試與 `openspec validate --all --strict` 通過；`git status --short` 除了 `SKILL.md` 與本變更修改的 `src/pose.ts`、`test/pose.test.mjs`、`test/render.test.mjs`、`docs/pose/library.md`、`docs/pose/import.md`、`openspec/changes/relax-default-joint-limits/` 之外沒有其他項目（`schemas/pose.v1.schema.json` 與 `models/studio.vrm` 重建後不得有差異）。提交後再確認 `git diff --cached --name-only -- SKILL.md` 仍印出 `SKILL.md`，且 `git show --stat HEAD` 不含 `SKILL.md`。

## Workflow follow-up

- 實作完成並通過審查後歸檔本變更，歸檔後執行 `npm run spec`。
