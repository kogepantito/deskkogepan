# 🍞 DeskKogepan — 焦麵包 Windows 桌面電子寵物 + 迷你 Gemini & Gemini Live

常駐喺 Windows 桌面上、可以自己自由散步做小動作、單擊叫出超精簡兩行 **Gemini 迷你查詢** 同 **Google Gemini Live 即時語音對話** 嘅焦麵包（Kogepan）電子寵物工具！

---

## ✨ 主要功能

### 1. Windows 桌面常駐 & 自由移動
- **透明無框點擊穿透**：焦麵包直接喺桌面最上層自由走動，空白區域完全唔會阻住你操作其他 Windows 軟件。
- **系統列常駐（System Tray）**：右下角系統列隨時切換動作、開關自由走動、調整公仔大小、隱藏／顯示。
- **開機自動啟動**：喺系統列或設定勾選「Windows 開機自動常駐」，每次開機焦麵包自動出現。
- **互動操控**：
  - **左鍵單擊**：叫出／收起「超迷你 Gemini 查詢列」
  - **左鍵拖拉**：將焦麵包放去桌面任何位置
  - **快速連篤 3 下**：焦麵包會臉紅發抖觸發「烤焦冒煙」反應
  - **右鍵點擊**：叫出 10 個小動作快速選單
  - **全域快捷鍵 `Ctrl + Shift + K`**：無論喺邊個程式都可一鍵叫出迷你輸入列

### 2. 10 個手繪風格焦麵包小動作
全部根據原版焦麵包手繪蠟筆＋烤焦麵包水彩風格製作透明去背素材，配合動態縮放搖擺與粒子特效：

| # | 動作 | 動態與特效 |
|---|---|---|
| 1 | 🍞 發呆放空 (`idle`) | 輕微呼吸＋偶爾飄出焦氣 |
| 2 | 🚶 自由散步 (`walk`) | 跨桌面左右走動、搖擺步態、自動依方向翻轉 |
| 3 | 💤 打瞌睡 (`sleep`) | 趴低慢速呼吸＋飄出 `zZz` 泡泡 |
| 4 | 🥛 飲牛奶 (`milk`) | 坐低用飲管吸牛奶盒＋開心小泡泡 |
| 5 | 🌧️ 蹲低厭世 (`sigh`) | 抱膝縮成一團＋頭頂飄焦麵包經典烏雲 |
| 6 | ⭐ 開心跳起 (`jump`) | 拋物線彈跳＋金黃星星特效 |
| 7 | 🌀 碌地翻滾 (`roll`) | 像麵包一樣喺桌面橫向滾動翻轉 |
| 8 | 🔍 放大鏡思考 (`think`) | 拎起放大鏡歪頭思考（問 Gemini 時自動切換） |
| 9 | 🎧 戴耳機對話 (`talk`) | 戴復古耳機揮手講嘢＋聲波環（回覆／Gemini Live 時自動切換） |
| 10 | 🔥 烤焦冒煙 (`burn`) | 臉紅發抖冒焦煙（被連篤時觸發） |

### 3. 超精簡迷你 Gemini 查詢 & 原生 Gemini Live 即時語音
- **極致小量化**：平時只顯示一條纖細嘅**單行問題輸入列**；發問後只顯示**兩行對答**（第 1 行你嘅問題、第 2 行焦麵包簡潔兩行重點回答；需要睇長文時按 `⤢` 即可展開）。
- **原生嵌入 Google Gemini Live**：
  - 按輸入列嘅 **`Live`** 掣即可直接連線 Google **Gemini Live API**（`gemini-live-1` 雙向即時語音）。
  - 焦麵包會自動戴上耳機，你可以直接開咪講廣東話／繁體中文／英文即時對答，支援**隨時插咀打斷（Barge-in）**、即時顯示雙向字幕於兩行框內。
  - 內置 **🖥️ 桌面截圖提問**：Live 對話中按一下桌面圖示，可將當前 Windows 畫面傳俾 Gemini Live 幫你睇！
- **個性可切換**：預設為「焦麵包可愛少少厭世廣東話口吻」（依然精準答題），亦可喺設定切換成「正常簡潔專業助理」。

---

## 🚀 喺 Windows 執行方法

### 方法 A：直接下載打包好嘅 `.exe`（最簡單）
本專案已內置 GitHub Actions（[`.github/workflows/build-windows.yml`](.github/workflows/build-windows.yml)），只要喺 GitHub 頁面進入 **Actions → Build Windows Desktop Pet (.exe)** 即可下載：
- `DeskKogepan-1.0.0-Portable.exe`（免安裝綠色版，雙擊即用）
- `DeskKogepan-1.0.0-nsis-x64.exe`（標準 Windows 安裝檔）

### 方法 B：喺 Windows 本機直接運行或打包
需要安裝 [Node.js 20+](https://nodejs.org/)：

```powershell
git clone https://github.com/kogepantito/deskkogepan.git
cd deskkogepan
npm install

# 直接啟動焦麵包桌面寵物
npm start

# 或自行打包成 Windows .exe（輸出於 dist/ 資料夾）
npm run build:win
```

### 方法 C：瀏覽器預覽模式（測試動畫與 10 個動作）
```bash
npm run preview:web
# 打開 http://127.0.0.1:4173/src/renderer/index.html
```

---

## 🔑 設定免費 Gemini API Key（解鎖真 AI 查詢 & Gemini Live 語音）
1. 前往 [Google AI Studio API Key 頁面](https://aistudio.google.com/apikey) 免費建立一組 Gemini API Key。
2. 點擊焦麵包叫出迷你輸入列，按右邊的 **⚙ 設定** 按鈕。
3. 貼上你的 API Key 並按「儲存設定」即可！
   - 文字查詢預設使用 `gemini-3.8-flash`（亦可切換 `gemini-3.5-flash-lite` / `gemini-4-hydrogen`）
   - 語音對話預設使用 `gemini-live-1`（支援免費層與付費層）
   - 未填 API Key 前亦可使用內置離線試玩模式體驗介面。
