const verifiedGoogle=(user,email)=>user.identities?.some(i=>
  i.provider==='google' && i.identity_data?.email_verified===true &&
  i.identity_data.email?.toLowerCase()===email)
function visible(row){
  const {name,email,role,track,code,uid}=row
  return {name,email,role,track,code,id:uid,emailLogin:row.email_login===true}
}
export async function handle(request, env, send=fetch){
  const headers={'Cache-Control':'no-store','Access-Control-Allow-Methods':'POST, OPTIONS',
    'Access-Control-Allow-Headers':'authorization, apikey, content-type'}
  const reply=(status,data={})=>Response.json(data,{status,headers})
  if(!env.url||!env.key||!env.anon||!env.site?.startsWith('https://'))return reply(503)
  const origin=new URL(env.site).origin
  if(request.headers.get('origin')!==origin)return reply(403)
  headers['Access-Control-Allow-Origin']=origin
  if(request.method==='OPTIONS')return reply(200)
  if(request.method!=='POST')return reply(405)
  const bearer=request.headers.get('authorization')
  if(!bearer?.startsWith('Bearer '))return reply(401)
  const base=env.url+'/auth/v1'
  const adminHeaders={apikey:env.key,Authorization:'Bearer '+env.key}
  async function roster(query,method='GET',data){
    const result=await send(env.url+'/rest/v1/nmbc_access?'+query,{
      method,headers:{...adminHeaders,'Content-Type':'application/json',Prefer:'return=representation'},
      body:JSON.stringify(data)
    })
    if(!result.ok)throw Error(String(result.status))
    return result.json()
  }
  try{
    const own=await send(base+'/user',{headers:{apikey:env.anon,Authorization:bearer}})
    if(!own.ok)return reply(401)
    const user=await own.json()
    if(!user.email_confirmed_at||!user.email||!user.id||Date.parse(user.banned_until)>Date.now())return reply(403)
    const email=user.email.toLowerCase()
    const query='active=eq.true&email=eq.'+encodeURIComponent(email)
    let [me]=await roster(query)
    if(!me||me.email!==email||!me.active)return reply(403)
    if(!me.uid){
      // First binding requires the verified Google identity, or a staff-issued Auth invitation.
      if(!verifiedGoogle(user,email)&&!user.invited_at)return reply(403)
      ;[me]=await roster(query+'&uid=is.null','PATCH',{uid:user.id,email_login:!!user.invited_at&&!!user.identities?.some(i=>i.provider==='email')})
    }
    if(!me||me.uid!==user.id||!me.active||(!me.email_login&&!verifiedGoogle(user,email)))return reply(403)
    const {action,id,entry}=await request.json()
    if(action==='me')return reply(200,visible(me))
    if(me.role!=='admin')return reply(403)
    if(action==='list'){
      const rows=await roster('role=in.(student,teacher)&active=eq.true&order=code')
      return reply(200,{accounts:rows.map(visible)})
    }
    if(action==='allow'){
      const {role,name,code,track,email:address}=entry||{}
      if(!['student','teacher'].includes(role)||!['BACH','MAST','AUD'].includes(track)
        ||typeof name!=='string'||!name.trim()||name.length>80||
        typeof address!=='string'||address.length>254||!/^[^\s@<>"&]+@[^\s@<>"&]+\.[^\s@<>"&]+$/.test(address)
        ||typeof code!=='string'||!code.startsWith(role==='student'?'STD-':'TCH-')||!/^[A-Z0-9-]{5,44}$/.test(code))return reply(400)
      const [created]=await roster('','POST',{role,email:address.toLowerCase(),code,name:name.trim(),track})
      return reply(200,visible(created))
    }
    if(action!=='reset'||typeof id!=='string'||!/^[a-f0-9-]{36}$/i.test(id))return reply(400)
    const [row]=await roster('active=eq.true&uid=eq.'+id)
    if(!row||!row.email_login||row.uid!==id||!['student','teacher'].includes(row.role))return reply(403)
    const target=await send(base+'/admin/users/'+id,{headers:adminHeaders})
    if(!target.ok)return reply(404)
    const account=await target.json()
    if(!account.email_confirmed_at||account.id!==id||account.email?.toLowerCase()!==row.email||
      Date.parse(account.banned_until)>Date.now()||!account.identities?.some(i=>i.provider==='email'))return reply(403)
    const result=await send(base+'/recover?redirect_to='+encodeURIComponent(env.site),{
      method:'POST',headers:{apikey:env.anon,'Content-Type':'application/json'},
      body:JSON.stringify({email:account.email})
    })
    return reply(result.ok?200:result.status===429?429:502)
  }catch(error){return reply(error.message==='409'?409:502)}
}
