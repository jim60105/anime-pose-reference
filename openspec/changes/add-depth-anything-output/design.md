# Design

## Context

`src/browser.ts` 的正式渲染依 `style` 產生 `color.png`，另以相機空間幾何產生 `depth.png`。讀取使用者指定的成品可沿用既有構圖，也能重試推論而免重跑 Chromium。

## Goals / Non-Goals

一天內提供 Linux x64 CPU 的獨立後處理。保留預設 npm 安裝、worker 與所有原圖。排除 GPU 選擇、自動下載、DWPose、服務串接及公尺深度換算。

## Decisions

1. `node dist/cli.js depth-anything out/wave/color.png --weights "$DA_WEIGHTS"`。在 `src/cli.ts` 新增獨立 Commander 指令，以 `execFile` 執行虛擬環境 PATH 的 `python3 -I`，傳入從 `root` 定位的 `scripts/depth_anything.py` 與兩個絕對路徑，不用 shell。限定本機一般檔 `color.png` 與本機目錄，無需姿勢或 VRM。成功由 CLI `print` 輸出 `{files:["depth-anything.png"],width,height,revision,weightsSha256,colorSha256}`。錯誤只回報階段與修正方法，不轉印例外全文或私人路徑。
2. 專案外 Python 3.11 虛擬環境。`scripts/requirements-depth.txt` 固定相容的 CPU torch、transformers 4.x、safetensors、Pillow、numpy 版本，README.md 分開說明 PyTorch CPU 索引與 PyPI 安裝。依[模型清單][model]手動取得 Apache-2.0 的 `depth-anything/Depth-Anything-V2-Small-hf`，版本 `5426e4f0f36572d16453bbda7a8389317b1bef99`。載入前核對 `model.safetensors` 的 SHA-256 `3152477ce0d8d6978d76b995120de97cb5b928701fd0f817769f59e249a16b70`，以及 `config.json`、`preprocessor_config.json` 的 Git blob ID `9207d3a304e86517dab21638c559d8b3195d41b6`、`a7822a90a0e91a14d50d1996953bac8f389a4377`。僅使用這三個檔案，不讀額外設定或 pickle。權重不入庫。
3. 匯入前設定 `HF_HUB_OFFLINE=1`、`HF_HUB_DISABLE_TELEMETRY=1`。用已核對的 JSON 字典建立 `DPTImageProcessor` 和 `DepthAnythingConfig`，以 `safetensors.torch.load_file` 嚴格載入 `DepthAnythingForDepthEstimation`，拒絕額外或缺少參數。固定 CPU、單執行緒、`eval()` 與 `inference_mode()`。同一份 PNG 位元組計算摘要並由 Pillow 解碼 RGB，不裁切或翻轉。以官方處理器縮放，將 `predicted_depth` 加入通道維度，用雙三次插值還原至 `(height,width)`，`align_corners=False`。拒絕非有限值及零極差，將 `255*(d-min)/(max-min)` 四捨五入至最近整數，輸出 L 模式。背景不套剪影。
4. Python 將 PNG 完整編碼後寫入同目錄私有暫存檔，再以 `os.link` 發布，已存在即失敗，`finally` 移除暫存檔。發布前失敗不得留下正式檔。區分環境、輸入、權重、推論與寫入錯誤，子行程異常終止由 CLI 報錯。大型長寬比可能耗盡記憶體，限制處理器縮放後的長邊至多 2048 像素，超過時在配置張量前拒絕並說明限制。

## Risks / Trade-offs

`os.link` 成功即完成發布。若此時子行程中斷，CLI 可能回報失敗但完整圖片已存在。README.md 須說明保留該檔並改在新目錄重試，不自動覆寫。

另裝 CPU 套件會增加磁碟用量與等待時間。重新渲染會使估計圖過期，採新目錄並核對彩圖摘要。每張圖獨立正規化，無法直接跨圖比較灰階距離。

### 深度比較表

人工依 HANDOFF.md 第 4 節，在獲授權的本機環境固定模型與 LoRA 版本、提示詞、種子、尺寸、取樣器、排程器、步數和 CFG。比較純文字、幾何深度與估計深度。後兩組各用同一個相容的 Depth 單元，預處理器選 None，權重從 0.5 開始，核對實際參數。對照彩圖與剪影記錄構圖、頭向、手遮臉、前後關係、服裝和腳部裁切。缺少相容模型時註明未測。不得提交私人輸出或據單次結果排名。

[model]: https://huggingface.co/api/models/depth-anything/Depth-Anything-V2-Small-hf?blobs=true
