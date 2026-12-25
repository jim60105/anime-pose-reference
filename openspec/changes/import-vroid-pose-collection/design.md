# Design

## Context

動機見 proposal.md。前置條件是 `add-vroidpose-import` 已歸檔：`node dist/cli.js import <file> --id <id> -o <file>` 輸出獨立姿勢檔，拒絕覆寫既有檔案，成功時印出 `{ id, file, warnings }`。`fix-mannequin-thumb-and-hand-presets` 已歸檔，`master` 上的五張手工預覽圖已以修正後的人偶與手勢產生。

- 來源：使用者下載的 `/tmp/pose`，五個資料夾 `VRoidPoseCollection_01_revised`、`VRoidPoseCollection_02` 至 `_05`，共 52 份。資料夾內沒有授權檔；授權取自 BOOTH 商品頁 <https://brand-new-tokyo.booth.pm/items/4662062>（作者 initialK，免費）：作者認為姿勢不受著作權保護，個人與企業皆可自由使用（含商業用途），也可宣稱為自己的作品；條件是不得妨礙作者使用這些姿勢檔，作者不對任何損害負責。使用者已確認授權沒有問題，並決定 52 份全部收錄。
- `/tmp/pose` 是使用者的下載，只讀取、不修改，也不提交原始 `.vroidpose`。
- `src/pose.ts` 的 `list()` 讀取 `poses/*.json`（不含子資料夾），`locatePose` 以 `poses/<id>.json` 解析 ID，Pose Studio 以 `dirname(path) === libraryDirectory()` 判斷內建姿勢並改寫衍生檔。因此姿勢必須放在 `poses/` 第一層。
- `test/pose.test.mjs` 的 `library, generated schema and versions` 測試目前斷言 `list().length === 5`，並要求每份內建姿勢在預設限制下沒有警告。規劃時以轉換邏輯計算 52 份，只有 `017_Tachi7`、`071_GenkiTachi04`、`084_Boxercise`、`086_Tachi26` 沒有警告；其餘多為小腿 Y/Z 扭轉，少數為手腕或前臂。若改用截斷，四肢方向的最大偏移中位數為 12 度，14 份超過 20 度。
- `scripts/gallery.mjs` 為 `list()` 的每份姿勢把 `debug_sheet` 寫成 `previews/<id>.png`，不會刪除已不存在姿勢的舊圖。目前五張 PNG 每張約 260 至 340 KB，合計約 1.46 MB。
- `src/`、`scripts/`、`test/` 都不讀取預覽圖。預覽圖只出現在 `docs/pose/library.md` 的五個 jsDelivr 網址（`.png` 結尾）；`docs/development.md`、`docs/workflow.md` 與 `AGENTS.md` 提到 `previews/` 目錄。`docs/workflow.md` 只說明圖庫寫入 `previews/`，這在本變更後仍然正確，不必修改。
- 轉換工具 `format-converter.sh` 是使用者既有的工具，公開儲存庫為 <https://github.com/jim60105/sd-image-format-converter>，需要 ImageMagick 與 ExifTool 12.81 以上版本。用法為 `format-converter.sh '<篩選樣式>' .avif`：它在目前目錄以 `find . -type f -name` 遞迴搜尋符合樣式的檔案，把每個輸出寫到目前目錄、沿用原檔的主檔名，已存在的輸出會被覆寫，來源檔保留不動。轉換 AVIF 時執行 `magick -quality 80 -define "heic:speed=2"`。因為輸出寫到目前目錄，必須在 `previews/` 內執行。它會為每個檔案印出 `Warning: No writable tags set`，原因是 PNG 沒有 Stable Diffusion 資料，可以忽略。
- 規劃時以修正手勢前的五張預覽圖副本試轉：五張都成功，尺寸維持 1120×1336，合計從 1,452,444 位元組降為 158,552 位元組，耗時 18 秒。依此推估 57 張約 1.6 MB、約 3 分鐘；實際數字以實作時為準。
- jsDelivr 從 GitHub 儲存庫提供 `.avif` 時回應 `content-type: image/avif`，規劃時以另一個公開儲存庫的檔案確認過。

## Goals / Non-Goals

**Goals:**

- 52 份姿勢都能以 ID 執行 `validate`、`preview`、`render`，並可在 `extends` 中引用。
- 保留五份手工姿勢「不超出預設限制」的測試保證。
- 儲存庫只提交 AVIF 預覽圖（57 張），不再提交任何 `previews/*.png`。

**Non-Goals:**

- 不修改 `src/`、`scripts/`、`package.json` 的相依套件與指令、CLI、預設角度限制、JSON Schema 或 `openspec/specs/`。`npm run gallery`、`preview` 與 `render` 照舊輸出 PNG，不加入自動轉換。
- 不把轉換工具加入專案或 CI，不使用 Git LFS，不改寫 Git 歷史（五張舊 PNG 留在歷史中）。
- 不轉換 `examples/`，它維持 PNG。
- 不截斷角度，不調整個別姿勢的相機，不新增子資料夾或分類欄位。
- 不提交原始 `.vroidpose`。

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

匯入後只修改每份檔案的 `description` 欄位（用 `src/pose.ts` 的 `documentJson` 重新寫檔或直接編輯該行，其他欄位與順序不變），格式為 `VRoid 姿勢集 <原檔名>：<一句描述>。`，例如 `VRoid 姿勢集 075_Suwari02：側坐，雙腿併攏斜向右側，雙手輕放。`。描述依原檔名的日文羅馬拼音與 D4 產生的 PNG 預覽圖撰寫，實作者必須逐一開啟 `previews/<id>.png` 看過再寫，不可只依名稱推測；遵守專案的臺灣正體中文用語。描述不影響渲染，所以預覽圖在描述之前產生即可，不必重繪。名稱對照：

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

### D4：產生 PNG 預覽圖並忽略 PNG

在匯入之後、撰寫描述之前，依序執行：

1. 在 `.gitignore` 末尾加一行 `previews/*.png`。這個樣式含 `/`，只比對根目錄的 `previews/`，不影響 `examples/` 與 `out/`。`.gitignore` 不影響已追蹤的五張 PNG，它們在 D8 才移出索引。
2. `mkdir -p out && set -o pipefail && env -u ANIME_POSE_MODEL npm run gallery | tee out/vroid-gallery.log`，保留每份姿勢的 `clipped`、`missing`、`warnings` 供 D7 使用。它會寫出全部 57 張 PNG，52 張 `vroid-` 新圖已被忽略。
3. `git restore previews/standing-neutral.png previews/seated.png previews/look-back.png previews/wave-casual.png previews/hands-on-hips.png`，丟棄五份手工姿勢的重繪結果。這五份姿勢沒有改動，D8 以 `fix-mannequin-thumb-and-hand-presets` 審查過並提交的 PNG 為來源轉換，避免把未審查的重繪結果帶進提交。

完成後 `git status --short previews/` 沒有輸出。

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

`readSource` 與 `locatePose` 已由該檔匯入。後兩行（Schema 比對與 `$schema` 檢查）保持不變。測試不讀取預覽圖，也不檢查圖片格式或數量。

- 第一個斷言排序後列出五份手工姿勢，刪除或改名手工姿勢仍會失敗；`vroid-` 姿勢的數量不固定，使用者在 `review.md` 標記刪除部分姿勢後也不必改測試。
- 理由：總數斷言會隨匯入資料變動，不屬於行為；匯入姿勢的價值在於不依賴其他檔案，所以檢查的是獨立性。手工姿勢仍維持零警告。
- 不採用的替代方案：截斷角度後收錄以通過原測試（偏移過大，見 Context）。使用者已決定 52 份全部收錄，因此也不採用只收錄 4 份零警告姿勢的做法。

### D6：文件

- `docs/pose/library.md`：
  - 第一段改為「專案內建五份手工姿勢，以及從 VRoid 姿勢集轉換的 52 份姿勢」，其餘說明不變。
  - 現有表格保留並加上小標題「## 手工姿勢」，五個圖片網址的副檔名從 `.png` 改為 `.avif`，其他內容不變。
  - 新增「## VRoid 姿勢集」一節：先用一段文字說明來源（作者 initialK、BOOTH 連結）、ID 以 `vroid-` 開頭、多數姿勢在預設限制下會出現角度警告但保留原值、權重低於 1 或比讚的那隻手寫的是明確指骨（以 `extends` 繼承時只改 `handPreset` 不會改變手指，須覆寫指骨），並連到 [匯入 VRoid Studio 姿勢](import.md)。
  - 再放一張與現有表格同欄位的表格，每列為四視圖（`https://cdn.jsdelivr.net/gh/jim60105/anime-pose-reference@master/previews/<id>.avif ':size=200'`）、ID（連到 `https://github.com/jim60105/anime-pose-reference/blob/master/poses/<id>.json`）與 D3 的描述（去掉「VRoid 姿勢集 <原檔名>：」前綴）。列的順序依 ID 排序。
  - 整頁不再出現 `.png`。
- `docs/license.md`：在「模型授權」之後新增「## 姿勢資料授權」，說明 `poses/vroid-*.json` 轉換自 initialK 的 VRoid Pose Collection（附 BOOTH 連結），並以臺灣正體中文摘要 Context 中的使用條件。
- `docs/development.md`：
  - 「建置與測試」一節中，在「未指定自訂模型時，`npm run gallery` 會重建[姿勢庫](pose/library.md)的預覽圖。」之後加入：「圖庫輸出的 PNG 由 Git 忽略，儲存庫只提交 AVIF。執行圖庫前先以 `rm -f previews/*.png` 清除舊的 PNG，以免已刪除或改名的姿勢留下舊圖。重建後，在 `previews/` 目錄內以 [format-converter.sh](https://github.com/jim60105/sd-image-format-converter) 轉換受影響姿勢的圖片，例如 `format-converter.sh 'wave-casual.png' .avif`。以 `extends` 繼承所改姿勢的其他姿勢也算受影響；人偶、光源或渲染程式改變時，以 `'*.png'` 轉換全部圖片。這支工具需要 ImageMagick 與 ExifTool 12.81 以上版本，它會覆寫同名的 AVIF，並對每個檔案印出可以忽略的 `Warning: No writable tags set`。刪除內建姿勢時，一併刪除 `previews/` 下同名的 PNG 與 AVIF。」
  - 「文件網站」一節最後一段的「重建圖片並推送後」改為「重建圖片（預覽圖須轉成 AVIF）並推送後」，其餘不變。
- `AGENTS.md`：把「逐一檢查 `previews/` 下五張四視圖的構圖與關節方向。」改為「逐一檢查 `previews/` 下受影響姿勢（含以 `extends` 繼承它的姿勢）的 PNG 四視圖構圖與關節方向。PNG 由 Git 忽略，依[開發與規格](docs/development.md)把受影響姿勢轉成 AVIF 後只提交這些 AVIF。」該行前半句不變。
- 追蹤的檔案中不寫入任何使用者家目錄路徑，工具只以名稱與公開儲存庫網址指稱。

### D7：人工審查文件

實作者建立 `openspec/changes/import-vroid-pose-collection/review.md`：一張 52 列的表格，欄位為 ID、`import` 回報的警告數、`out/vroid-gallery.log` 中該姿勢的 `clipped`、AVIF 預覽圖路徑（`previews/<id>.avif`）、描述、使用者結論（保留／刪除）。表格前列出檢查項目：身體朝向是否為正面、左右是否對調、手勢是否大致符合名稱、構圖是否裁掉手腳、描述是否符合圖片、AVIF 壓縮後手指與關節線條是否仍清楚（可與本機被忽略的同名 PNG 比對）。另列一行，請使用者確認五張手工姿勢的 AVIF 與原 PNG 相比沒有明顯失真。被忽略的 PNG 不會隨合併進入使用者的工作目錄，因此文件中寫明取得比對用 PNG 的方式：五張手工姿勢的原圖以 `mkdir -p out/png && git show dc256bf:previews/<id>.png > out/png/<id>.png` 取出，52 張 `vroid-` 圖以 `env -u ANIME_POSE_MODEL npm run gallery` 重新產生。這份文件不屬於自動測試，由使用者填寫。

### D8：轉換 AVIF 並移除已提交的 PNG

在 D3 的描述寫完之後執行：

```sh
(cd previews && format-converter.sh '*.png' .avif)
git rm --cached -q previews/standing-neutral.png previews/seated.png previews/look-back.png previews/wave-casual.png previews/hands-on-hips.png
git add previews/*.avif
```

- 子殼層讓工具在 `previews/` 內執行，輸出寫在 `previews/`；`previews/` 沒有子目錄，遞迴搜尋只會找到這 57 張 PNG。
- 工具不以結束碼回報個別檔案失敗，因此以 tasks.md 列出的數量與尺寸檢查判斷結果。
- `git rm --cached` 只把五張 PNG 移出索引，本機檔案保留，並因 D4 的 `.gitignore` 而被忽略；本機的 57 張 PNG 可供實作者比對畫質。`git add previews/*.avif` 把 57 張 AVIF 加入索引，避免只提交 PNG 的刪除而讓文件網址失效。
- 先寫描述再轉換，是因為描述依 PNG 撰寫，而轉換只需在提交前完成；若描述過程中重跑了 `npm run gallery`，須再執行一次 D4 第 3 步再轉換。
- 替代方案：五張手工姿勢維持 PNG，只有 52 張新圖用 AVIF。不採用，使用者決定五張也轉換，讓 `previews/` 只有一種格式，文件網址也一致。

## Risks / Trade-offs

- [之後的貢獻者執行 `npm run gallery` 後忘記轉換，提交的 AVIF 與姿勢不一致] → `docs/development.md` 與 `AGENTS.md` 都寫明轉換步驟；`.gitignore` 讓 PNG 不會被誤提交。這是使用者接受的手動流程，不加入自動檢查。
- [本機殘留已刪除或改名姿勢的 PNG（包括別人在其他複本刪除的姿勢），日後以 `'*.png'` 轉換時又產生該姿勢的 AVIF] → `docs/development.md` 要求執行圖庫前先清除 `previews/*.png`，刪除姿勢時一併刪除同名的 PNG 與 AVIF；Workflow follow-up 也照此處理 `review.md` 標記刪除的姿勢。
- [只改 `standing-neutral` 時只轉換它一張，繼承它的四份手工姿勢留下舊 AVIF] → `docs/development.md` 與 `AGENTS.md` 寫明繼承的姿勢也算受影響。
- [AVIF 以品質 80 有損壓縮，細線或手指可能失真] → 列入 D7 的審查項目，使用者可比對本機 PNG；四視圖只供文件網站顯示，出圖流程仍使用 CLI 輸出的 PNG。
- [不支援 AVIF 的舊瀏覽器無法在文件網站顯示預覽圖] → 目前主要瀏覽器都支援 AVIF；預覽圖只用於文件網站，不影響 CLI 與 skill 的使用。
- [`npx skills add` 會複製儲存庫] → 安裝內容中的預覽圖從約 15 MB 的 PNG 降為約 1.6 MB 的 AVIF；五張舊 PNG 仍在 Git 歷史中，本變更不改寫歷史。
- [48 份姿勢在 `validate` 時出現警告，可能讓人以為內建姿勢有錯] → `docs/pose/library.md` 說明原因；手工姿勢仍零警告。
- [`standing-neutral` 的全身相機可能裁到坐姿或大動作] → 列入 D7 的審查項目；使用者標記刪除或日後另開變更調整相機。
- [`/tmp/pose` 在實作前被清除] → 匯入任務無法進行，實作者停止並請使用者重新提供姿勢集。
- [實作者的環境沒有 `format-converter.sh`、ImageMagick 或 ExifTool] → 轉換任務無法進行，實作者停止並請使用者提供工具，不改用其他轉換方式。
