# Design

## Context

動機見 proposal.md。前置條件是 `add-vroidpose-import` 已歸檔：`node dist/cli.js import <file> --id <id> -o <file>` 輸出獨立姿勢檔，拒絕覆寫既有檔案，成功時印出 `{ id, file, warnings }`。

- 來源：使用者下載的 `/tmp/pose`，五個資料夾 `VRoidPoseCollection_01_revised`、`VRoidPoseCollection_02` 至 `_05`，共 52 份。資料夾內沒有授權檔；授權取自 BOOTH 商品頁 <https://brand-new-tokyo.booth.pm/items/4662062>（作者 initialK，免費）：作者認為姿勢不受著作權保護，個人與企業皆可自由使用（含商業用途），也可宣稱為自己的作品；條件是不得妨礙作者使用這些姿勢檔，作者不對任何損害負責。使用者已確認授權沒有問題。
- `/tmp/pose` 是使用者的下載，只讀取、不修改，也不提交原始 `.vroidpose`。
- `src/pose.ts` 的 `list()` 讀取 `poses/*.json`（不含子資料夾），`locatePose` 以 `poses/<id>.json` 解析 ID，Pose Studio 以 `dirname(path) === libraryDirectory()` 判斷內建姿勢並改寫衍生檔。因此姿勢必須放在 `poses/` 第一層。
- `test/pose.test.mjs` 的 `library, generated schema and versions` 測試目前斷言 `list().length === 5`，並要求每份內建姿勢在預設限制下沒有警告。規劃時以轉換邏輯計算 52 份，只有 `017_Tachi7`、`071_GenkiTachi04`、`084_Boxercise`、`086_Tachi26` 沒有警告；其餘多為小腿 Y/Z 扭轉，少數為手腕或前臂。若改用截斷，四肢方向的最大偏移中位數為 12 度，14 份超過 20 度。
- `scripts/gallery.mjs` 為 `list()` 的每份姿勢把 `debug_sheet` 寫成 `previews/<id>.png`，每張約 270 KB。

## Goals / Non-Goals

**Goals:**

- 52 份姿勢都能以 ID 執行 `validate`、`preview`、`render`，並可在 `extends` 中引用。
- 保留五份手工姿勢「不超出預設限制」的測試保證。

**Non-Goals:**

- 不修改 `src/`、`scripts/`、預設角度限制、JSON Schema 或 `openspec/specs/`。
- 不截斷角度，不調整個別姿勢的相機，不新增子資料夾或分類欄位。
- 不提交原始 `.vroidpose`，不重新提交五份手工姿勢的預覽圖（它們已在 `fix-mannequin-thumb-and-hand-presets` 中以新的人偶與手勢重新產生）。

## Decisions

### D1：ID 與檔名

ID 為 `vroid-` 加上 `defaultId(檔名)`，即副檔名去掉、轉小寫、非 `[a-z0-9]` 的連續字元換成 `-`。規劃時確認 52 個 ID 互不重複，例如 `003-2_Tachi11` → `vroid-003-2-tachi11`、`074_Show_Tachi2` → `vroid-074-show-tachi2`、`075_Suwari02` → `vroid-075-suwari02`。檔案路徑為 `poses/<id>.json`。

- 理由：前綴讓 `list` 的輸出與預覽圖依來源分組，保留原編號可對回作者的檔案。
- 替代方案：改成描述性的英文 ID（如 `seated-sideways`）。不採用，因為 52 份中有 30 份名稱只是「Tachi + 編號」（站姿），難以取出不重複的描述名稱。

### D2：匯入指令

在專案根目錄執行，照抄：

```sh
npm run build
for f in /tmp/pose/*/*.vroidpose; do
  b=$(basename "$f" .vroidpose)
  id="vroid-$(printf %s "$b" | tr 'A-Z' 'a-z' | sed -E 's/[^a-z0-9]+/-/g; s/^-+|-+$//g')"
  node dist/cli.js import "$f" --id "$id" -o "poses/$id.json" || echo "FAIL $f"
done
```

預期沒有 `FAIL`，`ls poses/vroid-*.json | wc -l` 為 52。輸出的 `$schema` 會是 `../schemas/pose.v1.schema.json`，與現有內建姿勢相同。

### D3：描述

匯入後只修改每份檔案的 `description` 欄位（用 `src/pose.ts` 的 `documentJson` 重新寫檔或直接編輯該行，其他欄位與順序不變），格式為 `VRoid 姿勢集 <原檔名>：<一句描述>。`，例如 `VRoid 姿勢集 075_Suwari02：側坐，雙腿併攏斜向右側，雙手輕放。`。描述依原檔名的日文羅馬拼音與 D4 的預覽圖撰寫，實作者必須逐一開啟 `previews/<id>.png` 看過再寫，不可只依名稱推測；遵守專案的臺灣正體中文用語。描述不影響渲染，所以預覽圖在描述之前產生即可，不必重繪。名稱對照：

| 羅馬拼音 | 意思 |
| --- | --- |
| `Tachi`、`Tachie` | 站姿、立繪 |
| `VTuberTachie` | VTuber 立繪站姿 |
| `GenkiTachi` | 活力站姿 |
| `Show_Tachi` | 展示用站姿 |
| `Peace`、`GalPeace` | 比 YA、辣妹風比 YA |
| `Suwari` | 坐姿 |
| `Yubisashi` | 用手指指向 |
| `OshieteAgeru` | 「我來教你」的手勢 |
| `FurimukiKatateNobashi` | 回頭並伸出單手 |
| `TachiUshirode` | 站姿，雙手放在背後 |
| `TachiKatateTsukidashi` | 站姿，單手向前伸出 |
| `Ibari` | 神氣挺胸 |
| `Boxercise` | 拳擊有氧 |
| `Kakatonaoshi` | 調整鞋跟 |

### D4：預覽圖

在匯入之後、撰寫描述之前，執行 `mkdir -p out && set -o pipefail && env -u ANIME_POSE_MODEL npm run gallery | tee out/vroid-gallery.log`，保留每份姿勢的 `clipped`、`missing`、`warnings` 供 D7 使用。它會重繪全部 57 張；五份手工姿勢沒有改動，執行 `git restore previews/standing-neutral.png previews/seated.png previews/look-back.png previews/wave-casual.png previews/hands-on-hips.png` 丟棄重繪結果，只提交 `previews/vroid-*.png`。

### D5：測試

只修改 `test/pose.test.mjs` 的 `library, generated schema and versions` 測試，其他測試不動。把前兩行換成：

```js
const poses = list();
assert.deepEqual(
  poses.map(({ id }) => id).filter((id) => !id.startsWith('vroid-')).sort(),
  ['hands-on-hips', 'look-back', 'seated', 'standing-neutral', 'wave-casual'],
);
for (const { id } of poses) {
  const pose = loadPose(id);
  if (!id.startsWith('vroid-')) assert.deepEqual(check(pose).warnings, [], id);
  else {
    const raw = readSource(locatePose(id)).raw;
    assert.equal(raw.extends, undefined, id);
    assert.deepEqual(Object.keys(raw.camera).sort(), ['focalLengthMm', 'position', 'resolution', 'rollDeg', 'target'], id);
  }
}
```

`readSource` 與 `locatePose` 已由該檔匯入。後兩行（Schema 比對與 `$schema` 檢查）保持不變。

- 第一個斷言排序後列出五份手工姿勢，刪除或改名手工姿勢仍會失敗；`vroid-` 姿勢的數量不固定，使用者審查後刪除部分姿勢也不必改測試。
- 理由：總數斷言會隨匯入資料變動，不屬於行為；匯入姿勢的價值在於不依賴其他檔案，所以檢查的是獨立性。手工姿勢仍維持零警告。
- 替代方案：截斷後收錄以通過原測試（偏移過大，見 Context），或只收錄 4 份沒有警告的姿勢（不符合使用者想收錄姿勢集的目標）。兩者列為使用者可推翻的決定。

### D6：文件

- `docs/pose/library.md`：第一段改為「專案內建五份手工姿勢，以及從 VRoid 姿勢集轉換的 52 份姿勢」，其餘說明不變。現有表格保留並加上小標題「## 手工姿勢」。新增「## VRoid 姿勢集」一節：先用一段文字說明來源（作者 initialK、BOOTH 連結）、ID 以 `vroid-` 開頭、多數姿勢在預設限制下會出現角度警告但保留原值、權重低於 1 或比讚的那隻手寫的是明確指骨（以 `extends` 繼承時只改 `handPreset` 不會改變手指，須覆寫指骨），並連到 [匯入 VRoid Studio 姿勢](import.md)；再放一張與現有表格同欄位的表格，每列為四視圖（`https://cdn.jsdelivr.net/gh/jim60105/anime-pose-reference@master/previews/<id>.png ':size=200'`）、ID（連到 `https://github.com/jim60105/anime-pose-reference/blob/master/poses/<id>.json`）與 D3 的描述（去掉「VRoid 姿勢集 <原檔名>：」前綴）。列的順序依 ID 排序。
- `docs/license.md`：在「模型授權」之後新增「## 姿勢資料授權」，說明 `poses/vroid-*.json` 轉換自 initialK 的 VRoid Pose Collection（附 BOOTH 連結），並以臺灣正體中文摘要 Context 中的使用條件。
- `AGENTS.md`：把「逐一檢查 `previews/` 下五張四視圖的構圖與關節方向。」改為「逐一檢查 `previews/` 下受影響姿勢的四視圖構圖與關節方向；只改單一姿勢時，丟棄其他預覽圖的重繪結果。」

### D7：人工審查文件

實作者建立 `openspec/changes/import-vroid-pose-collection/review.md`：一張 52 列的表格，欄位為 ID、`import` 回報的警告數、`out/vroid-gallery.log` 中該姿勢的 `clipped`、預覽圖路徑、描述、使用者結論（保留／刪除），表格前列出檢查項目：身體朝向是否為正面、左右是否對調、手勢是否大致符合名稱、構圖是否裁掉手腳、描述是否符合圖片。這份文件不屬於自動測試，由使用者填寫。

## Risks / Trade-offs

- [儲存庫增加約 14 MB 的預覽圖；`npx skills add` 會複製整個儲存庫，每次安裝與更新 skill 都會下載這些圖；`docs/pose/library.md` 一頁會載入 52 張原尺寸 PNG，`:size=200` 只縮小顯示] → 與現有預覽圖同一套機制；若使用者不接受，可改為只在 `docs/pose/library.md` 列出 ID 與描述，不提交 `previews/vroid-*.png`。
- [48 份姿勢在 `validate` 時出現警告，可能讓人以為內建姿勢有錯] → `docs/pose/library.md` 說明原因；手工姿勢仍零警告。
- [`standing-neutral` 的全身相機可能裁到坐姿或大動作] → 列入 D7 的審查項目；使用者標記刪除或日後另開變更調整相機。
- [`/tmp/pose` 在實作前被清除] → 匯入任務無法進行，實作者停止並請使用者重新提供姿勢集。
