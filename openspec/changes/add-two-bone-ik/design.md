# Design

## Context

`src/cli.ts` 先呼叫 `check`，再用 `expand` 展開手勢。`src/browser.ts` 的 `window.renderPose` 設定正規化骨骼，更新蒙皮、貼地，再從原始骨骼取出 `joints`。求解插在設定骨骼與更新蒙皮之間，讓所有通道沿用相同姿勢。

## Goals / Non-Goals

**Goals:** 一個工程日內完成四條獨立肢鏈、診斷及同模型重播。以手腕、腳踝的關節中心為目標。

**Non-Goals:** 不解全身、肩帶、手掌朝向或足底鎖定，不加入碰撞、物理、表面接觸保證、動畫、互動控制器或新執行環境。不修改姿勢庫與圖庫。

## Decisions

### 參考設計

[drum-vrm 的手部求解器](https://github.com/postmelee/drum-vrm/blob/HEAD/crates/drum-engine/src/hand_solver.rs) 分開表示中間關節、末端、工具尖端與可達性；此處只取關節中心，不推算握把。[骨架契約](https://github.com/postmelee/drum-vrm/blob/HEAD/specs/architecture/rig-contract.md) 在正規化骨骼求解且不拉長骨段，原始骨骼交由既有 three-vrm 更新。[vrm-studio](https://github.com/ZaberKo/vrm-studio/blob/HEAD/src/js/vrm_control.js) 用正規化骨骼與 CCDIKSolver 逐次更新。靜態兩節鏈可直接用餘弦定理，避免迭代次數影響結果。只參考做法，不引入外部程式或資產。

### 輸入與座標

`src/pose.ts` 的 `documentSchema` 加選填嚴格物件，各鍵選填、值為嚴格物件；沿用 `vec`，方向另檢查至少一軸非零，`schema()` 為方向補 `not: {const: [0,0,0]}`。沿用 `readPose` 頂層覆蓋，子文件整組取代以便用 `{}` 清空。`mirror` 同時交換左右鍵與反射兩個向量。`validate` 只做結構與原 FK 角度檢查。

`hips` 或 `chest` 都不受四條鏈改動。套用 FK 與 `hipsOffset` 後更新世界矩陣。取參照骨世界位置 P 和正規化世界旋轉 Q；VRM 0.x 的 Q 右乘繞 Y 半圈以消除 `rotateVRM0` 的靜止軸差。目標為 P + Q·offset，彎曲方向為 Q·normalize(poleDirection)，不乘縮放。靜止時 +X 朝角色左方、+Y 向上、+Z 向前。腕鏈依序取同側 UpperArm、LowerArm、Hand；踝鏈取 UpperLeg、LowerLeg、Foot。先凍結全部目標，依左腕、右腕、左踝、右踝順序求解。

### 解析解與回寫

新增 `src/ik.ts`，只依賴 Three.js 與型別匯入。`solveTwoBone` 接收三個世界點 A、B、C、目標 T 和彎曲方向。令 a、b 為 AB、BC 長度，ε 為 1e-8。缺骨或長度 ≤ ε 時在渲染前報錯。令 d 為 AT 長度，r 為 d 限於 [|a−b|, a+b] 的結果，`reachable` 只判斷 d 是否落在閉區間。u 取 AT 單位向量；長度 ≤ ε 時依序改取 AC、AB。v 取彎曲方向在 u 垂面上的單位投影。投影長度 ≤ ε 時改投影 AB，再選與 u 內積絕對值最小的世界軸，平手依 X、Y、Z。末端為 A+r·u；中間點為 A+x·u+sqrt(max(0,a²−x²))·v，其中 x=(a²−b²+r²)/(2r)。r ≤ ε 時直接取 A+a·v，避免等長折返除零。

`applyIK` 先將 AB 轉到新上段方向，更新子樹後再將 BC 轉到新下段方向。每步用 `Quaternion.setFromUnitVectors` 求最短世界旋轉，反向時採同一最小內積軸與原方向叉積作半圈軸。新局部旋轉為父世界旋轉的反旋轉乘世界增量再乘原世界旋轉。保留末端局部 FK。轉回文件時先反做 0.x 的 x、z 四元數分量變號，再轉 XYZ 度數，不四捨五入。以輸出角度重新套用兩節，避免儲存與渲染分歧。

方向先逐分量除以最大絕對分量，再正規化，避免平方溢位或下溢。XYZ 回寫從局部旋轉矩陣 M 取 c = hypot(M11,M12)，Y = atan2(M13,c)。c > 1e-12 時取 X = atan2(−M23,M33)、Z = atan2(−M12,M11)，否則取 X = atan2(M32,M22)、Z = 0。避免 Three.js 預設分支在接近直角時提前捨棄 Z。

### 限制與輸出

將 `check` 逐軸檢查抽到瀏覽器可用的 `src/limits.ts`，保留 `src/pose.ts` 讀檔與逐骨取代預設值。CLI 將同一份解析後限制與 `clamp` 傳入 `src/backend.ts` 的 `Job`。原 FK 檢查照舊；求解後只檢查新角度，警告依序附加至原陣列，CLI 成功回應取最終 `metadata.warnings`。截斷後不再迭代。`src/browser.ts` 共用原 FK 設定函式，完成後才呼叫 `vrm.update(0)`、更新蒙皮與邊界。`auto` 將目標同步加上場景 Y 修正量，`none` 加零。從最終原始 `joints` 取 `actualM`，與未縮短的 `targetM` 算歐氏距離。`info.ik` 為目標鍵對應 `{lengthsM:[a,b],reachable,targetM,actualM,errorM}`。

僅正式渲染且目標非空時，`Output.resolved` 傳回已展開的完整 `Pose`，以限制處理後角度覆蓋鏈節，移除 `$schema`、`extends`、`ikTargets`、`handPreset`，保留相機、原始位移與貼地模式。CLI 透過 `save` 寫入 `resolved.json`。不在 `preview` 新增檔案，不更動 `projection.ts`、`reference.ts`、`occlusion.ts` 或工作行程協定以外的生命週期。

## Risks / Trade-offs

模型約束可能在 `vrm.update(0)` 改寫原始骨骼。保留更新結果，幾何可達性不代表畫面中的關節必然命中。命中容差適用於原始鏈和正規化鏈位置一致、未受約束改寫的模型。

最短旋轉保留 FK 對扭轉的影響，XYZ 等價角可能觸發不同軸限制。預設只警告，截斷後以實際誤差判斷。純 FK 只保證同模型、不另加截斷時重播；換模型應沿用目標重新求解。

### 人工檢視紀錄

在本機 `out/ik-review.md` 記錄模型、四視圖中肘膝方向、手掌與腰側間隙，以及彩圖疊上 SVG 後是否便於描線。這些觀察供人工調整，不用畫面快照或文字比對作為測試門檻。
