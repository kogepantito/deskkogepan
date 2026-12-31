# 🍞 DeskKogepan — 焦麵包 Windows 桌面電子寵物 + 迷你 Gemini & Gemini Live

常駐喺 Windows 桌面上、可以自己自由散步做 10 個小動作、單擊叫出超精簡兩行 **Gemini 迷你查詢** 同 **Google Gemini Live 即時廣東話語音對話** 嘅開源桌面電子寵物工具！專為香港用戶內置免 VPN 連線方案（免費 Cloudflare 美國中轉／OpenRouter／DeepSeek／Ollama／本機代理）。

---

## ✨ 主要功能

### 1. Windows 桌面常駐 & 自由移動
- **透明無框點擊穿透**：焦麵包直接喺桌面最上層自由走動，空白區域完全唔會阻住操作其他 Windows 軟件。
- **系統列常駐（System Tray）**：右下角系統列隨時切換 10 個動作、開關自由走動、調整公仔大小（**30% 超迷你 / 50% 迷你 / 80% / 100% / 125%**）、隱藏／顯示。
- **開機自動啟動**：喺系統列或設定勾選「Windows 開機自動常駐」，每次開機焦麵包自動出現。
- **互動操控**：
  - **左鍵單擊**：叫出／收起「超迷你 Gemini 查詢列」
  - **左鍵拖拉**：將焦麵包放去桌面任何位置
  - **快速連篤 3 下**：焦麵包會臉紅發抖觸發「烤焦冒煙」反應
  - **右鍵點擊**：叫出 10 個小動作快速選單
  - **全域快捷鍵 `Ctrl + Shift + K`**：無論喺邊個程式都可一鍵叫出迷你輸入列

### 2. 10 個手繪風格焦麵包小動作（支援自訂換圖！）
| # | 動作 | 動態與特效 |
|---|---|---|
| 1 | 🍞 發呆放空 (`idle`) | 輕微呼吸＋偶爾飄出焦氣 |
| 2 | 🚶 自由散步 (`walk`) | 跨桌面左右走動、搖擺步態、自動依方向翻轉 |
| 3 | 💤 打瞌睡 (`sleep`) | 趴低慢速呼吸＋飄出 `zZz` 泡泡 |
| 4 | 🥛 飲牛奶 (`milk`) | 坐低用飲管吸牛奶盒＋開心小泡泡 |
| 5 | 🌧️ 蹲低厭世 (`sigh`) | 抱膝縮成一團＋頭頂飄經典烏雲 |
| 6 | ⭐ 開心跳起 (`jump`) | 拋物線彈跳＋金黃星星特效 |
| 7 | 🌀 碌地翻滾 (`roll`) | 像麵包一樣喺桌面橫向滾動翻轉 |
| 8 | 🔍 放大鏡思考 (`think`) | 拎起放大鏡歪頭思考（問 Gemini 時自動切換） |
| 9 | 🎧 戴耳機對話 (`talk`) | 戴復古耳機揮手講嘢＋聲波環（回覆／Gemini Live 時自動切換） |
| 10 | 🔥 烤焦冒煙 (`burn`) | 臉紅發抖冒焦煙（被連篤時觸發） |

> 🎨 **想換自己鍾意嘅公仔？** 只要替換 `assets/sprites/` 入面嘅 10 張透明 PNG，即可變成你專屬嘅桌面寵物！

### 3. 超精簡兩行迷你查詢 & 原生 Gemini Live 即時語音
- **極致小量化**：平時只顯示一條**單行問題輸入列**；發問後只顯示**兩行對答**（按 `⤢` 可展開長文）。
- **原生嵌入 Google Gemini Live**：按 **`• Live`** 掣即可即時雙向語音對話，支援隨時插咀、即時兩行字幕、桌面截圖提問（🖥️），以及無麥克風自動切入「打字＋語音回覆」模式。
- **自動容錯**：內置 [Cloudflare Worker 中轉](cloudflare-worker/worker.js) 已自動鎖定美國機房（`gcp:us-west1`）並支援 503 高峰自動切換高速模型（`gemini-3.5-flash-lite` → `gemini-3.1-flash-lite` → `gemini-helium`）。

---

## 🚀 喺 Windows 下載與執行

### 方法 A：直接下載打包好嘅 `.exe`（最簡單，免裝環境）
前往本專案右邊 **[Releases](https://github.com/kogepantito/deskkogepan/releases)**（或 **Actions → Build Windows Desktop Pet (.exe) → Artifacts**）下載：
- **`DeskKogepan-x.x.x-Portable-x64.exe`**：免安裝綠色版，雙擊即用！
- **`DeskKogepan-x.x.x-Setup-x64.exe`**：標準 Windows 安裝檔（方便防毒軟件加白名單同建立桌面捷徑）。

> 如 Windows SmartScreen 提示未知發行者（開源軟件未附商業簽章），按「其他資訊 → 仍要執行」即可。

### 方法 B：從原始碼自行運行或打包
需要 [Node.js 20+](https://nodejs.org/)：
```powershell
git clone https://github.com/kogepantito/deskkogepan.git
cd deskkogepan
npm install

# 直接啟動
npm start

# 自行打包 Windows .exe（輸出於 dist/）
npm run build:win
```

---

## 🔑 香港用戶 3 分鐘設定懶人包（VPN 攞 Key ＋ Cloudflare 美國中轉）

![焦麵包 DeskKogepan 香港免 VPN 設定圖解](assets/docs/hk-setup-guide.png)

### 詳細補充（三種連線方案任揀）
1. **✨ Gemini ＋ 免費 Cloudflare 美國中轉（推薦，同時解鎖文字＋Live 語音）**：
   - 如上圖，先開一次 VPN 去 [Google AI Studio](https://aistudio.google.com/apikey) 建立免費 API Key，拎完即可關 VPN。
   - **Fork** 本專案 → 登入 [Cloudflare Dashboard](https://dash.cloudflare.com/) → **Workers & Pages → Create → Import a repository** → 揀你嘅 `deskkogepan` → **Root directory / Path 填 `cloudflare-worker`** → **Save and Deploy** → 喺「網域」啟用 `workers.dev`。
   - 喺焦麵包 `⚙ 設定` 填入 **Gemini API Key** 同 **自訂中轉網址 Base URL**（唔好加 `/health` 或尾斜線 `/`）即可永久免 VPN 使用！
2. **🇭🇰 香港免 VPN 直連（完全唔想設 Cloudflare）**：
   - 喺焦麵包 `⚙ 設定` 切換去 **「🇭🇰 香港免 VPN」** 分頁，一鍵套用 **OpenRouter (Gemini)**、**DeepSeek**、**Groq 免費** 或本機 **Ollama**。
3. **本機代理 Proxy**：
   - 如電腦本身有開代理，可於設定頁填 `http://127.0.0.1:7890` 等，僅限本程式走代理。

---

## 📄 開源授權與聲明
- 本專案程式碼採用 **[MIT License](LICENSE)** 開源，歡迎 Fork、修改、Star 與提交 PR。
- 內置範例角色為非商業同人練習用途，角色原著作權歸原作者／版權方所有；如作任何公開發佈或二次創作，建議自行替換 `assets/sprites/` 內的原創圖檔並遵守相關版權規範。
