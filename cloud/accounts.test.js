import {test} from 'node:test'
import assert from 'node:assert/strict'
import {handle} from '../supabase/functions/nmbc-accounts/handler.js'
const env={site:'https://school.example/cloud/',url:'https://project.example',anon:'public',key:'service'}
const id='f1f37f32-40d9-4dab-829a-39d39294f70a'
const email='admin@example.org'
const teacher={uid:id,email:'teacher@example.org',role:'teacher',email_login:true,active:true}
async function simulate({action='reset',role='admin',target=teacher,bound=true,verified=true,entry}={}){
  const calls=[]
  const req=new Request('https://edge.example',{method:'POST',headers:{origin:'https://school.example',authorization:'Bearer token'},
    body:JSON.stringify({action,id,entry,email:'wrong@example.org',role:'admin'})})
  const result=await handle(req,env,async (url,options)=>{
    calls.push({url,options})
    if(url.endsWith('/user'))return Response.json({email,email_confirmed_at:'today',id:'owner',user_metadata:{role:'admin'},
      identities:[{provider:'google',identity_data:{email,email_verified:verified}}]})
    if(url.includes('email=eq.'))return Response.json([{email,role,active:true,uid:bound||options.method==='PATCH'?'owner':null}])
    if(url.includes('nmbc_access'))return Response.json([target])
    if(url.endsWith(id))return Response.json({email_confirmed_at:'today',email:target.email,id,identities:[{provider:'email'}]})
    assert.equal(url,env.url+'/auth/v1/recover?redirect_to='+encodeURIComponent(env.site))
    assert.deepEqual(JSON.parse(options.body),{email:target.email})
    assert.equal(options.headers.apikey,env.anon)
    return Response.json({})
  })
  return {result,calls}
}
test('Only verified admins can request a reset for a registered password user',async()=>{
  for(const role of ['student','teacher']){
    const {result,calls}=await simulate({target:{...teacher,role}})
    assert.equal(result.status,200)
    assert.equal(calls.length,5)
    assert.deepEqual(await result.json(),{})
    for(const action of ['list','reset','allow']){
      const denied=await simulate({role,action})
      assert.equal(denied.result.status,403)
      assert.equal(denied.calls.length,2)
    }
  }
})
test('Reject privileged targets, Google-only resets and admin creation',async()=>{
  for(const target of [{...teacher,role:'admin'},{...teacher,email_login:false}]){
    assert.equal((await simulate({target})).result.status,403)
  }
  assert.equal((await simulate({action:'allow',entry:{role:'admin'}})).result.status,400)
})
test('First binding checks verified Google account and uses conditional update',async()=>{
  const {result,calls}=await simulate({action:'me',bound:false})
  assert.equal(result.status,200)
  assert.match(calls[2].url,/uid=is.null/)
  assert.equal(calls[2].options.method,'PATCH')
  assert.equal((await simulate({action:'me',verified:false,bound:false})).result.status,403)
})
