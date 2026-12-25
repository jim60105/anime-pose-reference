# 輸出檔案

`preview` 輸出供檢查姿勢的四視圖與報告，`render` 輸出繪圖參考圖與關節座標。下表列出兩道指令產生的檔案。

| 指令 | 檔案 | 用途 |
| --- | --- | --- |
| preview | debug_sheet.png | 主相機視角、正面、角色右側與 45° 俯視四張圖，並以顏色區分左右 |
| preview | report.json | 關節的世界座標、深度區間、邊界、缺少的骨骼、角度警告與裁切狀況。`framing` 記錄投影外框在畫面內的寬、高與面積比例 |
| render | color.png | `--style vrm` 保留模型材質。模型含 MToon 材質時，程式只用一盞強度 π 的方向光照明，其他模型則採用三點打光。`--style mannequin` 改用灰色人偶材質，同樣採用三點打光 |
| render | silhouette.png | 不透明的純黑背景與純白前景 |
| render | depth.png | 以灰階表示相機空間的線性距離。變形後離相機最近的頂點為 255，最遠的頂點約為 38，背景為 0。最近或最遠的頂點若被遮擋，圖上就不會出現對應的數值 |
| render | normal.png | 以 RGB 表示視角空間的 XYZ 法線，+Z 朝向相機。預設為 `--normal-x right --normal-y up`，即畫面右方與上方為正。`--normal-x left` 只反轉前景的紅色通道，不會鏡射影像；可搭配 `--normal-y down` 反轉綠色通道 |
| render | openpose.png、keypoints.json | OpenPose BODY_18 身體關節，加上左右手各 21 點。每點記錄 x、y 像素座標與有效旗標。被遮擋的關節仍會保留，缺失的點標為 0。估算的臉部點與指尖列在 `estimated` |
| render | part_id.png | 依最大蒙皮權重劃分部位，每個三角面填上一種固定顏色，色表見 `keypoints.json` 的 `palette` |

程式輸出彩圖以外的資料通道時，不套用色調映射與抗鋸齒，並以 alpha 門檻值決定半透明材質的像素是否保留。MToon 輪廓線只出現在保留原材質的彩圖。因此半透明髮絲與輪廓邊緣在資料通道中可能與彩圖略有出入。

## 執行紀錄

`preview` 與 `render` 寫完所有輸出檔後，會在專案的 `out/.studio/runs/` 另存一筆執行紀錄，記下姿勢檔、模型與圖片的對應關係，作為 [Pose Studio 網頁](../studio/overview.md)的資料來源。每筆紀錄是一個目錄，內含 `run.json` 與 `image.png`。`run.json` 記錄時間、姿勢 ID、姿勢檔與模型的絕對路徑、姿勢版本，以及 `--style`、`--clamp`、`--limits` 的設定。`image.png` 與本次的 `debug_sheet.png` 或 `color.png` 完全相同。程式為兩種指令各保留最近 20 筆紀錄，並自動刪除較舊的紀錄。從其他工作目錄執行時，紀錄仍寫入專案內的 `out/.studio/`。

若要改用其他位置，將環境變數 `ANIME_POSE_STUDIO_DIR` 設為非空字串，紀錄會寫入該目錄下的 `runs/`。相對路徑以各行程的工作目錄為準，建議使用絕對路徑。專案的測試會把紀錄寫入另外的目錄，以免測試紀錄占用 20 筆的額度，導致使用者的紀錄遭到刪除。紀錄寫入失敗時，指令只在 stderr 顯示「執行紀錄寫入失敗」，結束狀態與 stdout 的 JSON 都不受影響。紀錄目錄僅限本人存取，但內含私人模型的路徑與畫面，請勿提交或分享。
