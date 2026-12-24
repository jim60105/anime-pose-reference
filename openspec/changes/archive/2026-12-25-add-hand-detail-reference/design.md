## Context

沿用 add-svg-pose-reference 的 `buildGeometry`、`serializeReference` 與 color pass 副本。`project` 每指有三個實際骨位及一個可能估算的末端。

## Goals / Non-Goals

讓 AI 依手部放大圖與可逆座標在 VRM 截圖上分層描圖。只處理本次正式渲染，不另載偵測器、不做圖像生成，也不改姿勢契約、四視圖或圖庫。

## Decisions

`src/cli.ts` 只為 render 增加布林 `--hand-detail`。`src/backend.ts` 增加 `Job.handDetail?: boolean`；Output.svgs 鍵擴充為 hand-left、hand-right，images 同名。新增 `Output.skippedHands?: Partial<Record<'left'|'right','missing-wrist'|'insufficient-fingers'|'too-large'>>`，選用時連同空物件也在成功 JSON 頂層輸出。任一參考旗標啟動共享投影和彩圖保存，僅依各自旗標發布。不要把手部資訊寫入 keypoints.json。

在 `src/reference.ts` 的 `handRect` 逐側先檢查有效腕，再檢查至少一個有效且和腕座標不同的指鏈首點（拇指 Metacarpal，其餘 Proximal）。依序不符即回報 missing-wrist 或 insufficient-fingers。對腕及本側全部有效指點（含估算點）逐軸計算 `[max(0,floor(min)-8), min(size,floor(max)+9))`。若裁後任一邊超過 1024 像素，略過該側並回報 too-large，限制單張放大圖在原解析度上限 4096 以內。略過時不寫也不列該對檔案，舊檔不清除。其他編碼錯誤使指令失敗。

`src/browser.ts` 逐側重用暫存畫布，從未疊圖的彩圖以最近鄰放大四倍，禁止平滑。SVG 僅篩選該側手部拓撲，排除前臂。沿用全圖 ID 與繪製順序，將點及線端換算為 `(u,v)=4*(x-x0,y-y0)`，筆畫寬度與半徑同倍率，viewBox 為 `0 0 4w 4h`（填實際數值）。根節點 data-x、data-y、data-width、data-height 存整數來源像素，data-scale 存 4。逆映射為 `(x0+u/4,y0+v/4)`。

## Risks / Trade-offs

放大不增加原始細節。避免重新構圖造成透視改變，手掌裁切可能含其他肢體。

### 手部放大圖與可逆座標審查表

以手部 PNG 為底疊上同側 SVG，再把指尖描線縮回原圖，檢視邊界與側別。 由人工記錄觀察結果，不以文字或整張截圖快照作為測試。
