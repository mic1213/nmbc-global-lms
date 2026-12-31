import React, {useState, useEffect, useRef} from 'react';
import {createRoot} from 'react-dom/client';
import {apiFetch} from '../utils/api.js';
import './accountEditor.css';

export const statuses = {active:'啟用中', suspended:'已停權', on_leave:'休學', graduated:'已畢業'};
const roles = {teacher:'教師', admin:'管理員', student:'學員'};

// The dialog owns the credentials for this request only. No credential cache.
function Confirmation({summary, submit, cancel}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return <form autoComplete="off" onSubmit={async e=>{
    e.preventDefault();
    if (busy) return;
    const form=e.currentTarget;
    const identifier=form.elements.identifier.value.trim();
    const password=form.elements.proof.value;
    form.elements.proof.value='';
    setBusy(true);
    try { await submit({identifier,password}); }
    catch (err) { setError(err.message); setBusy(false); }
  }}>
    <h2 id="confirm-title">驗證管理員身分</h2>
    <p>{summary}</p>
    <p>請輸入目前登入後台的管理員帳密。</p>
    {error && <p role="alert" className="alert-crimson">{error}</p>}
    <label>管理員帳號或 Email<input className="input" name="identifier" autoCapitalize="none" autoComplete="off" required /></label>
    <label>管理員密碼<input className="input" type="password" name="proof" autoComplete="off" required /></label>
    <footer><button type="button" className="btn btn-secondary" disabled={busy} onClick={cancel}>取消</button>
      <button className="btn btn-primary" disabled={busy}>{busy?'驗證中…':'驗證並確認'}</button></footer>
  </form>;
}

export function adminWrite(summary, url, options) {
  return new Promise((resolve,reject)=>{
    const popup=document.createElement('dialog');
    popup.className='account-dialog proof-dialog';
    popup.setAttribute('aria-labelledby','confirm-title');
    document.body.appendChild(popup);
    const root=createRoot(popup);
    let pending=false;
    function close(){popup.close(); root.unmount(); popup.remove();}
    function cancel(){
      if (pending) return;
      close();
      reject(Object.assign(new Error('已取消'),{cancelled:true}));
    }
    popup.oncancel=e=>{e.preventDefault();cancel();};
    async function submit(adminConfirmation){
      if (pending) return;
      pending=true;
      try {
        const response=await apiFetch(url,{...options,body:{...options.body,adminConfirmation}});
        close(); resolve(response);
      } catch(err) {
        pending=false;
        if (err.status===403 || err.status===429) throw err;
        close(); reject(err);
      }
    }
    root.render(<Confirmation summary={summary} cancel={cancel} submit={submit}/>);
    popup.showModal();
  });
}

export default function AccountEditor({account,levels,self,done,cancel}) {
  const [data,setData]=useState(account);
  const [error,setError]=useState('');
  const dialog=useRef(null);
  useEffect(()=>{
    const el=dialog.current;
    el.showModal();
    return ()=>el.close();
  },[]);
  const labels={};
  function field(key,label,options={},choices){
    labels[key]=label;
    const props={name:key,value:data[key]??'',onChange:e=>setData({...data,[key]:e.target.value,...(key==='role' && e.target.value!=='student' && !['active','suspended'].includes(data.status)?{status:'suspended'}:{})}),...options};
    return <label>{label}{choices?<select className="select" {...props}>
      {Object.entries(choices).map(([v,name])=><option key={v} value={v}>{name}</option>)}
    </select>:<input {...props} className="input"/>}</label>;
  }
  async function save(e){
    e.preventDefault();
    setError('');
    const changed=Object.keys(labels).filter(k=>String(data[k]??'')!==String(account[k]??''));
    if (!changed.length) return setError('尚未變更任何欄位。');
    const patch=Object.fromEntries(changed.map(k=>[k,data[k]]));
    const changes=changed.map(k=>k==='role'?roles[account.role]+' → '+roles[data.role]:
      k==='status'?statuses[account.status]+' → '+statuses[data.status]:labels[k]);
    try {
      await adminWrite('修改 '+account.full_name+'（'+account.student_code+'）的'+changes.join('、'),
        '/api/admin/accounts/'+account.id,{method:'PATCH',body:patch});
      done();
    } catch(err){if(!err.cancelled) setError(err.message);}
  }
  return <dialog className="account-dialog" ref={dialog} onCancel={cancel} aria-labelledby="edit-title">
    <form onSubmit={save}>
      <h2 id="edit-title">編輯帳號 · {account.student_code}</h2>
      <div className="account-grid">
        {field('full_name','姓名',{required:true})}
        {field('student_code','登入帳號／學號',{required:true,autoCapitalize:'none'})}
        {field('email','登入 Email',{type:'email',required:data.role!=='student'||!!account.email})}
        {field('role','角色',{disabled:self},roles)}
        {field('status','狀態',{disabled:self},data.role==='student'?statuses:{active:'啟用中',suspended:'已停權'})}
        {field('preferred_lang','介面語言',{}, {'zh-TW':'繁體中文','zh-CN':'简体中文',en:'English'})}
        {field('country_code','國別（兩碼）',{required:true,pattern:'[a-zA-Z]{2}',placeholder:'TW'})}
        {field('timezone','時區',{required:true,placeholder:'Asia/Taipei'})}
        {field('notes','職稱／備註')}
      </div>
      {data.role==='student' && <><h3>學籍與學分</h3><div className="account-grid">
        {field('academic_level_id','學籍身分',{required:true},{'':'請選擇',...Object.fromEntries(levels.map(l=>[l.id,l.name_zh_tw]))})}
        {field('custom_required_credits','個別畢業學分',{type:'number',step:'any',min:0,placeholder:'留空沿用學制'})}
        {field('credit_adjustment','學分調整',{type:'number',step:'any'})}
        {field('credit_adjustment_note','調整原因')}
      </div></>}
      {data.role==='admin' && account.role!=='admin' && <p role="alert" className="alert-crimson">此帳號將取得完整教務管理權限。</p>}
      <p>{self?'本人角色與狀態已鎖定。 ':''}變更登入帳號、Email、角色或狀態後，其他登入工作階段會失效。</p>
      {error && <div role="alert" className="alert-crimson">{error}</div>}
      <footer><button type="button" className="btn btn-secondary" onClick={cancel}>取消</button>
        <button className="btn btn-primary">下一步：驗證身分</button></footer>
    </form>
  </dialog>;
}
