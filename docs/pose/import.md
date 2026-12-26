# 匯入 VRoid Studio 姿勢

`import` 指令把 VRoid Studio 匯出的 `.vroidpose` 轉成一般的姿勢 JSON。轉換只處理數值，不載入模型，也不啟動瀏覽器。轉換後的檔案可以直接交給 `validate`、`preview`、`render` 與 Pose Studio 使用。

```bash
node dist/cli.js import pose.vroidpose -o out/pose.json
node dist/cli.js preview out/pose.json --out out/check
```

姿勢 ID 預設取自檔名。程式會去掉副檔名、改成小寫，並把英文字母與數字以外的字元換成 `-`，例如 `003-2_Tachi11.vroidpose` 的 ID 是 `003-2-tachi11`。若檔名不含英文字母或數字，請以 `--id` 指定。

`--out` 指向的檔案若已存在，指令會以非零狀態結束，並保留原檔。省略 `--out` 時，姿勢 JSON 會輸出到 stdout。

## 輸出內容

- 姿勢檔不含 `extends`，並寫入來源檔全部 22 根身體骨骼的角度，因此內建姿勢日後修改時不會影響它。
- 相機複製自內建姿勢 `standing-neutral`。坐姿或動作較大的姿勢可能需要自行調整 `camera`。
- `grounding` 為 `auto`，由程式讓模型貼齊地面。來源檔的 `HipsPosition` 是 VRoid 骨架上的位置，匯入時會捨棄。
- 角度四捨五入到小數三位。同一個旋轉有多種角度寫法時，程式選用最符合預設角度限制的一種。

## 手勢與權重

`.vroidpose` 沒有指骨角度，只記錄左右手的手勢名稱與權重。程式依下表對應內建手勢（`handPreset`）。

| VRoid 手勢 | 內建手勢 |
| --- | --- |
| `Natural` | `relaxed` |
| `Grip` | `fist` |
| `V` | `peace` |
| `Open` | `open` |
| `Index` | `point` |
| `Good` | `fist`，另以三根拇指骨的角度伸直拇指 |

權重決定寫入的欄位，左右手分別處理。

| 權重 | `handPreset` | 指骨 |
| --- | --- | --- |
| 1 | 對應的內建手勢 | 不寫入，`Good` 則寫入三根拇指骨 |
| 介於 0 與 1 | 不寫入 | 寫入 15 根指骨，角度為手勢角度乘以權重 |
| 0 | 不寫入 | 不寫入，手指維持平直 |

`bones` 的指骨角度優先於 `handPreset`。權重介於 0 與 1 的手已寫入全部指骨，所以繼承這份姿勢時，只改 `handPreset` 不會改變那隻手，須改寫指骨角度。權重 1 的 `Good` 則只有拇指需要這樣處理。

VRoid Studio 沒有說明權重的混合方式，程式假設手指從 T 姿勢的平直狀態依比例彎曲，結果可能與 VRoid Studio 的畫面略有出入。

## 角度警告

指定 `--out` 時，指令會在成功後的回應中以 `warnings` 列出超出限制的角度。省略 `--out` 時回應只有姿勢 JSON，請存檔後以 `validate` 查看警告。

VRoid Studio 不限制膝蓋的扭轉與側彎，因此多數姿勢的小腿會超出預設角度限制。匯入時保留原本的角度，若要比較截斷後的結果，可執行 `node dist/cli.js validate out/pose.json --clamp`。

## 模型缺少選用骨骼

部分 VRM 模型沒有 `upperChest`、肩膀或 `neck` 等選用骨骼，VRM 0.x 模型尤其常見。`preview` 與 `render` 會略過這些骨骼的旋轉，手臂或頭部的方向因此會偏離原本的姿勢。缺少的骨骼列在 `missingBones`，`preview` 將它寫入 `report.json`，`render` 則寫入 `keypoints.json`。內建人偶具備來源檔使用的全部骨骼。

## 支援範圍

`import` 只接受 `Version` 為 1 的 `.vroidpose`。專案不支援匯入 `.vrma`、VPD 或 BVH，也不能把姿勢匯出成其他格式。

下載的姿勢檔適用其作者訂定的授權，使用或散布轉換結果前請先確認條款。
