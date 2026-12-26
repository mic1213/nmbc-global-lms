# NMBC 職場聖經學院 Global LMS — 方案一正式上線部署指南

> **方案一架構特色**：自訂專屬網域 ＋ 免費自動 HTTPS ＋ 入門 VPS（約 US\$5～7/月，內含 1～2TB 免費流量）＋ Google Drive 共用雲端硬碟私有讀取 ＋ AES-128 防下載加密分段播放 ＋ 暫停自動停錶與學分計算。

---

## 第一步：註冊專屬網域（約 NT\$320～480／年）

推薦使用不亂漲續約價的網域商：
- **Cloudflare Registrar**（https://dash.cloudflare.com → Domain Registration，純批發成本價）
- **Porkbun**（https://porkbun.com）或 **Namecheap**（https://www.namecheap.com）

建議註冊好記的網域，例如 `nmbc-academy.org`（之後可用子網域 `lms.nmbc-academy.org` 或直接用主網域）。

---

## 第二步：租用一台入門 VPS 主機（約 US\$5～7／月）

因為中國大陸學員將採翻牆方式連線，**不需要花高價買中國專線**，選任意穩定且**內含 1TB+ 月流量**的入門主機即可：

| 推薦廠商 | 建議規格 | 建議機房 | 預估月費 | 內含流量 |
| :--- | :--- | :--- | :--- | :--- |
| **Hetzner Cloud**（CP值最高） | CX22（2 vCPU / 4GB RAM / 40GB SSD） | 新加坡 / 德國 / 美國 | 約 **US\$4.5～6／月** | **1 TB ～ 20 TB** |
| **Vultr** | Regular 2GB RAM / 55GB SSD | 東京 / 新加坡 / 洛杉磯 | 約 **US\$10／月**（1GB 版 \$5） | **2 TB** |
| **DigitalOcean / Linode** | 2GB RAM / 50GB SSD | 新加坡 / 東京 / 美國西岸 | 約 **US\$12／月**（1GB 版 \$5～6） | **2 TB** |

> 💡 **選配建議**：因為要幫影片做一次性的 FFmpeg AES-128 加密轉檔，建議選擇 **2GB RAM 以上**、作業系統選 **Ubuntu 24.04 LTS**，會最順暢穩定。

### 設定 DNS 指向主機
租好 VPS 後，你會拿到一組公開 IPv4 位址（例如 `203.0.113.10`）：
1. 登入你的網域商 DNS 管理頁面。
2. 新增一筆 **A 紀錄**：
   - **Type**：`A`
   - **Name**：`lms`（對應網址 `lms.你的網域.org`，若直接用主網域則填 `@`）
   - **IPv4 address**：填入剛剛拿到的 VPS IP
   - **Proxy status**：若用 Cloudflare DNS，初期建議先設 **DNS Only（灰雲）** 讓 Caddy 自動領取 SSL 憑證（成功後可視需求開啟橘雲）。

---

## 第三步：一行指令全自動部署（含免費 HTTPS）

透過 SSH 登入你的 Ubuntu VPS 後，貼上以下指令並按 Enter：

```bash
curl -fsSL https://raw.githubusercontent.com/mic1213/nmbc-global-lms/main/deploy/setup-vps.sh | sudo bash
```

腳本會自動完成 5 件事：
1. 安裝 Docker 與 Docker Compose
2. 下載 `mic1213/nmbc-global-lms` 專案
3. 詢問你的專屬網域（例如 `lms.你的網域.org`），並自動產生高強度隨機安全金鑰寫入 `.env`
4. 開放 80 / 443 埠
5. 建置 LMS 容器（內建 Node 22 + FFmpeg）並啟動 **Caddy 自動申請與續約免費 Let's Encrypt HTTPS 憑證**

等待約 2 分鐘建置完成後，打開瀏覽器進入 `https://lms.你的網域.org` 即可看到正式系統！

> ⚠️ **上線後第一件事**：先用預設管理員帳號 `admin@meridian-lms.edu` / `admin123` 登入，立刻點擊右上角 **「🔑 改密碼」** 更換為高強度密碼！

---

## 第四步：免費建立 Google Drive Service Account（串接私人影片）

所有課程影片繼續存放在你們的 **Google 共用雲端硬碟（NMBC職場聖經學院）**，**不需要公開分享**，只需授權給你的 LMS 後端讀取：

1. 前往 **Google Cloud Console**（https://console.cloud.google.com），建立一個免費專案（例如 `nmbc-global-lms`）。
2. 在左側選單前往 **「API 和服務 → 程式庫」**，搜尋 **Google Drive API** 並點擊 **「啟用」**（免費）。
3. 前往 **「IAM 與管理 → 服務帳戶」** → 點擊 **「建立服務帳戶」**：
   - 名稱填 `nmbc-lms-video-reader` → 建立並完成。
4. 點進剛剛建好的服務帳戶：
   - 複製它的 **電子郵件地址**（長得像 `nmbc-lms-video-reader@nmbc-global-lms.iam.gserviceaccount.com`）。
   - 切換到 **「金鑰」** 分頁 → **「新增金鑰 → 建立新金鑰 → JSON」**，下載一份 `.json` 檔案。
5. 打開你們的 **Google 雲端硬碟 → 共用雲端硬碟 →「NMBC職場聖經學院」**：
   - 點擊「管理成員」→ 把剛剛複製的服務帳戶 Email 加入，權限設為 **「檢視者（Viewer）」** 即可！
6. 回到你們的 LMS 網站（`https://lms.你的網域.org`）：
   - 登入 **🛡️ 管理員後台** → 找到 **「Google Drive 串接設定」**。
   - 用記事本打開剛下載的 `.json` 檔，全選貼上並儲存！
   - 系統已支援 **Google 共用雲端硬碟（`supportsAllDrives=true`）**，儲存後即可直接讀取 `COR-101` 的 3 支哥林多前書真實影片，並點擊 **「一鍵加密轉檔（AES-128 HLS）」** 立即開播！

---

## 第五步：日常更新與免費備份指令

### 更新到最新程式碼
當未來有新功能推送到 GitHub 時，登入 VPS 執行：
```bash
cd /opt/nmbc-global-lms && git pull && sudo docker compose up -d --build
```
> 所有資料庫、已轉檔加密影片與學員作業檔案都存放在獨立的 Docker Persistent Volume（`lms_data` → `/data`），**更新與重建完全不會遺失資料**！

### 備份資料庫與作業檔案
```bash
sudo docker run --rm -v nmbc-global-lms_lms_data:/data -v $(pwd):/backup alpine \
  tar czf /backup/nmbc-lms-backup-$(date +%F).tar.gz /data/db /data/uploads
```
