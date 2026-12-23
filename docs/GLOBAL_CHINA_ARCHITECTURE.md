# 經緯國際線上學院（Meridian Global LMS）全球與中國大陸部署與影片遷移架構指南

本文件針對「目前課程影片存放於 Google Drive，學員分佈於台灣、美國、加拿大、杜拜、英國、日本，且未來將擴展至中國大陸」的營運情境，提供分階段落地架構、合規考量與無痛遷移路徑。

---

## 一、核心痛點分析：為何不能只依賴 Google Drive？

1. **中國大陸網路封鎖（GFW）**
   - `drive.google.com`、`googleapis.com`、`fonts.googleapis.com` 在中國大陸無法直接連線，中國學生打開頁面會無限載入或影片全黑。
2. **原生嵌入（`iframe`）無法精準防快轉與追蹤秒數**
   - Google Drive Preview `iframe` 屬於跨域隔離容器，瀏覽器無法讀取 `currentTime`、`seeking` 等事件。
   - 本系統已實作**雙模式解法**：
     - **`gdrive_api`（建議）**：由後端透過 Google Drive API + HTTP `206 Partial Content` Range 代理串流進 HTML5 `<video>`，可實現**防快轉、區間覆蓋去重、5 秒心跳回傳**。
     - **`gdrive_embed`**：免設定金鑰快速上線，搭配「專注學習計時器」紀錄有效學習時數。
3. **Google Drive 單檔流量配額限制（Quota Exceeded）**
   - 當超過數十位學生同時觀看同一支影片時，Google Drive 會暫時封鎖該檔案下載／串流長達 24 小時。

---

## 二、分階段全球與中國連線架構

```mermaid
flowchart TD
    StudentGlobal["海外學生（台灣/美加/杜拜/英國/日本）"] --> GeoDNS["全球智慧 DNS (Cloudflare / Alibaba DNS)"]
    StudentCN["中國大陸學生（上海/北京/深圳）"] --> GeoDNS

    GeoDNS -->|海外路線| EdgeGlobal["海外應用節點 (新加坡 / 東京 / 美西)"]
    GeoDNS -->|中國優化路線| EdgeCN["中國可達節點 (香港 CN2 GIA / 阿里雲中國區)"]

    EdgeGlobal --> AppDB[("PostgreSQL 主資料庫 + 讀副本")]
    EdgeCN --> AppDB

    EdgeGlobal -->|初期| GDrive["Google Drive API 代理串流"]
    EdgeGlobal -->|成長期| R2["Cloudflare R2 + Bunny/Cloudflare Stream (HLS)"]
    EdgeCN -->|成長期| AliVOD["阿里雲 VOD / 騰訊雲點播 (中國加速 CDN)"]

    GDrive -.->|"背景自動同步轉碼 (rclone + FFmpeg HLS)"| R2
    GDrive -.->|"背景自動同步轉碼 (rclone + FFmpeg HLS)"| AliVOD
```

---

## 三、本系統已內建的「中國與全球友善」設計

1. **零 Google 前端阻擋依賴**
   - 不載入 `fonts.googleapis.com`（全面採用本機高雅中英字體堆疊，在中國大陸秒開）。
   - 不使用 Google reCAPTCHA、不強制 Google OAuth 登入（採用教務處統一配發的學號／Email + JWT 認證）。
2. **多語系與全球時區自動換算**
   - 即時切換繁體中文 / 簡體中文 / English。
   - 資料庫全面以 UTC ISO 格式儲存時間，前端依據學生個人檔案的 IANA 時區（如 `Asia/Taipei`、`America/New_York`、`Asia/Dubai`、`Europe/London`、`Asia/Tokyo`、`Asia/Shanghai`）自動換算作業截止日與核發時間。
3. **抽象化影片來源層（`video_source_type`）**
   - 每個單元支援 `gdrive_api`、`gdrive_embed`、`direct_url`（可直接填入未來阿里雲 VOD／Cloudflare R2 的 MP4/HLS 網址）。

---

## 四、未來開放中國大陸學生的 3 步驟遷移計畫

### Step 1：網站主機與網域佈局
- **無中國 ICP 備案（最快上線，1 週內）**：
  - 將 LMS 後端與前端部署於**阿里雲香港（CN2 GIA 精品網路）**或**騰訊雲香港**，中國大陸延遲約 35–65ms，海外連線亦流暢，不需申請中國 ICP 備案。
- **長期大規模營運（中國學員 > 500 人）**：
  - 申請獨立中國區子網域（如 `cn.your-academy.com`）與 ICP 備案，將前端靜態檔案與影片 CDN 放於中國境內節點。

### Step 2：Google Drive → 全球／中國雙雲自動同步管線
老師依然維持習慣「把課堂影片上傳到 Google Drive 指定資料夾」，由排程 Worker 自動完成：
1. 使用 `rclone` 監聽 Google Drive 課程資料夾新增影片。
2. 使用 `FFmpeg` 轉碼為自適應多畫質 HLS（720p / 1080p，支援 AES-128 加密防盜下載）。
3. 同時推送至：
   - **海外區**：Cloudflare R2（免流量費！）搭配 Cloudflare CDN / Bunny Stream。
   - **中國區**：阿里雲點播（ApsaraVideo VOD）或騰訊雲點播（VOD）。
4. 系統依學生 `country_code === 'CN'`（或請求來源 IP GeoIP）自動回傳對應 CDN 的簽名播放網址（Signed URL，效期 2 小時防外流）。

### Step 3：資料庫平滑升級
- 目前開發／初期版本使用 Node.js 內建 SQLite（WAL 模式，可輕鬆支撐數百名同時在線學員與每日數萬筆心跳紀錄）。
- 未來學員突破千人或需多區域水平擴展時，可將 `server/db.js` 遷移至 **PostgreSQL**（如阿里雲 RDS / AWS RDS / Supabase），並以 Redis 快取每 5 秒的影片心跳，每 30 秒批次寫入資料庫，降低 DB IOPS。

---

## 五、防作弊與學分認定安全機制總覽

| 機制 | 實作方式 | 位置 |
|---|---|---|
| 防快轉（Anti-Skip） | 前端即時攔截拖曳超過 `maxReachedPosition + 2s` 並彈回；允許自由倒轉複習 | `client/src/components/VideoPlayer.jsx` |
| 區間覆蓋去重 | 伺服器合併重疊的 `[start, end]` 觀看區間，重複看前 10 秒不會灌水百分比 | `server/creditEngine.js` (`mergeSegments`) |
| 伺服器時間校驗 | 驗證回報觀看長度不得超過「實際經過時間 × 播放倍速 + 寬容值」，防竄改封包 | `server/routes/progress.js` |
| 播放倍速上限 | 限制最高 `1.5x`，防止 16x 腳本刷時數 | `client/src/components/VideoPlayer.jsx` |
| 閱讀專注計時 | 監聽 `document.visibilitychange`，切換分頁時自動暫停累計閱讀時數 | `client/src/components/ReadingPanel.jsx` |
| 自動學分審核 | 影片觀看 ≥ 課程門檻（預設 80%）且作業狀態為 `APPROVED` 時，雙向自動觸發核發 | `server/creditEngine.js` (`evaluateCourseCredit`) |
