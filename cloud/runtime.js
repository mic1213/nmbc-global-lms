const host = 'CLOUD_ORIGIN'
const publicKey = 'PUBLIC_KEY'
let session, me, roster=[]
const escapeText=x=>String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
function getCurrentAccount(){return me}
async function call(path,body,token,method='POST'){
  const headers={apikey:publicKey,'Content-Type':'application/json'}
  if(token)headers.Authorization='Bearer '+token
  const res=await fetch(host+path,{method,headers,body:JSON.stringify(body),cache:'no-store',redirect:'error'})
  if(!res.ok)throw Error(String(res.status))
  return res.status===204?{}:res.json()
}
const accounts=(action,id)=>call('/functions/v1/nmbc-accounts',{action,id},session.access_token)
function profile(p){
  return {...p,name:escapeText(p.name),email:escapeText(p.email),country:'TW',tz:'Asia/Taipei',
    status:'active',customReqCredits:null,creditAdj:0}
}
async function login(event){
  event.preventDefault()
  const form=event.currentTarget
  const role=state.loginTab
  const email=form.querySelector('#loginIdIn').value.trim()
  const password=form.querySelector('#loginPwIn').value
  form.querySelector('button').disabled=true
  form.querySelector('#loginPwIn').value=''
  try{
    const auth=await call('/auth/v1/token?grant_type=password',{email,password})
    const person=profile(await call('/functions/v1/nmbc-accounts',{action:'me'},auth.access_token))
    if(person.role!==role || !form.isConnected)throw Error('role')
    session=auth
    me=person
    if(role==='admin')roster=(await accounts('list')).accounts.map(profile)
    state.students=role==='student'?[me]:roster.filter(p=>p.role==='student')
    state.staffAccounts=role==='student'?[]:[me,...roster.filter(p=>p.role==='teacher')]
    state.currentUserCode=me.code
    state.actor=role==='student'?me.code:role.toUpperCase()
    state.loggedIn=true
    state.view=role==='student'?'home':'dashboard'
    state.adminTab='login_settings'
    state.loginError=''
    setTimeout(()=>location.reload(),Math.min(86400,Number(auth.expires_in)||3600)*1000)
    render()
  }catch(e){
    session=null;me=null;roster=[];state.loggedIn=false
    state.loginError=e.message==='role'?'請選擇正確的登入身分。':'登入未完成，請確認 Email、密碼及學院帳號狀態。'
    render()
  }
}
function directory(){
  return `<section class="card card-pad"><h2>雲端帳號管理</h2><p>確認本人身分後，只能寄至已驗證的帳號信箱。</p>
  <div role="status" id="mailStatus"></div>
  ${roster.map(p=>`<div class="flex-between" style="padding:16px 0;border-bottom:1px solid #ddd;overflow-wrap:anywhere"><div><strong>${p.role==='student'?'學員':'教師'} · ${p.name}</strong><br>${p.code}　${p.email}</div>
  <button class="btn btn-primary" data-mail="${p.id}">寄送密碼重設信</button></div>`).join('')||'目前沒有已啟用的學員或教師。'}</section>`
}
document.addEventListener('click',async event=>{
  const button=event.target.closest('[data-mail]')
  if(!button||me?.role!=='admin')return
  const target=roster.find(p=>p.id===button.dataset.mail)
  if(!target||!confirm('寄送重設信至 '+target.email+'？'))return
  const msg=document.querySelector('#mailStatus')
  button.disabled=true
  msg.textContent='正在送出…'
  try{
    await accounts('reset',target.id)
    msg.textContent='寄信要求已受理，請本人查收信箱及垃圾郵件。'
  }catch(e){
    msg.textContent=e.message==='429'?'寄送次數超過限制，請稍後再試。':'寄送失敗，請確認雲端設定及登入狀態。'
    button.disabled=false
  }
})
async function logout(){
  try{await call('/auth/v1/logout?scope=local',{},session.access_token)}finally{location.reload()}
}
function boot(){
  const fragment=new URLSearchParams(location.hash.slice(1))
  if(location.hash)history.replaceState(null,'',location.pathname)
  const token=fragment.get('access_token')
  const type=fragment.get('type')
  if(!token||!['recovery','invite'].includes(type)){
    if(fragment.has('error')||type)state.loginError='連結無效或已過期，請聯絡教務處重新寄送。'
    return render()
  }
  const root=document.querySelector('#root')
  root.innerHTML=`<form class="card card-pad" style="margin:10vh auto;max-width:430px;display:grid;gap:16px">
  <h2>NMBC ｜ 設定個人密碼</h2><p id="account"></p>
  <label>新密碼（至少 12 個字元）<input class="input" type="password" autocomplete="new-password" minlength="12" required></label>
  <label>確認密碼<input class="input" type="password" autocomplete="new-password" required></label>
  <button disabled class="btn btn-primary">更新密碼</button><p role="status"></p><a href="./">返回登入頁</a></form>`
  const form=root.querySelector('form'), msg=form.querySelector('[role=status]')
  const button=form.querySelector('button')
  call('/auth/v1/user',undefined,token,'GET').then(user=>{
    form.querySelector('#account').textContent=user.email
    button.disabled=false
  }).catch(()=>msg.textContent='連結無效或已過期，請聯絡教務處。')
  form.onsubmit=async event=>{
    event.preventDefault()
    const [first,again]=form.querySelectorAll('input')
    if(first.value!==again.value){msg.textContent='兩次輸入不一致。';return}
    button.disabled=true
    try{
      await call('/auth/v1/user',{password:first.value},token,'PUT')
      form.reset()
      await call('/auth/v1/logout',{},token).catch(()=>{})
      state.loginError=''
      render()
      alert('密碼已更新，請使用新密碼登入。')
    }catch{button.disabled=false;msg.textContent='未能更新，請確認密碼規則或申請新的連結。'}
  }
}
