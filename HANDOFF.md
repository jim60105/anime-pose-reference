# 本機交接與驗收

## 雲端完成範圍

已用 Node 24、Debian 13、Chromium 156 和 SwiftShader 跑通無頭 WebGL2。五種姿勢用原創的 Studio VRM 1.0 測試人偶預覽，主視圖皆未裁切。自動測試涵蓋繼承、手勢、鏡像、限制、錯誤輸入、常駐行程重用、裁切、貼地、關節投影、資料通道與綠色通道反轉。未下載或散布 VRoid 範例模型。

本機要確認的部分是實際顯示驅動、目標角色模型和下游控制圖。下列指令在解壓縮後的專案根目錄執行。

## 1. 確認 Linux 驅動

```bash
node --version
npm ci
npx playwright install chromium
npm test
env -u ANIME_POSE_CHROMIUM -u VK_DRIVER_FILES -u VK_ICD_FILENAMES TMPDIR="$(mktemp -d)" node dist/cli.js doctor
```

- [ ] Node 為 v24 或更新版本。已有系統 Chromium 可略過下載。若缺系統函式庫，可依 Playwright 文件安裝 Chromium 依賴。
- [ ] 每次執行 `doctor` 都用新的 `TMPDIR`，避免連到沿用舊設定的常駐行程。查看 `devices` 和 `icds`，確認裝置與驅動程式設定檔。Fedora 若只安裝系統 Chromium，`executablePath` 應為 `/usr/bin/chromium-browser`。實體 GPU 可用時，確認 `backend` 為 `vulkan`、`renderer` 與顯示卡型號相符，且 `errors` 為空陣列。
- [ ] `backend` 表示哪一次嘗試成功，`renderer` 才是實際使用的渲染器。若指定相容的 Mesa 設定檔，首輪 `vulkan` 也可能顯示 `llvmpipe`。純 CPU 主機可在 Debian 或 Ubuntu 安裝 `mesa-vulkan-drivers`。首輪 Vulkan 失敗或略過後，程式會將所有 Lavapipe 設定檔交給 Vulkan 載入器選用。若仍無法建立 WebGL2，再依序嘗試 EGL 和 SwiftShader。

在同時安裝 `lvp_icd.i686.json` 和 `lvp_icd.x86_64.json` 的 x86_64 主機上，讓首輪 Vulkan 只看到 32 位元驅動程式：

```bash
icd=/usr/share/vulkan/icd.d/lvp_icd.i686.json
env -u ANIME_POSE_CHROMIUM TMPDIR="$(mktemp -d)" VK_DRIVER_FILES="$icd" VK_ICD_FILENAMES="$icd" node dist/cli.js doctor
```

- [ ] 確認 `backend` 為 `lavapipe`、`renderer` 顯示 Mesa 的 `llvmpipe`，且 `errors` 保留首輪 `vulkan` 的錯誤。

## 2. 換成自己的模型

在專案根目錄執行，先依 README 準備 Node、Chromium 與建置結果。若內建模型或預覽有尚未提交的變更，須先另找內容乾淨的簽出環境驗收。供驗收的模型保持原位，使用 `MODEL` 傳入已授權、來源可信且資源內嵌的本機檔案路徑。命令手動執行；CI 不設定 `MODEL`。可將模型放在 `characters/`，或直接使用專案外的原檔。以下命令不複製模型，也不寫入原檔。

```bash
(
  set -eu
  : "${MODEL:?Set MODEL to the local VRM path}"
  test -f "$MODEL" && test -r "$MODEL" || exit 1
  git diff --quiet HEAD -- previews models/studio.vrm || {
    printf '%s\n' 'Built-in assets must be unchanged before acceptance.' >&2
    exit 1
  }
  root=$(pwd -P)
  input=$(realpath -sm -- "$MODEL")
  resolved=$(realpath -e -- "$MODEL")
  for p in "$input" "$resolved"; do
    case "$p" in
      "$root"/*)
        git check-ignore -q -- "${p#"$root"/}" 2>/dev/null || {
          printf '%s\n' 'An in-checkout model must be untracked and ignored.' >&2
          exit 1
        }
        ;;
    esac
  done
  test "$(git ls-files -- characters out)" = characters/.gitignore
  for p in characters/probe.vrm characters/.private characters/nested/probe.json out/private-probe/result.json; do
    git check-ignore -q -- "$p" || exit 1
  done
  umask 077
  mkdir -p out
  run=$(mktemp -d out/private-character.XXXXXXXX)
  printf '%s\n' "$run"
  git check-ignore -q -- "$run/gallery/probe.json"
  git check-ignore -q -- "$run/preview/report.json"
  git check-ignore -q -- "$run/render/keypoints.json"
  export ANIME_POSE_MODEL="$MODEL"
  npm run gallery -- "" "$run/gallery"
  node dist/cli.js preview wave-casual --out "$run/preview"
  node dist/cli.js render wave-casual --out "$run/render"
  unset ANIME_POSE_MODEL
  node dist/cli.js preview wave-casual --out "$run/builtin"
  git diff --quiet HEAD -- previews models/studio.vrm
  test -z "$(git ls-files -- "$run")"
  node --input-type=module - "$run" <<'JS'
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { PNG } from 'pngjs';

const run = process.argv[2];
const poses = JSON.parse(execFileSync(process.execPath, ['dist/cli.js', 'list'], { encoding: 'utf8' }));
const read = (folder, file) => readFileSync(join(run, folder, file));
const png = (folder, name) => PNG.sync.read(read(folder, `${name}.png`));
function report(folder, name, id) {
  const value = JSON.parse(read(folder, `${name}.json`));
  assert.equal(value.id, id);
  assert.equal(value.framing.clipped, false, `${id}: clipped`);
  assert.ok(Array.isArray(value.missingBones), `${id}: missingBones`);
  assert.ok(Array.isArray(value.warnings), `${id}: warnings`);
  return value;
}
const gallery = new Map();
for (const { id } of poses) {
  png('gallery', id);
  gallery.set(id, report('gallery', id, id));
}
const id = 'wave-casual';
png('preview', 'debug_sheet');
const preview = report('preview', 'report', id);
const render = report('render', 'keypoints', id);
for (const channel of ['color', 'silhouette', 'depth', 'normal', 'openpose', 'part_id']) {
  const { width, height } = png('render', channel);
  assert.deepEqual([width, height], preview.camera.resolution);
}
for (const field of ['id', 'model', 'vrmVersion', 'camera', 'joints']) {
  assert.ok(isDeepStrictEqual(preview[field], gallery.get(id)[field]), `gallery/preview: ${field}`);
  assert.ok(isDeepStrictEqual(preview[field], render[field]), `preview/render: ${field}`);
}
JS
)
```

1. 檢查圖庫每份 JSON 的 `missingBones` 與 `warnings`，判斷缺骨或警告是否影響姿勢；有影響時先處理再重驗。若命令回報裁切，到列出的輸出目錄檢查構圖。比對自訂模型與內建對照預覽，前者應顯示本機選定的角色，後者應顯示 Studio 人偶。報告的模型名稱可能重複，欄位相等只代表圖庫、預覽與正式輸出一致，不能取代角色外觀比對。
2. 以正面圖檢查角色朝 +Z。在揮手姿勢檢查角色右手抬起及手指方向；用側視檢查腳底貼地與坐姿膝蓋彎曲，用俯視檢查叉腰時掌心朝向。若為 VRM 0.x，另外檢查轉向與手勢是否反轉。若模型比例或關節角度需修正，將 `extends` 衍生姿勢 JSON 存在該次目錄，保留內建基準；相機調整寫入衍生檔的 `camera`。先執行 `validate`，再以不同的輸出子目錄重跑 `preview` 或 `render`。
3. 以彩圖核對原材質及頭髮；用彩圖和剪影對照透明邊，再從 `part_id.png` 檢查部位分界。若有 MToon 材質，檢查其材質效果。附註既有 alpha 門檻可能使半透明邊界與彩圖略有差異。結果與備註留在忽略目錄內，不提交模型、報告、衍生檔或影像。

上方命令結束後，子 Shell 設定的 `ANIME_POSE_MODEL` 不再生效。重驗衍生姿勢時，請在 `preview` 或 `render` 指令加上 `--model "$MODEL"`。第 3 節沿用 `MODEL`，另建目錄比對兩種姿勢。

## 3. 比對法線方向

預設 `--normal-x right --normal-y up` 以畫面右方、上方為正。`--normal-x left` 只反轉前景法線的紅色通道，不會左右翻轉影像。請另記渲染選項，`keypoints.json` 不記錄 X 軸方向。

這項診斷可略過，CI 不執行。先依第 2 節確認模型授權、讀取權限與忽略規則。開啟子 Shell，依序執行以下各段。暫存目錄採用短路徑，以免常駐行程的通訊端路徑過長。

```bash
export MODEL
bash
set -eu
umask 077
mkdir -p out
run=$(mktemp -d out/normal.XXXXXXXX)
git check-ignore -q "$run/probe.png"
TMPDIR=$(mktemp -d /tmp/normal.XXXXXXXX)
export TMPDIR
p=wave-casual
node dist/cli.js render "$p" --model "$MODEL" --out "$run/$p-base"
```

用本機 NormalBaeDetector 處理 `"$run/$p-base/color.png"`，保留原解析度與構圖，以 RGB PNG 存為 `"$run/$p-bae.png"`。每次比對前，確認該次 `color.png` 的尺寸與解碼後的像素和偵測器輸入完全相同。若舊參考圖的輸入遺失或不同，請用本次彩圖重新產生參考圖。

```bash
node scripts/compare-normal.mjs "$run/$p-base" "$run/$p-bae.png"
```

若只有 X 建議 `flip`，改用 `left`，再與同一張參考圖比對：

```bash
node dist/cli.js render "$p" --model "$MODEL" --normal-x left --out "$run/$p-left"
cmp "$run/$p-base/color.png" "$run/$p-left/color.png"
node scripts/compare-normal.mjs "$run/$p-left" "$run/$p-bae.png"
```

預期 X 的 `meanError` 降低，建議改為 `keep`，Y、Z 誤差不變。若 Y 也建議 `flip`，可加上 `--normal-y down`，改用新目錄重算。若為 `uncertain`，請換姿勢複核；若 Z 反向或結果矛盾，先核對 RGB 色序、構圖與座標系。

將 `p=wave-casual` 換成 `p=seated`，從設定姿勢開始重做，再以 `exit` 離開子 Shell。模型與權重留在本機原處，影像和報告留在忽略目錄。不要提交私人路徑、識別資訊或產物。結果只適用於這次方向診斷，不能推論其他 NormalBae 流程的預設方向或下游生成品質。

## 4. 驗收下游圖片

- [ ] 在有權使用的 Muse 或本機 ComfyUI 工作流，使用同一提示詞與種子比較彩圖、深度及剪影。已預處理的控制圖避免重複預處理。檢查構圖、頭部朝向、肢體前後與服裝變化。
- [ ] 若使用支援的 ControlNet 模型，可從 Depth 權重 0.5 試起，另加 OpenPose Full 比較手勢。這是調試起點，未在雲端驗證效果。
- [ ] 留下模型版本、姿勢 JSON、渲染選項、下游模型和種子。確認需要的接觸動作與整合方式後，再以 OpenSpec 評估 IK 或 MCP。兩者均不在本版。
