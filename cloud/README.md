# NMBC 雲端登入

入口 https://mic1213.github.io/nmbc-global-lms/cloud/ 。雲端版使用 Supabase Auth，原首頁和 preview 保留供展示。學籍、選課、作業與進度仍為本機示範，不能用來存放正式學籍或限制付費教材。請勿轉入示範密碼。存取權杖只留在記憶體，重新整理後要再次登入。

## Google 登入設定

- 在 Google Auth Platform 建立 Web application 類型的 OAuth client。啟用基本的 openid、email、profile，為校外 Google 帳號開放時使用 External。測試階段加入測試使用者。
- Authorized JavaScript origins 填 https://mic1213.github.io 。Authorized redirect URIs 填 https://kfcwmnzhbhevqiamszno.supabase.co/auth/v1/callback 。
- 在 Supabase Authentication 的 Google provider 啟用 Google 並輸入 Client ID、Client Secret。勿將機密寫入聊天、GitHub 或網頁。
- Supabase 的 URL Configuration 將 Site URL 與 Redirect URLs 設為 https://mic1213.github.io/nmbc-global-lms/cloud/ ，保留末尾斜線。Google 首次登入需要允許建立 Auth 身分。只有教務名單中已核准、通過 Google 信箱驗證的帳號可登入 LMS。建議關閉不用的 Email 供應商或公開的 Email 註冊，勿關閉 Google 首次登入。
- 管理員首次綁定由專案管理者在 nmbc_access 預留 email、role、name、code。學員和老師則由管理員在雲端帳號管理加入名單，不寄信。編號不得重複。首次登入後綁定 Auth UUID。停用時在表內改 active 為 false，並在 Auth 封鎖帳號。
- Google 帳號由 Google 復原，平台不接收 Google 密碼。若另需信箱密碼登入，先設定自訂 SMTP，再於 Supabase 邀請名單內的帳號。受邀者經由邀請連結設定密碼，首次登入後才開放寄送密碼重設信。預設寄件服務只適合組織成員測試。重設頁使用 Supabase 預設 ConfirmationURL，會清除回跳網址中的權杖。切勿轉寄密碼連結。建議將 Email OTP 效期設為 900 秒、最低密碼長度 12，停用郵件連結追蹤。

## 維護

使用 supabase/migrations 建立名單。僅 service_role 可讀寫名單。nmbc-accounts 函式會向 Auth 查驗每次的身分及受控名單，不採信 user_metadata。部署時使用 supabase functions deploy nmbc-accounts --no-verify-jwt，預設站址可透過 NMBC_SITE_URL 覆寫。

在儲存庫根目錄執行以下命令。只使用 sb_publishable_ 開頭的公開金鑰。更新 docs/preview 後要再次建置並驗證雲端版。

~~~sh
node cloud/accounts.test.js
SUPABASE_URL=https://PROJECT.supabase.co SUPABASE_PUBLISHABLE_KEY=sb_publishable_REPLACE_ME node cloud/build.mjs
~~~

測試時在兩個裝置以相同名單帳號登入，確認角色相同、非名單帳號被拒。Email 類別另測寄送至已驗證信箱，在另一裝置開信後更改密碼並重登。寄送要求獲接受不代表實際送達。
