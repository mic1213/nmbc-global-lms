function profile(user) {
  // Only server-controlled app_metadata grants access. Ignore user_metadata.
  const m = user?.app_metadata?.nmbc
  if (!user?.email_confirmed_at || !user.email || !m || m.active !== true ||
      Date.parse(user.banned_until) > Date.now() ||
      !['teacher','student','admin'].includes(m.role) ||
      typeof m.code !== 'string' || !/^(STD|TCH|ADM)-[A-Z0-9-]{1,40}$/.test(m.code)) return null
  return {id:user.id, email:user.email, name:String(m.name || m.code), code:m.code,
    role:m.role, track:['BACH','MAST','AUD'].includes(m.track) ? m.track : 'AUD'}
}

export async function handle(request, env, send=fetch) {
  const headers = {'Cache-Control':'no-store','Access-Control-Allow-Methods':'POST, OPTIONS',
    'Access-Control-Allow-Headers':'authorization, apikey, content-type'}
  const reply = (status,data={})=>Response.json(data,{status,headers})
  if (!env.url || !env.key || !env.anon || !env.site?.startsWith('https://')) return reply(503)
  const origin = new URL(env.site).origin
  if (request.headers.get('origin') !== origin) return reply(403)
  headers['Access-Control-Allow-Origin']=origin
  if(request.method==='OPTIONS') return reply(200)
  if(request.method!=='POST') return reply(405)
  const bearer=request.headers.get('authorization')
  if(!bearer?.startsWith('Bearer ')) return reply(401)
  const base=env.url+'/auth/v1'
  const adminHeaders={apikey:env.key,Authorization:'Bearer '+env.key}
  try {
    const own=await send(base+'/user',{headers:{apikey:env.anon,Authorization:bearer}})
    if(!own.ok) return reply(401)
    const me=profile(await own.json())
    if(!me) return reply(403)
    const {action,id}=await request.json()
    if(action==='me') return reply(200,me)
    if(me.role!=='admin') return reply(403)
    if(action==='list'){
      const accounts=[]
      for(let page=1;;page++){
        const result=await send(base+'/admin/users?page='+page+'&per_page=100',{headers:adminHeaders})
        if(!result.ok) return reply(502)
        const {users}=await result.json()
        accounts.push(...users.map(profile).filter(p=>p && p.role!=='admin'))
        if(users.length<100) break
      }
      return reply(200,{accounts})
    }
    if(action!=='reset'||typeof id!=='string'||!/^[a-f0-9-]{36}$/i.test(id)) return reply(400)
    const target=await send(base+'/admin/users/'+id,{headers:adminHeaders})
    if(!target.ok) return reply(404)
    const account=profile(await target.json())
    if(!account || account.id!==id || !['student','teacher'].includes(account.role))return reply(403)
    const result=await send(base+'/recover?redirect_to='+encodeURIComponent(env.site),{
      method:'POST',headers:{apikey:env.anon,'Content-Type':'application/json'},
      body:JSON.stringify({email:account.email})
    })
    return reply(result.ok?200:result.status===429?429:502)
  } catch {return reply(502)}
}
