import {test} from 'node:test'
import assert from 'node:assert/strict'
import {handle} from '../supabase/functions/nmbc-accounts/handler.js'
const env={site:'https://school.example/cloud/',url:'https://project.example',anon:'public',key:'service'}
const id='f1f37f32-40d9-4dab-829a-39d39294f70a'
function user(role){
  return {id,email_confirmed_at:'2026',email:'school@example.org',
    app_metadata:{nmbc:{role,active:true,code:'STD-123'}},user_metadata:{role:'admin'}}
}
async function simulate(actor,target,action='reset'){
  const calls=[]
  const req=new Request('https://edge.example',{method:'POST',headers:{origin:'https://school.example',authorization:'Bearer token'},
    body:JSON.stringify({action,id,email:'wrong@example.org',role:'admin'})})
  const result=await handle(req,env,async (url,options)=>{
    calls.push({url,options})
    if(url.endsWith('/user'))return Response.json(actor)
    if(url.includes('/admin/users?'))return Response.json({users:[target,user('admin')]})
    if(url.endsWith(id))return Response.json(target)
    assert.equal(url,env.url+'/auth/v1/recover?redirect_to='+encodeURIComponent(env.site))
    assert.deepEqual(JSON.parse(options.body),{email:target.email})
    assert.equal(options.headers.apikey,env.anon)
    return Response.json({})
  })
  return {result,calls}
}
test('Only a verified admin can send to a registered teacher or student',async()=>{
  for(const role of ['student','teacher']){
    const {result,calls}=await simulate(user('admin'),user(role))
    assert.equal(result.status,200)
    assert.equal(calls.length,3)
    assert.deepEqual(await result.json(),{})
    for(const action of ['list','reset']){
      const denied=await simulate(user(role),user('teacher'),action)
      assert.equal(denied.result.status,403)
      assert.equal(denied.calls.length,1)
    }
  }
})
test('Reject admin targets, unconfirmed or unassigned accounts',async()=>{
  for(const target of [user('admin'),{...user('student'),email_confirmed_at:null},{...user('teacher'),app_metadata:{}}]){
    assert.equal((await simulate(user('admin'),target)).result.status,403)
  }
})
test('Only roster fields leave the function',async()=>{
  const {result}=await simulate(user('admin'),user('teacher'),'list')
  const {accounts}=await result.json()
  assert.equal(accounts.length,1)
  assert(!accounts[0].app_metadata)
})
