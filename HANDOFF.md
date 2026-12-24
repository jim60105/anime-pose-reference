# 本機交接與驗收

## 雲端完成範圍

已用 Node 24、Debian 13、Chromium 156 和 SwiftShader 跑通無頭 WebGL2。五種姿勢用原創的 Studio VRM 1.0 測試人偶預覽，主視圖皆未裁切。自動測試涵蓋繼承、手勢、鏡像、限制、錯誤輸入、常駐行程重用、裁切、貼地、關節投影、資料通道與綠色通道反轉。未下載或散布 VRoid 範例模型。

本機要確認的部分是實際顯示驅動、目標角色模型和下游控制圖。下列指令在解壓縮後的專案根目錄執行。

## 1. 確認 Linux 驅動

```bash
node --version
npm ci
npx playwright install chromium
npm test
env -u ANIME_POSE_CHROMIUM -u VK_DRIVER_FILES -u VK_ICD_FILENAMES TMPDIR="$(mktemp -d)" node dist/cli.js doctor
```

- [ ] Node 為 v24 或更新版本。已有系統 Chromium 可略過下載。若缺系統函式庫，可依 Playwright 文件安裝 Chromium 依賴。
- [ ] 每次執行 `doctor` 都用新的 `TMPDIR`，避免連到沿用舊設定的常駐行程。查看 `devices` 和 `icds`，確認裝置與驅動程式設定檔。Fedora 若只安裝系統 Chromium，`executablePath` 應為 `/usr/bin/chromium-browser`。實體 GPU 可用時，確認 `backend` 為 `vulkan`、`renderer` 與顯示卡型號相符，且 `errors` 為空陣列。
- [ ] `backend` 表示哪一次嘗試成功，`renderer` 才是實際使用的渲染器。若指定相容的 Mesa 設定檔，首輪 `vulkan` 也可能顯示 `llvmpipe`。純 CPU 主機可在 Debian 或 Ubuntu 安裝 `mesa-vulkan-drivers`。首輪 Vulkan 失敗或略過後，程式會將所有 Lavapipe 設定檔交給 Vulkan 載入器選用。若仍無法建立 WebGL2，再依序嘗試 EGL 和 SwiftShader。

在同時安裝 `lvp_icd.i686.json` 和 `lvp_icd.x86_64.json` 的 x86_64 主機上，讓首輪 Vulkan 只看到 32 位元驅動程式：

```bash
icd=/usr/share/vulkan/icd.d/lvp_icd.i686.json
env -u ANIME_POSE_CHROMIUM TMPDIR="$(mktemp -d)" VK_DRIVER_FILES="$icd" VK_ICD_FILENAMES="$icd" node dist/cli.js doctor
```

- [ ] 確認 `backend` 為 `lavapipe`、`renderer` 顯示 Mesa 的 `llvmpipe`，且 `errors` 保留首輪 `vulkan` 的錯誤。

## 2. 換成自己的模型

從 VRoid Studio 匯出有權使用的 VRM 1.0，盡量用貼身服裝，以免大衣或長裙影響輪廓。不要把新版預設模型當成 CC0。私人模型可完全留在本機。

```bash
export ANIME_POSE_MODEL="$HOME/models/yuna-body.vrm"
npm run gallery
node dist/cli.js preview wave-casual --out out/yuna-check
node dist/cli.js render wave-casual --out out/yuna
```

- [ ] 確認 `out/model-check/` 的五組 PNG 和同名 JSON，查看 framing.clipped、missingBones、warnings。自訂模型輸出不會覆蓋內建預覽。
- [ ] 確認正視朝 +Z、右手舉起、手指方向、腳底貼地、坐姿膝蓋和叉腰掌心。調整角度時建立 extends 衍生檔，保留內建基準。模型比例改變可能需要同時調整相機。
- [ ] 核對原材質、頭髮、透明邊和部位分界。若使用舊 VRM 0.x，另檢查轉向和手勢。雲端未用外部 VRM 0.x、VRoid MToon 貼圖或悠奈模型實測。
- [ ] 完成後可執行 `unset ANIME_POSE_MODEL` 恢復內建人偶。

## 3. 比對法線方向

將 `out/yuna/color.png` 交給本機 NormalBaeDetector，將結果以原解析度、不裁切、RGB PNG 存成 `out/bae.png`。使用下列指令比較前景的三個軸。

```bash
node scripts/compare-normal.mjs out/yuna out/bae.png
```

- [ ] 檢查各軸 meanError 和 flippedError。若只有 Y 明顯偏向 flip，可用 `node dist/cli.js render wave-casual --normal-y down --out out/yuna-down` 再比一次。uncertain 表示誤差太接近，請換姿勢複核。若 X 或 Z 也反向，先核對檢測器輸出色序與座標系。
- [ ] 工具只做方向診斷。雲端用程式產生的已知反向法線驗證比較器，未執行實際 NormalBaeDetector。

## 4. 驗收下游圖片

- [ ] 在有權使用的 Muse 或本機 ComfyUI 工作流，使用同一提示詞與種子比較彩圖、深度及剪影。已預處理的控制圖避免重複預處理。檢查構圖、頭部朝向、肢體前後與服裝變化。
- [ ] 若使用支援的 ControlNet 模型，可從 Depth 權重 0.5 試起，另加 OpenPose Full 比較手勢。這是調試起點，未在雲端驗證效果。
- [ ] 留下模型版本、姿勢 JSON、渲染選項、下游模型和種子。確認需要的接觸動作與整合方式後，再以 OpenSpec 評估 IK 或 MCP。兩者均不在本版。
