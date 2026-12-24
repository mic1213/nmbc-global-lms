import { readFileSync,writeFileSync,mkdirSync } from 'node:fs'
import { Script } from 'node:vm'
const {SUPABASE_URL:url,SUPABASE_PUBLISHABLE_KEY:key}=process.env
if(!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url)||!/^sb_publishable_[\w-]{15,}$/.test(key))
  throw Error('Set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY. Never use a secret key.')
let html=readFileSync('docs/preview/index.html','utf8')
function replace(start,end,body=''){
  const i=html.indexOf(start),j=html.indexOf(end,i+start.length)
  if(i===-1||j===-1)throw Error('Preview template changed: '+start)
  html=html.slice(0,i)+body+html.slice(j)
}
replace('staffAccounts: [','// 1. 學籍','staffAccounts: [],\n      ')
replace('students: [','// 國度生命力','students: [],\n      ')
replace('enrollments: [','\n    };','enrollments: [], lessonProgress: {}, courseState: {},')
replace('// Local demo only','const layoutKey=',readFileSync('cloud/runtime.js','utf8')
  .replace('CLOUD_ORIGIN',url).replace('PUBLIC_KEY',key)+'\n')
replace('const quickList =','return `')
replace('<p style="font-size:13px;margin-bottom:12px">本機示範','<form id="loginForm"',
  '<p>忘記密碼？請聯絡教務處寄送重設信至已驗證的 Email。</p>')
replace('<label class="form-label" for="loginIdIn">','</div>',
  '<label class="form-label" for="loginIdIn">Email</label><input class="input" id="loginIdIn" type="email" required autocomplete="username">')
replace('</form>\n\n              <div style="margin-top:22px','</main>','</form></div>')
replace('<button id="openPwBtn"','<button id="logoutBtn"')
replace("${state.adminTab === 'login_settings' ? (() => {",'\n      `;\n    }\n\n    function renderModals',
  "${state.adminTab === 'login_settings' ? directory() : ''}</div>")
replace('if (state.pwModal) {','return html;')
replace('const first = getAllAccounts()', 'return;\n      }\n\n      root.innerHTML',`
          render();
        }));
        document.getElementById('loginForm').onsubmit=login;
        `)
replace("document.getElementById('openPwBtn')","document.querySelectorAll('[data-lang]')",
  "document.getElementById('logoutBtn').onclick=logout;\n      ")
replace("document.getElementById('saveLoginSettingsBtn')",'// Modal close handlers')
html=html.replace('migrate().catch(authError);','boot();')
  .replace("loginInputId: 'STD-2026-001'","loginInputId: ''")
  .replaceAll('nmbc_ui_preview_','nmbc_cloud_')
  .replaceAll('線上預覽','雲端登入')
  .replace('<head>','<head><meta name="referrer" content="no-referrer">')
  .replace('${renderNavbar()}', '${renderNavbar()}<div class="container" style="padding-top:10px">雲端帳號已驗證。課程、選課與成績仍為本機示範資料。</div>')
if(/admin123|student123|teacher123|data-qlogin=|demoAccounts|secretRecord|persistAuthStore/.test(html))
  throw Error('Local authentication must not ship')
new Script(html.split('<script>')[1].split('</script>')[0])
mkdirSync('docs/cloud',{recursive:true})
writeFileSync('docs/cloud/index.html',html)
