# Design

## Context

`src/materials.ts` 目前以 `vec3(1.0,uY,1.0)` 調整視角法線，再映射至 RGB。`src/browser.ts` 在法線繪製前清成黑色。`scripts/compare-normal.mjs` 依剪影選取前景，排除參考圖全透明像素及各軸接近中間值的樣本。

使用 `controlnet-aux 0.0.10` 的 `NormalBaeDetector`，以各姿勢同一張 768 × 1024 像素 RGB 彩圖校準。以 8 位元通道值為單位，`wave-casual` 的 X 軸平均絕對誤差從 95.530 降至反轉後的 44.635，`seated` 從 96.470 降至 47.723。兩者的 Y、Z 軸均以原方向誤差較低。這些數值只說明該次比較，不作驗收門檻。

## Goals / Non-Goals

**Goals:** 讓同一常駐行程按每次請求選擇法線方向，保留目前的視角座標與影像位置。

**Non-Goals:** 不新增 Z 軸選項、自動推測、姿勢欄位或偵測器相依套件。不改比較器、既有範例與預覽資產，不執行交接文件第 4 節的下游生成。

## Decisions

1. 在 `src/cli.ts` 的 `preview`／`render` 共用選項鏈沿用 Commander 的 `--normal-y <direction>` 寫法。新增 `--normal-x <direction>`，選項為 `right`、`left`，預設 `right`。方向名稱指出畫面正向，比 `flip` 更容易判讀。`preview` 接受選項但不產生法線圖，輸出不變。
2. `src/backend.ts` 的 `Job` 增加必填 `normalX: 'right' | 'left'`。CLI 傳入 `opt.normalX`，`scripts/gallery.mjs` 的預覽工作明定 `right`。`src/browser.ts` 的 `window.renderPose` 解構後由 `setPass` 傳給 `material`。保留 `keypoints.json` 現有 `normalY`，不新增 `normalX`，以免改動其他輸出。重現時另記 CLI 參數。
3. `src/materials.ts` 的 `material` 在 `onBeforeCompile` 比照 `uY` 宣告並設定 `uniform float uX`。`right` 對應 +1，`left` 對應 −1。僅將 `normal` 表達式改為 `0.5+0.5*normalize(normal)*vec3(uX,uY,1.0)`。整張 PNG 取補數會把黑色背景染紅，還得額外讀寫影像。

## Risks / Trade-offs

- 兩種方向若對調，互補測試仍會通過。利用同一視角的 `depth.png`（近亮遠暗）檢查預設方向。取水平相鄰三點皆屬前景、深度值嚴格遞減且兩端相差 2 至 10 階的樣本，另取對稱的遞增樣本，排除平面與明顯遮擋邊界。兩組都須有樣本，遞減組中心像素的平均紅色值應高於遞增組。只對反轉通道允許 1 階量化誤差。
- 既有 `again` 測試也改變材質樣式。另以相同 `vrm` 樣式逐組比較，避免把材質差異歸因於法線設定。建置後用新的 `TMPDIR` 啟動常駐行程，避免沿用舊版瀏覽器程式。

## 人工審閱清單（README.md、HANDOFF.md 第 3 節）

核對 `README.md` 的 `normal.png` 表格列與第 3 節指令。第 2 節末尾若仍指向舊範例目錄，一併改為下列操作方式。說明方向相對於畫面，`left` 不會左右翻轉影像。檢查文件是否說明本機結果的限制，避免把一次方向診斷當成所有 NormalBae 工作流程的預設值或生成品質證據。

### 選用的本機比對

沿用第 2 節的模型授權、忽略規則與權限檢查。設定 `MODEL` 後，在子 Shell 依序執行 `set -eu`、`umask 077`、`mkdir -p out`、`run=$(mktemp -d out/normal.XXXXXXXX)`、`TMPDIR=$(mktemp -d /tmp/normal.XXXXXXXX)`、`export TMPDIR`。暫存目錄採用短路徑，以免常駐行程的通訊端路徑過長。分別設定 `p=wave-casual` 和 `p=seated`，各執行一次下列流程：

1. 執行 `node dist/cli.js render "$p" --model "$MODEL" --out "$run/$p-base"`。本機使用已備妥的 NormalBaeDetector 處理該目錄的 `color.png`，保留原解析度與構圖，以 RGB PNG 存為 `"$run/$p-bae.png"`。
2. 執行 `node scripts/compare-normal.mjs "$run/$p-base" "$run/$p-bae.png"`。若只有 X 建議 `flip`，執行 `node dist/cli.js render "$p" --model "$MODEL" --normal-x left --out "$run/$p-left"`，再執行 `node scripts/compare-normal.mjs "$run/$p-left" "$run/$p-bae.png"`。
3. 對照同一張參考圖，預期 X 的 `meanError` 降低，建議轉為 `keep`，Y、Z 誤差不變。若 Y 也建議反轉，可另加 `--normal-y down` 重算至新目錄。若為 `uncertain`，換姿勢複核；若 Z 反向或結果矛盾，先核對 RGB 色序、構圖與座標系。

模型及權重留在本機原處，影像與報告留在忽略目錄。不得提交私人路徑、識別資訊或產物，CI 不執行此流程。
