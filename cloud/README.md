# NMBC 雲端登入

雲端版使用 Supabase Auth。學籍、選課、教材和進度仍沿用靜態預覽，不能用來存放真實學籍或限制付費教材。請勿將示範密碼轉入正式帳號。使用不同裝置時，以相同 Email 和密碼重新登入。登入權杖只留在當前分頁記憶體，重新整理需再登入。

## 啟用

1. 使用獨立 Supabase 專案。Authentication 的 URL Configuration 將 Site URL 設為 https://mic1213.github.io/nmbc-global-lms/cloud/ 並把同一個完整網址加入 Redirect URLs。保留末尾斜線，只允許受控網址。使用預設 ConfirmationURL 郵件範本，支援跨裝置的 recovery 和 invite 連結。建議將 Email OTP 有效期設為 900 秒，密碼長度至少 12 碼，關閉公開註冊和匿名登入。
2. 在 Authentication 的 SMTP Settings 設定已驗證網域的寄信帳號。預設郵件服務只可用於團隊測試。停用追蹤連結，設定發信限額。勿將 SMTP 密碼、service_role 或 secret key 放入 GitHub Pages、建置輸入或聊天。
3. 部署 supabase/functions/nmbc-accounts，函式會自行向 Auth 查驗每次請求。若採用新式非對稱簽章可使用 supabase functions deploy nmbc-accounts --no-verify-jwt。預設站址如上，可透過函式的 NMBC_SITE_URL 覆寫。伺服器端使用 Supabase 預設環境變數。
4. 在 Supabase Authentication 邀請本人。以受信任的專案管理者在 SQL Editor 按 Auth UUID 建立角色。逐一核對信箱和 UUID，確保代碼唯一。只有專案管理者可核發 admin，不可從 user_metadata 推斷權限。

~~~sql
update auth.users
set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) ||
  jsonb_build_object('nmbc',jsonb_build_object(
    'role','student','active',true,'code','STD-2026-010','name','範例學員','track','BACH'))
where id = '<AUTH-UUID>'::uuid and lower(email) = lower('<VERIFIED-EMAIL>');
~~~

角色可填 student、teacher、admin。代碼前綴為 STD-、TCH-、ADM-，學制為 BACH、MAST、AUD。停權時請在 Auth 封鎖帳號並設 active 為 false。已寄出的重設連結由 Supabase 驗證。請將任何已外洩的連結視為密碼處理。

5. 在儲存庫根目錄執行下列命令，只能使用 sb_publishable_ 開頭的公開金鑰。將產生的 docs/cloud/index.html 發布到 GitHub Pages，確認登入頁不含快速登入。
~~~sh
node --test cloud/accounts.test.js
SUPABASE_URL=https://PROJECT.supabase.co SUPABASE_PUBLISHABLE_KEY=sb_publishable_REPLACE_ME node cloud/build.mjs
~~~

6. 用專用測試信箱在 A 裝置登入管理員，選擇帳號並按「寄送密碼重設信」。在 B 裝置開信，核對自己的信箱後設定新密碼，在 A、B 兩端以新密碼登入。確認舊密碼與已使用的連結均失效。寄送要求獲接受不代表收件匣已收到信件。

重設頁在載入後會清除網址片段。不要轉寄含有存取權杖的完整網址，也不要在重設頁加入第三方追蹤。重設後全域登出會撤銷 refresh token，既有短效 access token 可能在到期前繼續有效。
