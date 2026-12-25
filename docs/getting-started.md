# 安裝與第一張圖

## 安裝 skill

```bash
npx skills add https://github.com/jim60105/anime-pose-reference
```

這道指令使用 Vercel 的 [skills](https://github.com/vercel-labs/skills) 工具，將整個專案複製到目前專案的 skill 目錄。加上 `-g` 則會安裝給目前使用者的所有專案使用。

安裝後直接請 AI 畫圖，例如「用 anime-pose-reference 產生參考圖，畫一張揮手的人物 SVG」。AI 第一次使用時會自行安裝相依套件並建置，過程需要網路。執行環境為 Linux，並需要 Node.js 24 以上版本與 npm。

`skills` 只負責複製檔案，不會執行 `npm`，因此由 AI 依照 [SKILL.md](https://github.com/jim60105/anime-pose-reference/blob/master/SKILL.md) 的說明完成建置。更新或重新安裝時，`skills` 會清空 skill 目錄再重新複製，AI 下次使用時會再建置一次。請將姿勢檔與圖片存放在自己的專案中，以免更新時遺失。

## 手動安裝

若要自行操作 CLI 或修改程式，先取得原始碼：

```bash
git clone https://github.com/jim60105/anime-pose-reference.git
cd anime-pose-reference
```

本專案需要 Node.js 24 以上版本與 npm。在專案根目錄執行以下指令。若 Linux 已安裝系統 Chromium，可略過 `npx playwright install chromium` 這一步。

```bash
npm ci
npx playwright install chromium
npm run build
node dist/cli.js doctor
node dist/cli.js preview wave-casual
node dist/cli.js render wave-casual
```

`preview` 將四視圖與檢查報告寫入 `out/preview/`，`render` 則將參考圖寫入 `out/render/`。各檔案的用途見[輸出檔案](output/files.md)。這兩道指令也可以改用 `npm run pose -- preview wave-casual` 的形式執行。若想直接輸入 `anime-pose` 指令，建置後執行 `npm link`。

## 指定瀏覽器

啟動新瀏覽器時，CLI 依序檢查 Playwright 預設路徑、`/usr/bin/chromium`、`/usr/bin/google-chrome`、`/usr/bin/chromium-browser`，並使用第一個存在的執行檔。若要指定路徑，先停止[常駐行程](workflow.md#常駐行程)（worker），再以環境變數 `ANIME_POSE_CHROMIUM` 指定，例如執行 `ANIME_POSE_CHROMIUM=/usr/bin/chromium-browser node dist/cli.js doctor`，再從輸出的 `executablePath` 確認採用的路徑。指定的路徑若不存在，CLI 會直接報錯，不會改用其他瀏覽器。

## 網路與模型來源

首次安裝需要網路。執行時使用的模型必須是可信任的本機二進位 VRM 檔，且所有資源都內嵌在檔案中。瀏覽器透過 Playwright 攔截的虛擬來源讀取本機資料，程式會拒絕其他所有 HTTP 請求。
