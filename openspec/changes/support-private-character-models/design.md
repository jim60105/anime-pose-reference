# Design

## Context

`src/cli.ts` 的 `preview` 與 `render` 依序選用 `--model`、`ANIME_POSE_MODEL`、`models/studio.vrm`。`scripts/gallery.mjs` 的 `custom` 依序讀取第一個位置參數與環境變數，無自訂路徑時使用同一具人偶。圖庫會遍歷姿勢庫，內建人偶寫入 `previews/`，自訂模型寫入 `out/model-check/` 並另存 JSON。兩種路徑都可能覆寫同名檔案。

## Goals / Non-Goals

- 讓簽出後的專案具有可直接存放私人角色的目錄。角色仍以路徑選用，無須新增模型管理指令。
- 讓本機驗收可重複執行，每次使用獨立且已受 Git 忽略的輸出路徑。
- 不改動內建人偶、姿勢、預覽、渲染器、CLI 的參數與輸出格式。`HANDOFF.md` §2 以外的驗收不在本次範圍。

## Decisions

### 角色目錄

新增 `characters/.gitignore`，內容如下。以這份規則追蹤父目錄，並忽略使用者新增的 VRM、其他副檔名、隱藏檔與子目錄。保留根目錄規則與內建人偶的例外。

```gitignore
/*
!/.gitignore
```

從專案根目錄可執行 `npm run gallery -- characters/avatar.vrm`，或將 `characters/avatar.vrm` 傳給 `preview` 與 `render` 的 `--model`。也可將此路徑設為 `ANIME_POSE_MODEL`。`characters/` 只是放置路徑；不掃描、不依檔名猜測角色，也不限制原有的外部本機路徑。

### 圖庫輸出

在 `scripts/gallery.mjs` 的 `custom`、`model` 與 `dir` 附近讀取 `process.argv[3]`。第二個位置參數是自訂模型專用的輸出目錄，指令為 `npm run gallery -- <model> <new-directory>`。使用環境變數選模時傳 `""` 作為第一個參數。第二個參數若傳入空字串，回報參數錯誤。未選用自訂模型時，拒絕第二個參數並回報須指定模型。

有指定輸出目錄時，先以不含 `recursive` 的 `mkdirSync(dir)` 建立目錄，再呼叫 `connectBackend()`。既有路徑與不存在的上層目錄都由檔案系統錯誤中止。直接建立目錄可避免先檢查再建立的競爭。省略第二個參數時保留原有 `mkdirSync(dir, { recursive: true })` 與輸出位置。保留原有迴圈與 `try/finally`；若瀏覽器啟動或渲染失敗，可能留下空目錄或部分檔案，下次使用新目錄。

### §2 本機驗收

在專案根目錄執行，先依 README 準備 Node、Chromium 與建置結果。供驗收的模型保持原位，使用 `MODEL` 傳入已授權、來源可信且資源內嵌的本機檔案路徑。命令手動執行；CI 不設定 `MODEL`。以下命令不複製模型，也不寫入原檔。

```bash
(
  set -eu
  : "${MODEL:?Set MODEL to the local VRM path}"
  test -f "$MODEL" && test -r "$MODEL" || exit 1
  test "$(git ls-files -- characters out)" = characters/.gitignore
  for p in characters/probe.vrm characters/.private characters/nested/probe.json out/private-probe/result.json; do
    git check-ignore -q -- "$p" || exit 1
  done
  umask 077
  mkdir -p out
  run=$(mktemp -d out/private-character.XXXXXXXX)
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
  printf '%s\n' "$run"
)
```

1. 以 `node dist/cli.js list` 核對圖庫中的姿勢 ID。§2 的五項姿勢各應有同名 PNG 與 JSON。打開每份 JSON，確認 `framing.clipped` 為 `false`，檢查 `missingBones` 與 `warnings`，判斷缺骨或警告是否影響該姿勢；有影響時先處理再重驗。比對單張預覽的 `report.json` 與正式輸出的 `keypoints.json`，確認同一姿勢使用同一模型及關節資訊。內建對照預覽應顯示 Studio 人偶。
2. 以正面圖檢查角色朝 +Z。在揮手姿勢檢查角色右手抬起及手指方向；用側視檢查腳底貼地與坐姿膝蓋彎曲，用俯視檢查叉腰時掌心朝向。若為 VRM 0.x，另外檢查轉向與手勢是否反轉。若模型比例或關節角度需修正，將 `extends` 衍生姿勢 JSON 存在該次目錄，保留內建基準；相機調整寫入衍生檔的 `camera`。先執行 `validate`，再以不同的輸出子目錄重跑 `preview` 或 `render`。
3. 以彩圖核對原材質及頭髮；用彩圖和剪影對照透明邊，再從 `part_id.png` 檢查部位分界。若有 MToon 材質，核對對應材質效果。附註既有 alpha 門檻可能使半透明邊界與彩圖略有差異。結果與備註留在忽略目錄內，不提交模型、報告、衍生檔或影像。

## Risks / Trade-offs

- 舊有無輸出參數用法仍會更新各自的預設路徑。文件中的私人驗收固定使用新目錄，不執行會重建 `previews/` 的預設圖庫指令。
- Git 忽略規則不會阻止強制加入。驗收不使用 `git add -f`，也不將模型或產物上傳至 CI、遠端或附件。
