# Design

## Context

動機見 `proposal.md`。視窗至少 800×560 時，`body` 以 `grid-template-rows: auto auto minmax(0, 1fr)` 排列 `.bar`、`.notices`、`.layout`，高度固定為 `100dvh`。較小的視窗則整頁捲動。`index.html` 是靜態檔，畫面狀態由 `page.ts` 更新。

## Goals / Non-Goals

**Goals:** 頁尾為純靜態內容，不佔用太多 3D 畫面的高度。

**Non-Goals:** 不新增伺服器路由，不在 CLI 輸出授權資訊，不讓連結網址可設定。

## Decisions

### 靜態 HTML

在 `.layout` 與 `<dialog>` 之間加入以下內容，不修改 `page.ts`。這樣即使連線中斷或指令碼載入失敗，授權資訊仍會顯示。

```html
<footer class="legal" data-testid="footer">
  <a
    href="https://github.com/jim60105/anime-pose-reference/blob/master/LICENSE"
    target="_blank"
    rel="noopener noreferrer"
    >AGPL-3.0 Licensed</a
  >
  / Copyright © 2026 Jim Chen <a href="mailto:Jim@ChenJ.im">Jim@ChenJ.im</a>
</footer>
```

授權連結使用 `target="_blank"`，避免離開網頁而遺失未儲存的調整。`rel` 避免新分頁取得原網頁的參照。現有的內容安全政策不限制使用者點選連結前往其他網站，因此不需修改。

### 版面

大視窗的列定義改為 `auto auto minmax(0, 1fr) auto`，由 3D 畫面讓出頁尾的高度。頁尾用 `--panel` 底色、`--hairline` 上框線、0.75rem 字級，左右內距與 `.bar` 相同。連結沿用次要文字色並保留底線，不使用代表角色左右的青色與橘色。

另一個做法是放進右側面板底部，但該面板獨立捲動，要捲過歷次紀錄才看得到，所以不採用。

### GitHub 角標

採用 [GitHub Corners](https://github.com/tholman/github-corners) 的右上角 SVG，直接寫在 `.bar` 內，不從外部載入，因此離線可用，也符合內容安全政策。圖樣採 MIT 授權，與 AGPLv3 相容，授權全文以 HTML 註解保留在 `index.html`，並隨網頁一起散布。

連結以絕對定位放在 `.bar` 右上角，邊長 56px，與 `.bar` 的最小高度相同。`.bar` 的右內距加大到 72px，連線狀態換行時也不會進入角標範圍。底色用 `--ink`，圖案用 `--panel`。角標沿用 `target="_blank"` 與 `rel="noopener noreferrer"`，以 `aria-label` 提供名稱，SVG 設為 `aria-hidden`。焦點框向內縮，以免被視窗邊緣裁切。省略原圖樣的揮手動畫，避免在工作介面中分散注意力。

## Risks / Trade-offs

- [3D 畫面高度減少約 30 像素] → 頁尾維持單行與小字級。
- [修改後散布的版本仍連到本專案] → README 提醒修改者將頁尾與角標的連結改為自己的原始碼位置。
