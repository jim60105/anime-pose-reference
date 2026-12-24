## Context

`src/browser.ts` 的 `window.renderPose` 使用已套用焦距與局部 Z 軸滾轉的透視相機。`src/projection.ts` 的 `project` 同時繪製 OpenPose 及展平座標。`src/cli.ts` 對 images 一律補 .png。

## Goals / Non-Goals

讓 AI 依彩圖與可編輯的骨架圖層在 VRM 截圖上分層描圖。只處理本次正式渲染，不另載偵測器、不做圖像生成，也不改姿勢契約、四視圖或圖庫。

## Decisions

只在 Commander 的 render 分支註冊布林 `--svg-reference`，以 `src/backend.ts` 的 `Job.svgReference?: boolean` 傳給頁面。沿用 worker 的 JSON 通道。`Output` 增加 `svgs?: Partial<Record<'skeleton',string>>`，以不含副檔名的固定鍵傳 UTF-8 原文，CLI 只將已知鍵寫成 .svg；合成圖沿用 images 的 `skeleton-overlay` 鍵。files 依本次實際寫檔建立；重跑覆寫同名檔，不清除未選檔。缺少要求的結果或序列化失敗須報錯並非零退出，不承諾多檔原子性。

在 `project` 將展平前的 BODY_18 與雙手陣列、現有 edges 和指鏈索引供新 `src/reference.ts` 的 `buildGeometry` 使用。保留原本繪圖順序及數值計算，僅選用時建立具名幾何，不把內部資料展入 metadata。記錄每點投影前的相機距離 `-view.z`（公尺）。沿用 `Vector3.project(cam)`，不重建相機。第三值 1 才納入，含恰在右邊或下邊的點，筆畫由畫布裁切。第三值 0 不連線也不跨點補線。

名稱依 `project` 的骨名（含 nose、neck、leftIndexTip 等），左右依角色；腕部只建一次並由兩套拓撲引用。沿用 estimated 清單，另在內部標示雙肩中點替代的 neck。`serializeReference` 輸出透明 SVG，width、height 為全圖像素，viewBox 從 0 0 起。`edges` 群組中每個 `edge-起點-終點` 群組容納線段，`joints` 群組的 `joint-名稱` 圓點在上。估算點加 data-estimated。以固定名稱和有限數字輸出，無腳本、外部資源或內嵌彩圖。

僅在要求參考圖時，於 color pass 完成後立即用 Canvas 2D 保存同尺寸彩圖，避免下一個 pass 覆蓋。以 Blob URL 解碼同一 SVG，按原尺寸畫到彩圖副本後呼叫 `png`，最後撤銷 URL。沿用半徑公式，採不透明對比色，避免另寫一套光柵幾何。

## Risks / Trade-offs

點在畫面內不代表可見。骨架描述關節中心，衣物外形可能偏離。原圖與 SVG 解碼會增加記憶體用量。

### 彩圖與可編輯的骨架圖層審查表

將 SVG 疊在彩圖上，切換關節圖層，檢視左右腕與背景的對比。 由人工記錄觀察結果，不以文字或整張截圖快照作為測試。
