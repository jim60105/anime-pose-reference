---
name: anime-pose-reference
description: 在 Linux 用 anime-pose CLI 建立、鏡像和檢查 VRM 數字姿勢，輸出多視角預覽與繪圖控制圖。
---

# 以數字修姿

在專案根目錄完成 README 的安裝步驟。使用可信的本機 VRM。若需多輪修姿，先於另一個終端啟動 `node dist/cli.js worker --idle 300`。

## 座標速查

| 量 | 約定 |
| --- | --- |
| 世界 | 公尺，Y 向上、Z 向角色正前方，未轉身時角色左側為 +X |
| 左右 | 一律依角色解剖位置。正面圖左邊是角色右手，除錯圖為橘色，左手為青色 |
| 旋轉 | 父骨局部 XYZ 度數、右手定則，基準 T 姿勢。往下放右臂用正 Z，左臂用負 Z |
| 腿 | 大腿前抬用負 X，膝屈用正 X。先檢查側面，避免膝蓋反折 |
| 高度 | auto 依最低頂點貼地。跳躍時改 none 並設定 hipsOffset 的 Y |
| 相機 | 正面從 +Z 看向目標，等效焦距越長主體越大。rollDeg 繞相機局部 Z |

## 操作順序

1. 執行 `node dist/cli.js list`，選最接近的姿勢。新建 JSON，指定 schemaVersion、id 與 extends。只改需要的角度與相機欄位。以 relaxed、open、fist、peace 或 point 起手，再覆寫個別指骨。
2. 執行 `node dist/cli.js validate draft.json`。先修出錯的骨名、角度和繼承。查看 warnings，必要時用 --clamp 比較。這個選項不會覆寫檔案。
3. 執行 `node dist/cli.js preview draft.json --out out/try1`。讀 report.json 的 framing、joints、missingBones 和 warnings，並查看 debug_sheet.png。主視確認裁切與比例，正視看左右肩與重心，右側確認膝肘彎曲與腳底，俯視看手掌接觸、交疊與前後距離。
4. 每輪只改一組關節，先髖與脊椎，再肩肘和手指，每次約 3 至 10 度。保留些微左右差異。接觸動作比較兩個關節的世界座標，同時檢查網格是否穿插。換新輸出目錄再試，記錄變化。必要時執行 `node dist/cli.js mirror draft.json -o other.json`。
5. 確認裁切符合意圖、關節合理、手腳可讀，再以相同模型和選項執行 `node dist/cli.js render draft.json --out out/final`。一併保存姿勢檔與模型版本。不要把四視圖當成正式控制圖。
