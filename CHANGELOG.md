# NMBC 更新日誌

本頁是 Codex、Gemini 和維護人員共用的查閱入口。先開啟以下兩份 GitHub 自動紀錄，再看人工摘要。提交到對應分支後，GitHub 自動記下時間、版本、說明和變更檔案。尚未推送的本機修改與主機上直接執行的操作不會出現在提交紀錄。

- [網站 main 最新提交](https://github.com/mic1213/nmbc-global-lms/commits/main/)
- [維運 ops/nmbc-backup 最新提交](https://github.com/mic1213/nmbc-global-lms/commits/ops/nmbc-backup/)

## 2026-12-30｜全站安全加固、課程說明編輯、三語系切換與介面優化

- 安全性加固：鎖定學員心跳不得覆寫 `lessons.duration_seconds`；限制 `embed_study` 計時僅適用 `gdrive_embed` 課程；保護 `/api/videos/demo/:filename` 須登入並將 `demo_local` 改走簽章串流；驗證教材 `external_url` 僅允許 `http://`／`https://`；作業上傳加入副檔名白名單與預覽頁 `CSP sandbox`；升級 `multer` 至 2.5.0；補齊 `X-Frame-Options`、`Permissions-Policy`、郵件標頭換行過濾與 SQL 參數化查詢。
- 教務與體驗：修復下架課程從學員 `/info` 成績單消失問題；後台「編輯課程資訊」與「建立新課程」新增可編輯之「課程說明（繁體／簡體／英文）」並顯示於課程大廳、我的課程與教室；教室講義空白時精簡顯示「無講義」；修改密碼新增再次確認欄位與顯示切換；帳號選單支援點外部自動關閉；作業表單新增選檔大小／格式即時檢查與提交後重設。
- 多語系與介面效能：補齊學員端（首頁、`/myclass`、`/course-hall`、`/info`、教室、選單、分頁標題）繁體／簡體／英文三語系切換；以 `React.lazy` 分包後台、教師系統與教室（首屏主程式由 1,103 kB 減至 323 kB）；修復手機版教室與後台橫向溢出並精簡全站多餘文案。
- 隔離環境已驗證：`npm run build`、`npm audit --omit=dev`（0 漏洞）、`npm run test:engine`、`server/test-export.mjs`、`server/test-auth.mjs`、`server/test-focus.mjs`、`server/test-covers.mjs`、`server/test-security.mjs`，以及 Playwright 三裝置視窗（1440 / 768 / 390px）全頁檢查與跨裝置續播驗證。未於實機 Safari 或正式主機部署驗證。

## 2026-12-30｜課程封面圖片、分類配色、頁面精簡與影片浮水印

- 後台課程編輯（`/staff-cms/courses`）與建立課程支援上傳自訂封面圖片（JPG／PNG／WebP／GIF，上限 5MB，檢核檔案檔頭、阻擋 SVG、存於 `LMS_STORAGE_DIR/uploads/covers` 並於替換或還原預設時清理舊檔），即時顯示於課程大廳與我的課程卡片。
- 學習首頁「我的課程」書背色塊改依課程分類對應固定色系，並與課程大廳分類標籤統一配色。
- 精簡 `/myclass` 與教室頁面文字，移除後台設定說明、防快轉技術標示與系統預填之雲端／串流說明文字；防快轉與單裝置等既有保護機制維持運作。
- 影片浮水印擴大覆蓋畫面正上方 10% 高度（含全螢幕模式），影片下方保護標示改為「僅供學院學生上課使用 請勿轉載」。
- 隔離環境已驗證：`npm run build`、`npm run test:engine`、`server/test-export.mjs`、`server/test-auth.mjs`、`server/test-focus.mjs`、`server/test-covers.mjs` 及 Playwright 無頭瀏覽器端對端驗證（封面圖片上傳與顯示、分類配色、頁面文案清除、浮水印 10% 高度與跨裝置續播）。未於實機 Safari 或正式主機部署驗證。

## 2026-12-30｜影片續播

- 內建播放器在暫停、頁面隱藏、切換單元及離開時補送播放位置，顯示最近成功同步的時間或失敗提示。未通過進度檢查的跳轉不改寫書籤。
- 一般影片及加密 HLS 支援從伺服器接續。Drive 預覽 iframe 僅計時。斷線、強制關閉與兩台裝置同時觀看可能影響最後紀錄。
- 隔離環境測試兩個 Chromium 工作階段以同一測試帳號登入，用一般 MP4 與 AES-128 HLS 測試接續。執行方式見 tests/resume-browser.py，需要 Node 22、已安裝的專案依賴、已建置的前端、Python Playwright、Chromium、FFmpeg，從專案根目錄執行。未測實機 Safari。

## 2026-12-30｜學習首頁及介面

- a331bf1　依學習紀錄接續課程與單元。達到 100% 後切換最新可修且未完成的單元，全部完成則複習。
- d2180a1　學員及教職員入口、響應式版面、語言及重試功能。後台可檢視磁碟空間。
- 維運　驗證資料庫、附件流程、影音與系統檔案備份。在隔離環境直接啟動還原核心。這項測試未涵蓋新機韌體及完整切換。

## 2026-12-29｜學籍與權限

- 7359994　分離學分查詢與核發，改善 CSV、登入狀態撤銷、附件及影片權限。
- 91c2ed0　新繳作業依學員及課程分類。

## 更新方式

每次提交都寫清楚修改目的。功能、資料處理與維運流程更動，請在同一批變更補上日期、變更、驗證和限制。發布後由操作者另記實際部署版本、驗收與回退依據。主分支提交時間不可當作上線時間。公開內容不得含學生資料、憑證、內部日誌、復原檔或任何私密資料。
