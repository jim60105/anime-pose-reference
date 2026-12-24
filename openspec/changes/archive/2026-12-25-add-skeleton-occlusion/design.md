## Context

`src/materials.ts` 以最大蒙皮權重決定部位，指骨共用同側 Hand。線性深度與 `part_id` 由同一相機輸出。兩種參考輸出已共用具名骨段。

## Goals / Non-Goals

讓 AI 依骨段遮擋判讀在 VRM 截圖上分層描圖。只處理本次正式渲染，不另載偵測器、不做圖像生成，也不改姿勢契約、四視圖或圖庫。

## Decisions

只在 render 註冊 `--skeleton-occlusion`，`src/cli.ts` 在 run 前要求至少一種參考輸出。`Job.skeletonOcclusion?: boolean` 透過 `src/backend.ts` 傳入。`src/browser.ts` 僅啟用時在 depth 和 part_id 各 pass 後立即複製到 2D 畫布並讀取左上起 RGBA，使用當次 min、max 和 palette。證據缺失可降為未知；WebGL context lost 等原渲染錯誤照常失敗。

新增 `src/occlusion.ts` 的 `classifyEdge`。全圖長 L 像素分成 `max(1,ceil(L))` 個等長區間，在中點比例 t 取樣。透視距離為 `1/((1-t)/d0+t/d1)` 公尺，不能線性混合距離。取 floor 像素及上下左右鄰點；越界、非同一已知部位、背景、缺資料、退化深度範圍或零長段皆 unknown。灰階 g 在 38 至 255，表面距離 `min+clamp((1-g/255)/0.85,0,1)*(max-min)`，容差 `e=max(0.02,2*(max-min)/(255*0.85))` 公尺。

自身部位依骨段起點判定：上臂、前臂、大腿、小腿各用對應 palette 鍵；指鏈用同側 Hand；頸到肩及髖用 torso；臉與頸到鼻用 head。估算端點相連段一律 unknown。五點均屬自身且表面不比骨段遠超過 e，判 visible，即使皮膚較近也不畫虛線。若屬其他部位，距任一端不足 3 像素時判 unknown，避免關節接縫；其餘須五點皆比骨段近超過 e 才判 occluded，否則 unknown。連續不足三格的遮擋改為 unknown，再合併相鄰同狀態區間，按原比例輸出共用端點。

以下兩項排除條件優先於上述判讀。先比較不共端點且自身部位相同的骨段。取樣中心距另一段不超過兩段半線寬之和加 1 像素時，若證據為該共用部位，雙方重疊區均為 unknown，包含同手指骨交叉及平行重合。不同部位仍依深度判讀。

`src/materials.ts` 的 vrm 彩圖沿用來源材質，資料通道卻排除外框並重設透明門檻。於 `src/browser.ts` 既有變形頂點迴圈，僅在 vrm 樣式且啟用判讀時，對含可見透明、opacity 小於 1、alphaTest、alphaMap、外框或自訂未知著色器的網格累積投影包圍矩形。取樣鄰域碰到矩形即 unknown，跨近裁面或無法界定外框擴張時整幅降級。內建標準不透明材質與使用相同遮罩規則的 mannequin 可正常判讀。這種保守作法可能讓混用材質的大網格整片失去判讀。

`src/reference.ts` 在裁切前只判讀一次。以 defs 內的 `edge-起點-終點` 群組保存原始分段，分段 ID 附加序號，以本檔 use 依 occluded、unknown、visible 順序繪製，最後畫原關節。每個可見實例帶 `data-edge`（完整骨段 ID）及 data-visibility，支援以 `[data-edge="edge-leftLowerArm-leftHand"]` 同時隱藏或編輯所有實例，不依賴 defs 父層樣式。分段定義只存幾何，筆畫設在實例上。遮擋採 4 2 虛線，未知採 0.5 不透明度實線。手圖沿用分段、縮放虛線長度；合成圖仍解碼全圖 SVG。關閉時維持原輸出。

## Risks / Trade-offs

同部位自遮擋與手指互擋無法由粗分區分辨，visible 僅代表證據支持。薄遮擋、衣物分區誤差與深度量化會造成漏判或誤判。

### 骨段遮擋判讀審查表

對照交叉肢體與手部放大圖，檢視虛線是否干擾描線。 由人工記錄觀察結果，不以文字或整張截圖快照作為測試。
