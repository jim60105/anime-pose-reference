# Studio

`studio.vrm` 是本專案用 Three.js 幾何體、骨架與蒙皮組成的原創 VRM 1.0 關節人偶。執行 `npm run build` 會依照 [generate.ts](../src/generate.ts) 重建這個檔案。它用來檢驗關節、遮罩與投影，不代表目標角色的比例，也不包含 VRoid 或第三方模型資料。

其他模型另取檔名，以 `--model` 或 `ANIME_POSE_MODEL` 指定。請自行保留來源、版本、授權與使用範圍。專案預設忽略其他 .vrm 檔與 out 目錄。
