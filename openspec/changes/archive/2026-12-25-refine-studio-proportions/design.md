# Design

## Context

`src/generate.ts` 以 `bone`、`oval`、`shell` 建立關節與幾何，再寫出 GLB。每個頂點只綁定一個關節。`models/README.md` 目前註明人偶不代表目標角色的比例。`test/render.test.mjs` 的 IK 目標以公尺指定，因此新骨架仍須能到達這些位置。

本機的角色模型不可進入 Git。它只用於比較輪廓與姿勢，本變更的數值是另行訂定的整數公分級尺寸，不來自該模型的頂點、骨骼座標、貼圖或權重。

## Goals / Non-Goals

**Goals:** 預設人偶能及早呈現窄肩角色常見的穿模，並維持可重建、可散布。

**Non-Goals:** 不加入頭髮、服裝、表情、彈簧骨、眼球骨骼或平滑蒙皮，不重現特定角色，不改變 GLB 寫出程式、材質顏色、姿勢格式或角度限制，不讓測試或建置讀取 `characters/`。不將內建姿勢改為 `ikTargets`，以維持純 FK。

## Decisions

### 骨架與幾何

以下列程式取代 `src/generate.ts` 中從 `const hips = bone(` 到 `const binary` 之前的內容，並依 Prettier 格式化。其他程式不變。身高約 1.60 公尺。

這段內容已在暫存區產生模型並執行現有的 `render`、`ik`、`pose`、`gallery` 測試，18 項全部通過。

```ts
const hips = bone('hips', null, 0, 0.9, 0);
const spine = bone('spine', hips, 0, 0.96, 0);
const chest = bone('chest', spine, 0, 1.07, 0);
const upperChest = bone('upperChest', chest, 0, 1.17, 0);
const neck = bone('neck', upperChest, 0, 1.3, 0);
const head = bone('head', neck, 0, 1.37, 0);
oval(hips, [0, -0.01, 0], [0.115, 0.085, 0.09], 1);
shell(hips, [[0,-0.04],[0.105,-0.035],[0.122,0],[0.112,0.04],[0.098,0.07],[0,0.07]], 0.76, 2);
shell(spine, [[0,-0.03],[0.1,-0.02],[0.088,0.03],[0.084,0.07],[0.09,0.12],[0,0.12]], 0.78, 1);
shell(spine, [[0,0.004],[0.099,0.004],[0.095,0.02],[0,0.02]], 0.8, 3);
shell(chest, [[0,-0.012],[0.087,-0.01],[0.098,0.04],[0.106,0.09],[0.106,0.11],[0,0.11]], 0.76);
shell(upperChest, [[0,-0.01],[0.106,-0.01],[0.104,0.03],[0.088,0.075],[0.055,0.105],[0,0.105]], 0.74);
shell(upperChest, [[0,0.082],[0.074,0.082],[0.048,0.112],[0.036,0.118],[0,0.118]], 0.78, 2);
oval(upperChest, [0, 0.012, 0.077], [0.02, 0.02, 0.006], 1);
oval(upperChest, [0, 0.012, 0.081], [0.012, 0.012, 0.005], 3);
oval(neck, [0, 0.02, 0], [0.033, 0.075, 0.033], 1);
oval(head, [0, 0.115, -0.012], [0.098, 0.118, 0.105]);
oval(head, [0, 0.06, 0.022], [0.078, 0.076, 0.078]);
oval(head, [0, 0.09, 0.042], [0.088, 0.048, 0.074], 1);
for (const [side, s] of [['left', 1], ['right', -1]] as const) {
  oval(head, [s*0.034, 0.09, 0.111], [0.009, 0.018, 0.006], 4);
  oval(head, [s*0.092, 0.075, -0.003], [0.015, 0.032, 0.032], 1);
  oval(head, [s*0.103, 0.075, -0.003], [0.007, 0.022, 0.022], 2);
  const thigh = bone(side+'UpperLeg', hips, 0.07*s, 0.87, 0);
  const shin = bone(side+'LowerLeg', thigh, 0.07*s, 0.49, 0);
  const foot = bone(side+'Foot', shin, 0.07*s, 0.09, 0);
  bone(side+'Toes', foot, 0.07*s, 0.035, 0.1);
  oval(thigh, [0,-0.005,0], [0.062,0.064,0.066], 1);
  shell(thigh, [[0,-0.368],[0.041,-0.362],[0.045,-0.31],[0.06,-0.17],[0.066,-0.1],[0.063,-0.05],[0.056,-0.015],[0,-0.015]], 1.12);
  shell(thigh, [[0,-0.108],[0.067,-0.108],[0.066,-0.09],[0,-0.09]], 1.13, 2);
  oval(shin, [0,0,0], [0.042,0.043,0.045], 1);
  shell(shin, [[0,-0.385],[0.029,-0.378],[0.031,-0.305],[0.049,-0.142],[0.049,-0.082],[0.041,-0.027],[0,-0.024]], 1.08);
  shell(shin, [[0,-0.352],[0.033,-0.351],[0.035,-0.316],[0,-0.316]], 1.08, 2);
  oval(foot, [0,-0.015,0], [0.036,0.05,0.05], 1);
  oval(foot, [0,-0.05,0.045], [0.043,0.038,0.098], 1);
  oval(foot, [0,-0.038,0.066], [0.042,0.036,0.078]);
  const shoulder = bone(side+'Shoulder', upperChest, s*0.025, 1.255, 0);
  const arm = bone(side+'UpperArm', shoulder, s*0.09, 1.25, 0);
  const elbow = bone(side+'LowerArm', arm, s*0.34, 1.25, 0);
  const wrist = bone(side+'Hand', elbow, s*0.57, 1.25, 0);
  oval(arm, [0.004*s,0,0], [0.042,0.044,0.044], 1);
  oval(arm, [0.12*s,0,0], [0.125,0.037,0.039]);
  oval(arm, [0.062*s,0,0], [0.016,0.037,0.039], 2);
  oval(elbow, [0,0,0], [0.03,0.03,0.03], 1);
  oval(elbow, [0.104*s,0,0], [0.112,0.031,0.032]);
  oval(elbow, [0.195*s,0,0], [0.021,0.025,0.027], 2);
  oval(wrist, [0.003*s,0,0], [0.022,0.02,0.022], 1);
  oval(wrist, [s*0.034,0,0], [0.042,0.015,0.032]);
  for (const [i,name] of ['Thumb','Index','Middle','Ring','Little'].entries()) {
    let x = i === 0 ? 0.024 : 0.062;
    const z = [0.031,0.023,0.0075,-0.0085,-0.023][i];
    let parent = wrist;
    for (const [j,seg] of (i===0?['Metacarpal','Proximal','Distal']:['Proximal','Intermediate','Distal']).entries()) {
      const len = [0.027,0.02,0.016][j]*[0.88,1,1.09,1,0.83][i];
      parent = bone(side+name+seg, parent, s*(0.57+x), 1.25, z);
      oval(parent, [s*len*0.5,0,0], [len*0.64,0.007,0.007]);
      x += len;
    }
  }
}
```

### 內建姿勢

以下數值先以 `ikTargets` 將手腕移到腰側，再取整數度數。已在新人偶與一個本機角色模型確認叉腰時手掌位於腰側，坐姿雙手不再交叉。只取代列出的骨骼。

| 檔案 | 骨骼 | 角度 |
| --- | --- | --- |
| `poses/hands-on-hips.json` | `leftUpperArm` | `[7, 18, -28]` |
| | `rightUpperArm` | `[7, -18, 28]` |
| | `leftLowerArm` | `[-19, -18, -108]` |
| | `rightLowerArm` | `[-19, 18, 108]` |
| `poses/seated.json` | `leftLowerArm` | `[0, -62, -17]` |
| | `rightLowerArm` | `[0, 62, 17]` |

### 授權界線

`.gitignore` 與 `characters/.gitignore` 已忽略角色模型，不修改規則。`models/README.md` 改為說明人偶採用動漫角色常見的窄肩比例，所有幾何與尺寸由本專案訂定，不包含第三方模型資料。角色模型的檔名、量測值與畫面不寫入文件、測試或提交訊息。

### 人工檢視紀錄

在本機 `out/studio-model-review.md` 記錄五個內建姿勢的輪廓、頸部與頭部銜接、手指辨識度，以及叉腰與坐姿在內建人偶和本機角色模型上的差異。必要時可微調幾何半徑與上述角度，但關節位置須維持不變，以免影響 IK 測試。

## Risks / Trade-offs

- [既有姿勢在新人偶上的接觸位置改變] → 逐一檢查五張四視圖，相機維持不變。
- [單一人偶仍無法代表所有體型] → 正式出圖前仍須以實際模型預覽，`SKILL.md` 的既有流程不變。
- [人偶沒有衣物，仍可能漏看衣物穿模] → 在 `models/README.md` 說明此限制。
