# 人工審查

以下三份姿勢由 `import` 轉換，再以內建人偶執行 `preview`。請檢查四視圖並填寫結論。圖片存放在 Git 忽略的 `out/`，路徑以本變更的工作目錄為準。若圖片已隨工作目錄刪除，可用下列指令重新產生。

```bash
unset ANIME_POSE_MODEL
export ANIME_POSE_STUDIO_DIR=$(mktemp -d)
for pose in 04/075_Suwari02 03/070_Tachi20 01_revised/007_GalPeace01; do
  name=${pose#*/}
  node dist/cli.js import "/tmp/pose/VRoidPoseCollection_$pose.vroidpose" -o "out/vroid-check/$name.json"
  node dist/cli.js preview "out/vroid-check/$name.json" --out "out/vroid-check/$name"
done
```

三張圖的橘色代表角色右側，青色代表角色左側。

## 075_Suwari02

- 圖片：`out/vroid-check/075_Suwari02/debug_sheet.png`
- 來源手勢：雙手 `Natural`，權重 0.5。

| 檢查項目 | 結論 |
| --- | --- |
| 雙腿交疊的方向是否合理 | |
| 坐姿高度是否合理，身體是否貼齊地面 | |
| 頭與胸是否朝前 | |

## 070_Tachi20

- 圖片：`out/vroid-check/070_Tachi20/debug_sheet.png`
- 來源手勢：右手 `Good`，權重 0.87；左手 `Natural`，權重 0.42。

| 檢查項目 | 結論 |
| --- | --- |
| 右手拇指是否伸直 | |
| 右手其餘四指是否大致握起 | |

## 007_GalPeace01

- 圖片：`out/vroid-check/007_GalPeace01/debug_sheet.png`
- 來源手勢：雙手 `V`，權重 1。

| 檢查項目 | 結論 |
| --- | --- |
| 左右手是否沒有對調 | |
| 食指與中指是否張開 | |
