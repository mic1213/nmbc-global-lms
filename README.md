# NMBC 職場聖經學院 — Global LMS 全球線上修業與學分平台

[共用更新日誌與自動提交紀錄](CHANGELOG.md) · 修改前請先查閱。

面向台灣、美國、加拿大、杜拜、英國、日本及未來中國大陸學員打造的跨時區線上學習管理系統（LMS）。

## 線上互動預覽（GitHub Pages）
👉 **立即開啟預覽**：https://mic1213.github.io/nmbc-global-lms/

> 預覽版內建真實可播放測試影片（《2025_09 哥林多前書 (一)》3 個單元）、防快轉驗證、全螢幕動態學號浮水印、閱讀自動計時、作業繳交與教務後台批改自動核發學分；完整版（含 SQLite 資料庫、檔案上傳、Google Drive API 私人代理與 FFmpeg AES-128 加密 HLS 分片）可透過下方 Docker / Render 一鍵部署上線。

---

## 核心功能

- **教務統一學籍與學級管理**：不開放外部自行註冊；管理員可建置學生帳號、設定國家與 IANA 時區、調整學級（含歷史異動稽核紀錄）並匯出修業名冊 CSV。
- **影片防快轉與精準觀看追蹤**：支援區間覆蓋去重合併（`mergeSegments`）、首次觀看禁止拖曳跳轉、1.5x 倍速上限、每 5 秒心跳同步回傳。
- **閱讀時數自動紀錄**：課程文字教材搭配頁面焦點計時器，自動累計閱讀時數。
- **條件達標自動核發學分**：當「影片觀看達課程門檻（預設 80%）＋ 作業批改通過」雙條件達成，系統自動核發學分並更新成績單。
- **\$0 免費防下載與防側錄保護**：
  - 後端 `FFmpeg` 自動將私人 Google Drive 影片轉碼為 **AES-128 加密 HLS 分片（`.m3u8` + `.ts`）**，金鑰需驗證 15 分鐘短效簽名 Token。
  - 前端 **動態學員姓名＋學號浮水印**（每 10 秒自動移位，全螢幕模式亦持續覆蓋）＋ 停用右鍵。
  - **單一裝置登入防護**：同一學號在新裝置登入即撤銷舊裝置 Token 與 HLS 解密金鑰。
- **全球與中國大陸友善架構**：繁體中文／简体中文／English 即時切換、自動當地時區換算、零 Google Fonts CDN 前端阻擋依賴。詳見 [全球與中國連線部署架構手冊](docs/GLOBAL_CHINA_ARCHITECTURE.md)。

---

## 本機啟動方式

```bash
# 安裝前與後端依賴
npm install
npm --prefix client install

# 建置前端並啟動全端伺服器（預設 http://localhost:3000）
npm run build
npm start
```

### 內建測試帳號

| 角色 | 登入帳號（學號或 Email） | 密碼 |
|---|---|---|
| 教務管理員 | `admin@meridian-lms.edu` | `admin123` |
| 台灣學生（林佳穎） | `STD-2026-001` | `student123` |
| 美國學生（Emily Chen） | `STD-2026-002` | `student123` |
| 杜拜學生（Layla） | `STD-2026-004` | `student123` |
| 中國學生（张明远） | `STD-2026-007` | `student123` |

---

## 雲端正式部署（Docker / Render / Railway / 阿里雲香港）

專案已內建 [Dockerfile](Dockerfile)（預裝 Node.js 22 與 FFmpeg）及 [render.yaml](render.yaml)：
- **Render**：登入 Render → New Blueprint → 連接此 GitHub Repository 即可自動建置上線。
- **VPS / 阿里雲香港 CN2 GIA**：
  ```bash
  docker build -t nmbc-global-lms .
  docker run -d -p 3000:3000 -e JWT_SECRET="your-secret" -e PLAYBACK_SECRET="your-hls-secret" -v lms_data:/app/server/data nmbc-global-lms
  ```
