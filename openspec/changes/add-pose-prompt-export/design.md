# Design

## Context

`src/cli.ts` 已依序執行 `loadPose`、`check`、`expand`。`src/browser.ts` 的 `window.renderPose` 取得貼地後的 `joints`（公尺）與含滾轉角的 `cam`。只讀姿勢名稱或局部角度會漏掉祖先骨旋轉與相機方向。

## Goals / Non-Goals

一天內提供可重現的英文短句。沿用正式渲染成本，免另建骨架。排除離線翻譯器、姿勢格式變更、動作辨識、DWPose 與服務串接。

## Decisions

1. `node dist/cli.js render wave-casual --prompt -o out/wave`。僅在 `mode === 'render'` 註冊布林旗標，透過 `src/backend.ts` 的 `Job.prompt?: boolean` 傳入。瀏覽器在正式輸出分支呼叫新增的 `src/prompt.ts`，以 `Output.prompt?: string` 回傳，沿用 worker 的 JSON 傳輸。CLI 要求提示詞時先確認有結果，再於 `files` 末端加入 `prompt.txt`，寫入單行文字與一個 LF。未啟用不計算、不刪舊檔，不動 `keypoints.json`。
2. 純函式 `describePose(joints, cam, headForward)` 先產生語意欄位，再按角色右、左、頭、腿的順序組句。角色側別取骨名。手腕經 `Vector3.project(cam)` 投影，三軸皆在正規化裝置座標範圍內且 x 小於 −0.1 或大於 0.1 才附觀者左或右側。這只表示位置，不宣稱可見。
3. 以同側 `UpperArm` 為肩、`LowerArm` 為肘、`Hand` 為腕。腕高於或低於肩超過 0.05 公尺時描述相對高度，其餘描述約與肩同高。肘與膝使用相鄰兩段近端往遠端向量的夾角，至少 30 度才描述彎曲。膝使用 `UpperLeg`、`LowerLeg`、`Foot`。兩腳在 XZ 平面距離大於兩肩三維距離的 1.2 倍才描述雙腳分開。缺點位、向量退化時省略相關片語。
4. `src/browser.ts` 在 `vrm.update(0)` 後讀取正規化 `head` 節點實際套用的局部四元數。將其作用於版本對應的前向量（VRM 1 用 +Z，0 用 −Z），把結果向量傳入 `describePose`。依 Y 的反正弦判定相對父骨仰俯，絕對值至少 15 度才輸出，明寫相對頸部的動作，缺頸骨時省略，不描述世界朝向。
5. 只描述可量測的手指彎曲。要求同側完整指骨，從食指至小指各取近、中、遠三個關節，以兩段向量夾角判斷。四指均至少 45 度才描述四指彎曲，均不超過 10 度才描述四指中間關節伸直。其餘或退化時省略。不推斷握拳或整手張開。沿用既有 `expand`，不得將姿勢名稱、模型資訊、說明或警告插入文字。

## Risks / Trade-offs

門檻附近會改變措辭。測試採用合成關節檢查邊界，避免以內建姿勢固定句子。靜態姿勢無從證實正在揮動，使用者可自行補上意圖。

### 提示詞審查表

人工對照彩圖與鏡像。例如「The subject raises their right hand above the shoulder on the viewer’s left, with the elbow bent.」檢查讀者能否辨別哪隻手、畫面位置及肘部動作。另查是否誤寫視線、情緒、接觸或人物特徵。僅在本機記錄判讀，不提交私人素材。
