# 手勢人工審查

這份文件依 design.md D6 列出內建人偶的手部渲染圖與檢查項目。結論欄由使用者填寫，實作者不代填。

## 渲染方式

下列路徑都相對於專案根目錄。`out/` 由 Git 忽略，因此換一份工作目錄後須先重新產生圖片。

1. 在專案根目錄執行 `npm ci` 與 `npm run build`。
2. 對五種手勢（`relaxed`、`open`、`fist`、`peace`、`point`）各建立一份姿勢檔 `out/hand-review/poses/hand-<手勢>.json`，內容如下，`<手勢>` 換成手勢名稱：

   ```json
   {
     "schemaVersion": "1.0",
     "id": "hand-<手勢>",
     "grounding": "none",
     "handPreset": { "right": "<手勢>" },
     "bones": { "rightHand": [-90, 0, 0] },
     "camera": { "position": [-0.62, 1.25, 1], "target": [-0.62, 1.25, 0], "focalLengthMm": 130, "rollDeg": -40, "resolution": [640, 640] }
   }
   ```

3. 逐一以內建人偶渲染右手：

   ```sh
   env -u ANIME_POSE_MODEL ANIME_POSE_STUDIO_DIR=out/hand-review/studio \
     node dist/cli.js render out/hand-review/poses/hand-<手勢>.json --out out/hand-review/<手勢>
   ```

4. 五張全身預覽圖已隨本變更提交，取消設定 `ANIME_POSE_MODEL` 後執行 `npm run gallery` 可重新產生。

若要和 VRoid Studio 截圖比對，可在上述指令加上 `--model` 指定符合規範的本機模型，並把 `--out` 改到 `out/` 下的其他目錄。該模型的檔名、路徑、尺寸與渲染圖，以及 VRoid Studio 截圖，都不得寫入這份文件或任何追蹤檔案。

## 圖片

下列五張是人偶的右手，手掌朝向相機。

- `out/hand-review/relaxed/color.png`
- `out/hand-review/open/color.png`
- `out/hand-review/fist/color.png`
- `out/hand-review/peace/color.png`
- `out/hand-review/point/color.png`

下列五張是全身預覽圖。

- `previews/standing-neutral.png`
- `previews/wave-casual.png`
- `previews/hands-on-hips.png`
- `previews/seated.png`
- `previews/look-back.png`

## 檢查項目

- 握拳（`fist`）、比 YA（`peace`）、指向（`point`）時，拇指是否橫跨彎起的手指。人偶的拇指較短，只橫跨到食指附近屬於預期；拇指陷進手掌或手指才算失敗。
- `relaxed` 的拇指是否靠近食指，四指彎曲是否由食指往小指遞增。
- `open` 的拇指與手指張開程度是否接近 VRoid Studio 的 Open。
- 拇指外形是否穿進手掌，大魚際與手掌、拇指的銜接是否自然。
- 五張預覽圖中的手是否仍然合理。

## 實作者自查

依 tasks.md 2.3，實作者已開啟 `fist`、`peace`、`point` 三張 `color.png`。三張圖中，拇指都露在彎起的手指外側，尖端停在食指根部附近，沒有陷進手掌。這段只記錄自查結果，不代表使用者的結論。

## 重新計算的測試常數

執行 `npm test` 時，除了 design.md D3 指定的修改之外沒有其他測試失敗，因此沒有依 D5 重新計算的常數。

## 結論

- 審查者：
- 審查日期：
- 結論（接受／要求調整）：
- 要求調整的手勢與角度：
- 備註：
