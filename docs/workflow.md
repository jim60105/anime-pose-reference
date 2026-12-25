# 調整姿勢與批次出圖

## 常駐行程

只出一次圖時，直接執行指令即可。若要多輪調整，先在另一個終端機啟動 `node dist/cli.js worker --idle 300`，等它輸出 JSON 後再執行下列指令。在同一個專案目錄、同一個 TMPDIR 下執行的 CLI 會自動透過 Unix socket 連上常駐行程，這個 socket 只有同一位使用者能存取。常駐行程重用同一個瀏覽器，依序處理請求，並為每次請求開啟隔離的頁面，重新載入模型。常駐行程預設閒置 180 秒後退出（上例以 `--idle 300` 改為 300 秒），也可以按 Ctrl+C 停止。

```bash
node dist/cli.js list
node dist/cli.js validate seated
node dist/cli.js mirror wave-casual -o out/left.json
node dist/cli.js preview out/left.json --out out/check
node dist/cli.js render out/left.json --style mannequin --out out/left
```

## 使用其他模型

CLI 預設使用內建人偶。私人 VRM 可以放在 Git 忽略的 `characters/` 目錄，也可以留在專案外。程式不會掃描目錄，因此每次都要指定模型路徑。`preview` 和 `render` 以 `--model` 指定路徑，圖庫指令 `npm run gallery` 則以第一個位置參數指定。這些指令都優先採用命令列指定的模型，命令列未指定時才讀取環境變數 `ANIME_POSE_MODEL`。

```bash
node dist/cli.js preview wave-casual --model characters/avatar.vrm --out out/check
mkdir -p out
npm run gallery -- characters/avatar.vrm out/check-1
ANIME_POSE_MODEL=characters/avatar.vrm npm run gallery -- "" out/check-2
```

圖庫的第二個位置參數是輸出目錄，只在使用自訂模型時生效。這個目錄必須尚不存在，它的上層目錄則必須存在。若執行中途中斷，請另選一個新目錄重試。省略這個參數時，自訂模型的圖庫寫入 `out/model-check/`，內建人偶的圖庫寫入 `previews/`。

## 覆寫規則與結束狀態

寫入預設圖庫目錄與 CLI 輸出目錄時，程式會覆寫同名檔案，其他檔案保持不動。CLI 成功時把結果以 JSON 輸出到 stdout，失敗時把錯誤訊息寫入 stderr，並以非零狀態結束。
