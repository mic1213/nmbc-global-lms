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
  state.emailOpen=true
  const role=state.loginTab
  const email=form.querySelector('#loginIdIn').value.trim()
  const password=form.querySelector('#loginPwIn').value
  form.querySelector('button').disabled=true
  form.querySelector('#loginPwIn').value=''
  try{
    const auth=await call('/auth/v1/token?grant_type=password',{email,password})
    if(form.isConnected)await enter(auth,role)
  }catch(e){
    session=null;me=null;roster=[];state.loggedIn=false
    state.loginError=e.message==='role'?'請選擇正確的登入身分。':'登入未完成，請確認 Email、密碼及學院帳號狀態。'
    render()
  }
}
async function enter(auth,role){
    const person=profile(await call('/functions/v1/nmbc-accounts',{action:'me'},auth.access_token))
    if(role && person.role!==role)throw Error('role')
    role=person.role
    session={access_token:auth.access_token}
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
}
async function googleLogin(){
  const button=document.getElementById('googleLogin')
  button.disabled=true
  try{
    const settings=await call('/auth/v1/settings',undefined,null,'GET')
    if(!settings.external?.google)throw Error()
    const encode=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')
    const verifier=encode(crypto.getRandomValues(new Uint8Array(48)))
    const challenge=encode(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier)))
    sessionStorage.setItem('nmbc_pkce',verifier)
    const query=new URLSearchParams({provider:'google',redirect_to:location.origin+location.pathname,
      code_challenge:challenge,code_challenge_method:'s256',prompt:'select_account'})
    location.assign(host+'/auth/v1/authorize?'+query)
  }catch{
    state.loginError='Google 登入尚未啟用或連線失敗，請聯絡教務處。'
    render()
  }
}
function directory(){
  return `<section class="card card-pad"><h2>雲端帳號管理</h2><p>確認本人身分後，只能寄至已驗證的帳號信箱。</p>
  <form id="allowAccount" class="flex-gap" style="margin:18px 0">
  <select class="input" name="role" aria-label="角色"><option value="student">學員</option><option value="teacher">教師</option></select>
  <input class="input" name="name" required maxlength="80" placeholder="姓名">
  <input class="input" name="email" type="email" required placeholder="本人用來登入 Google 的 Email">
  <input class="input" name="code" required placeholder="唯一編號，例如 STD-2026-001 或 TCH-2026-001">
  <select class="input" name="track" aria-label="學制"><option value="AUD">旁聽或教師</option><option value="BACH">學士</option><option value="MAST">碩士</option></select>
  <button class="btn btn-primary">加入 Google 登入名單（不寄信）</button></form>
  <div role="status" id="mailStatus"></div>
  ${roster.map(p=>`<div class="flex-between" style="padding:16px 0;border-bottom:1px solid #ddd;overflow-wrap:anywhere"><div><strong>${p.role==='student'?'學員':'教師'} · ${p.name}</strong><br>${p.code}　${p.email}</div>
  ${!p.id?'等待首次登入':p.emailLogin?`<button class="btn btn-primary" data-mail="${p.id}">寄送密碼重設信</button>`:'Google 登入，請由 Google 復原'}</div>`).join('')||'目前沒有已啟用的學員或教師。'}</section>`
}
document.addEventListener('submit',async event=>{
  if(event.target.id!=='allowAccount')return
  event.preventDefault()
  const entry=Object.fromEntries(new FormData(event.target))
  const button=event.target.querySelector('button')
  if(!confirm('允許 '+entry.email+' 以'+(entry.role==='teacher'?'教師':'學員')+'身分登入？'))return
  button.disabled=true
  try{
    const row=await call('/functions/v1/nmbc-accounts',{action:'allow',entry},session.access_token)
    roster.push(profile(row))
    state.students=roster.filter(p=>p.role==="student")
    render()
  }catch(e){
    button.disabled=false
    document.querySelector('#mailStatus').textContent=e.message==='409'?'信箱或編號已使用。':'新增失敗，請核對編號與信箱。'
  }
})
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
async function boot(){
  const query=new URLSearchParams(location.search)
  if(query.has('code')||query.has('error')){
    history.replaceState(null,'',location.pathname)
    try{
      const verifier=sessionStorage.getItem('nmbc_pkce')
      sessionStorage.removeItem('nmbc_pkce')
      if(!verifier||!query.has('code'))throw Error()
      const auth=await call('/auth/v1/token?grant_type=pkce',{auth_code:query.get('code'),code_verifier:verifier})
      await enter(auth)
    }catch{
      session=null;me=null;roster=[];state.loggedIn=false
      state.loginError='Google 登入未完成。請確認使用已列入學院名單的帳號，並在原分頁重試。'
      render()
    }
    return
  }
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
