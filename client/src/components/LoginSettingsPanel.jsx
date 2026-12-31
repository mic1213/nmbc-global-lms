import AccountEditor, {adminWrite, statuses} from './AccountEditor.jsx';
import React, { useEffect, useState } from 'react';
import { Shield, KeyRound, UserPlus, CheckCircle2, Lock, Users } from 'lucide-react';
import { apiFetch } from '../utils/api.js';

export default function LoginSettingsPanel({user,levels,onRefresh}) {
  const [editing,setEditing]=useState(null);
  const [search,setSearch]=useState('');
  const [settings, setSettings] = useState({
    studentLoginEnabled: true,
    teacherLoginEnabled: true,
    studentSingleDevice: true,
    minPasswordLength: 12,
    sessionDays: 7,
    adminCanSwitchTeacher: true,
    loginBannerNote: '',
  });
  const [accounts, setAccounts] = useState([]);
  const [roleFilter, setRoleFilter] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);

  // Create staff/teacher/admin account form
  const [newAcc, setNewAcc] = useState({
    role: 'teacher',
    full_name: '',
    email: '',
    student_code: '',
    password: '',
    notes: '',
  });
  const [creating, setCreating] = useState(false);

  // Password reset modal state
  const [resetTarget, setResetTarget] = useState(null);
  const [resetPassword, setResetPassword] = useState('');

  const loadAll = async () => {
    try {
      const [sRes, aRes] = await Promise.all([
        apiFetch('/api/admin/login-settings'),
        apiFetch('/api/admin/accounts'),
      ]);
      if (sRes.settings) setSettings(sRes.settings);
      setAccounts(aRes.accounts || []);
    } catch (err) {
      if (!err.cancelled) setError(err.message);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    setSavingSettings(true);
    setError('');
    setNotice('');
    try {
      const res = await adminWrite('更新全平台登入規則', '/api/admin/login-settings', {
        method: 'PUT',
        body: settings,
      });
      setSettings(res.settings);
      setNotice('✅ 已儲存「學員／教師／管理員」三角色登入安全設定！');
    } catch (err) {
      if (!err.cancelled) setError(err.message);
    } finally {
      setSavingSettings(false);
    }
  };

  const handleCreateAccount = async (e) => {
    e.preventDefault();
    setCreating(true);
    setError('');
    setNotice('');
    try {
      const res = await adminWrite('建立'+({teacher:'教師',admin:'管理員',student:'學員'}[newAcc.role])+'帳號 · '+newAcc.email, '/api/admin/accounts', {
        method: 'POST',
        body: newAcc,
      });
      setNewAcc({ role: 'teacher', full_name: '', email: '', student_code: '', password: '', notes: '' });
      setNotice(`✅ 已新增帳號：${res.account.full_name}（${res.account.student_code} / ${res.account.email}）`);
      await loadAll();
      await onRefresh();
    } catch (err) {
      if (!err.cancelled) setError(err.message);
    } finally {
      setCreating(false);
    }
  };

  const handleToggleSuspend = async (acc) => {
    setError('');
    setNotice('');
    const nextStatus = acc.status === 'suspended' ? 'active' : 'suspended';
    try {
      await adminWrite((nextStatus==='suspended'?'停權':'恢復啟用')+' · '+acc.student_code, `/api/admin/accounts/${acc.id}`, {
        method: 'PATCH',
        body: { status: nextStatus },
      });
      setNotice(nextStatus === 'suspended' ? `⛔ 已停權帳號：${acc.full_name}` : `✅ 已恢復啟用帳號：${acc.full_name}`);
      await loadAll();
      await onRefresh();
    } catch (err) {
      if (!err.cancelled) setError(err.message);
    }
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    if (!resetTarget) return;
    setError('');
    setNotice('');
    try {
      await adminWrite('重設密碼 · '+resetTarget.student_code, `/api/admin/accounts/${resetTarget.id}/reset-password`, {
        method: 'POST',
        body: { new_password: resetPassword },
      });
      setNotice(`🔑 已重設「${resetTarget.full_name}」的登入密碼，該帳號舊裝置已自動登出。`);
      setResetTarget(null);
      setResetPassword('');
    } catch (err) {
      setResetPassword('');
      if (!err.cancelled) {setResetTarget(null);setError(err.message);}
    }
  };

  async function manage(acc,action) {
    const label={archive:'封存',restore:'解除封存',delete:'永久刪除'}[action];
    const msg=label+' · '+acc.full_name+'（'+acc.student_code+'）';
    if(action==='delete'&&!window.confirm(msg+'？刪除後無法復原。')) return;
    try {
      await adminWrite(msg,'/api/admin/accounts/'+acc.id+'/manage',{method:'POST',body:{action}});
      setNotice('已'+msg); setError('');
      await loadAll(); await onRefresh();
    } catch(e) { if(!e.cancelled) {setNotice('');setError(e.message);window.alert(e.message);} }
  }
  const filtered = accounts.filter(a => (!roleFilter || a.role === roleFilter) &&
    [a.full_name,a.student_code,a.email].some(v=>(v||'').toLowerCase().includes(search.trim().toLowerCase())));
  const roleBadge = (r) =>
    r === 'admin' ? (
      <span className="badge badge-navy">🛡️ 管理員</span>
    ) : r === 'teacher' ? (
      <span className="badge badge-gold">👨‍🏫 授課教師</span>
    ) : (
      <span className="badge badge-neutral">🎓 學員</span>
    );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {notice && <div className="alert-emerald">{notice}</div>}
      {error && <div className="alert-crimson">{error}</div>}

      {/* Section 1: 3-Role Login Policy Settings */}
      <form className="card card-pad" onSubmit={handleSaveSettings}>
        <div className="flex-between" style={{ marginBottom: 14, flexWrap: 'wrap', gap: 8 }}>
          <h3 style={{ fontSize: 17, color: 'var(--navy)', display: 'flex', alignItems: 'center', gap: 8 }}>
            <Shield size={18} /> 學員 / 管理員 / 教師 登入安全規則設定
          </h3>
          <button type="submit" className="btn btn-primary btn-sm" disabled={savingSettings}>
            <CheckCircle2 size={14} />
            {savingSettings ? '儲存中…' : '儲存登入設定'}
          </button>
        </div>

        <div className="form-grid" style={{ gap: 14 }}>
          <label className="card" style={{ padding: 14, display: 'flex', gap: 10, alignItems: 'flex-start', cursor: 'pointer', background: 'var(--bg-inset)' }}>
            <input
              type="checkbox"
              checked={Boolean(settings.studentLoginEnabled)}
              onChange={(e) => setSettings((s) => ({ ...s, studentLoginEnabled: e.target.checked }))}
              style={{ marginTop: 3 }}
            />
            <div>
              <strong>🎓 開放學員登入（學生入口）</strong>
              <div style={{ fontSize: 12.5, color: 'var(--ink-secondary)', marginTop: 2 }}>
                關閉後學員端將進入維護模式，暫停學員登入（管理員不受影響）。
              </div>
            </div>
          </label>

          <label className="card" style={{ padding: 14, display: 'flex', gap: 10, alignItems: 'flex-start', cursor: 'pointer', background: 'var(--bg-inset)' }}>
            <input
              type="checkbox"
              checked={Boolean(settings.studentSingleDevice)}
              onChange={(e) => setSettings((s) => ({ ...s, studentSingleDevice: e.target.checked }))}
              style={{ marginTop: 3 }}
            />
            <div>
              <strong>🔒 學員單一裝置登入保護</strong>
              <div style={{ fontSize: 12.5, color: 'var(--ink-secondary)', marginTop: 2 }}>
                防止共用帳號：同一學員於新裝置登入時，系統自動踢除舊裝置連線。
              </div>
            </div>
          </label>

          <label className="card" style={{ padding: 14, display: 'flex', gap: 10, alignItems: 'flex-start', cursor: 'pointer', background: 'var(--bg-inset)' }}>
            <input
              type="checkbox"
              checked={Boolean(settings.teacherLoginEnabled)}
              onChange={(e) => setSettings((s) => ({ ...s, teacherLoginEnabled: e.target.checked }))}
              style={{ marginTop: 3 }}
            />
            <div>
              <strong>👨‍🏫 開放教師系統登入（批改與回饋）</strong>
              <div style={{ fontSize: 12.5, color: 'var(--ink-secondary)', marginTop: 2 }}>
                允許授課教師使用專屬帳號進入作業批改與回饋工作台。
              </div>
            </div>
          </label>

          <label className="card" style={{ padding: 14, display: 'flex', gap: 10, alignItems: 'flex-start', cursor: 'pointer', background: 'var(--bg-inset)' }}>
            <input
              type="checkbox"
              checked={Boolean(settings.adminCanSwitchTeacher)}
              onChange={(e) => setSettings((s) => ({ ...s, adminCanSwitchTeacher: e.target.checked }))}
              style={{ marginTop: 3 }}
            />
            <div>
              <strong>🛡️ 管理員可免重登切換「教師批改系統」</strong>
              <div style={{ fontSize: 12.5, color: 'var(--ink-secondary)', marginTop: 2 }}>
                開啟後管理員可由頂部導覽列一鍵協助批改作業與填寫回饋。
              </div>
            </div>
          </label>

          <div className="form-field">
            <label className="form-label">密碼最低字元長度</label>
            <input
              type="number"
              min={10}
              max={20}
              className="input mono"
              value={settings.minPasswordLength}
              onChange={(e) => setSettings((s) => ({ ...s, minPasswordLength: Number(e.target.value) || 12 }))}
            />
          </div>

          <div className="form-field">
            <label className="form-label">登入憑證有效天數 (Session TTL)</label>
            <input
              type="number"
              min={1}
              max={30}
              className="input mono"
              value={settings.sessionDays}
              onChange={(e) => setSettings((s) => ({ ...s, sessionDays: Number(e.target.value) || 7 }))}
            />
          </div>

          <div className="form-field full">
            <label className="form-label">登入頁面公告說明（學員／教師／管理員登入前可見）</label>
            <input
              type="text"
              className="input"
              value={settings.loginBannerNote || ''}
              onChange={(e) => setSettings((s) => ({ ...s, loginBannerNote: e.target.value }))}
              placeholder="例如：本平台採教務處統一開通制，忘記密碼請聯繫教務同工重設。"
            />
          </div>
        </div>
      </form>

      {/* Section 2: Create New Teacher / Admin Account */}
      <form className="card card-pad" onSubmit={handleCreateAccount}>
        <h3 style={{ fontSize: 17, color: 'var(--navy)', marginBottom: 14, display: 'flex', alignItems: 'center', gap: 8 }}>
          <UserPlus size={18} /> 新增學員、教師或管理員帳號
        </h3>
        <div className="form-grid" style={{ gap: 12 }}>
          <div className="form-field">
            <label className="form-label">帳號角色</label>
            <select
              className="select"
              value={newAcc.role}
              onChange={(e) => setNewAcc((a) => ({ ...a, role: e.target.value }))}
            >
              <option value="student">學員</option>
              <option value="teacher">👨‍🏫 授課教師（教師批改系統）</option>
              <option value="admin">🛡️ 教務管理員（全後台權限）</option>
            </select>
          </div>
          {newAcc.role==='student' && <label className="form-field">學籍身分 *
            <select required className="select" value={newAcc.academic_level_id||''} onChange={e=>setNewAcc({...newAcc,academic_level_id:e.target.value})}>
              <option value="">請選擇學制</option>
              {levels.map(l=><option key={l.id} value={l.id}>{l.name_zh_tw}</option>)}
            </select></label>}
          <div className="form-field">
            <label className="form-label">姓名 *</label>
            <input
              type="text"
              required
              className="input"
              placeholder="例如：朱植森院長 / 王老師"
              value={newAcc.full_name}
              onChange={(e) => setNewAcc((a) => ({ ...a, full_name: e.target.value }))}
            />
          </div>
          <div className="form-field">
            <label className="form-label">登入 Email *</label>
            <input
              type="email"
              required
              className="input mono"
              placeholder="teacher2@nmbc-lms.edu"
              value={newAcc.email}
              onChange={(e) => setNewAcc((a) => ({ ...a, email: e.target.value }))}
            />
          </div>
          <div className="form-field">
            <label className="form-label">初始密碼 *（至少 {settings.minPasswordLength} 碼）</label>
            <input
              type="password" autoComplete="new-password"
              required
              className="input mono"
              placeholder="輸入初始密碼"
              value={newAcc.password}
              onChange={(e) => setNewAcc((a) => ({ ...a, password: e.target.value }))}
            />
          </div>
          <div className="form-field">
            <label className="form-label">編號（留空自動產生 TCH/ADM）</label>
            <input
              type="text"
              className="input mono"
              placeholder="TCH-2026-002"
              value={newAcc.student_code}
              onChange={(e) => setNewAcc((a) => ({ ...a, student_code: e.target.value }))}
            />
          </div>
          <div className="form-field" style={{ justifyContent: 'flex-end' }}>
            <button type="submit" className="btn btn-primary" disabled={creating}>
              <UserPlus size={15} />
              {creating ? '建立中…' : '建立登入帳號'}
            </button>
          </div>
        </div>
      </form>

      {/* Section 3: All 3-Role Accounts Table */}
      <div className="card card-pad">
        <div className="flex-between" style={{ marginBottom: 14, flexWrap: 'wrap', gap: 10 }}>
          <h3 style={{ fontSize: 17, color: 'var(--navy)', display: 'flex', alignItems: 'center', gap: 8 }}>
            <Users size={18} /> 全平台登入帳號管理（管理員 / 教師 / 學員）
          </h3>
          <div className="flex-gap" style={{flexWrap:"wrap"}}>
            {[
              ['', `全部 (${accounts.length})`],
              ['admin', `🛡️ 管理員 (${accounts.filter((a) => a.role === 'admin').length})`],
              ['teacher', `👨‍🏫 教師 (${accounts.filter((a) => a.role === 'teacher').length})`],
              ['student', `🎓 學員 (${accounts.filter((a) => a.role === 'student').length})`],
            ].map(([val, lbl]) => (
              <button
                key={val}
                type="button"
                className={`btn btn-sm ${roleFilter === val ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setRoleFilter(val)}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        <p className="text-muted">停權與封存帳號列於最下方。封存後可還原，僅無關聯紀錄的封存帳號可永久刪除。</p>
        <input type="search" className="input" style={{maxWidth:380,marginBottom:12}} aria-label="搜尋帳號" placeholder="搜尋姓名、帳號或 Email" value={search} onChange={e=>setSearch(e.target.value)}/>
        {editing && <AccountEditor account={editing} self={editing.id===user.id} levels={levels}
          cancel={()=>setEditing(null)} done={async()=>{
            const mine=editing.id===user.id;
            setEditing(null);
            if(mine){ window.location.reload(); return; }
            setNotice('已更新帳號資料');
            setError('');
            await loadAll();
            await onRefresh();
          }}/>}
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>角色</th>
                <th>姓名 / 職稱 / 帳號</th>
                <th>登入 Email</th>
                <th>帳號狀態</th>
                <th style={{ textAlign: 'right' }}>帳號操作</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((acc) => (
                <tr key={acc.id}>
                  <td>{roleBadge(acc.role)}</td>
                  <td>
                    <strong>{acc.full_name}</strong>
                    {acc.role !== 'student' && acc.notes && (
                      <span className="badge badge-neutral" style={{ marginLeft: 6, fontSize: 11 }}>
                        {acc.notes}
                      </span>
                    )}
                    <div className="mono text-muted" style={{ fontSize: 12 }}>
                      帳號：{acc.student_code} {acc.role==='student' && acc.level_name_zh_tw ? `· ${acc.level_name_zh_tw}` : ''}
                    </div>
                  </td>
                  <td className="mono" style={{ fontSize: 13 }}>{acc.email || '待補填'}
                    {Boolean(acc.email_pending) && <div><small>尚未驗證</small></div>}
                  </td>
                  <td>
                    <span className={`badge ${acc.status === 'suspended' ? 'badge-crimson' : 'badge-emerald'}`}>
                      {acc.archived?'已封存':statuses[acc.status]}
                    </span>
                    {Boolean(acc.require_setup) && <div style={{marginTop:5}}><span className="badge badge-gold">待首次設定</span></div>}
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    <div className="flex-gap" style={{ justifyContent: 'flex-end', flexWrap:'wrap', minWidth:164 }}>
                      {acc.archived ? <>
                      <button className="btn btn-secondary btn-sm" onClick={()=>manage(acc,'restore')}>解除封存</button>
                      <button className="btn btn-danger btn-sm" onClick={()=>manage(acc,'delete')}>永久刪除</button>
                      </> : <>
                      <button type="button" className="btn btn-primary btn-sm" onClick={()=>setEditing(acc)}>編輯</button>
                      {acc.id!==user.id && <>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => {
                          setResetTarget(acc);
                          setResetPassword('');
                        }}
                      >
                        <KeyRound size={13} /> 重設密碼
                      </button>
                      <button
                        type="button"
                        className={`btn btn-sm ${acc.status === 'suspended' ? 'btn-emerald' : 'btn-secondary'}`}
                        style={acc.status !== 'suspended' ? { color: 'var(--crimson)' } : undefined}
                        onClick={() => handleToggleSuspend(acc)}
                      >
                        <Lock size={13} /> {acc.status === 'suspended' ? '恢復啟用' : '停權'}
                      </button>
                      <button className="btn btn-secondary btn-sm" onClick={()=>manage(acc,'archive')}>封存</button></>}</>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Password Reset Modal */}
      {resetTarget && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(13,22,36,0.55)',
            zIndex: 90,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
          }}
          onClick={() => {setResetPassword('');setResetTarget(null);}}
        >
          <form
            className="card card-pad"
            style={{ width: '100%', maxWidth: 440 }}
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleResetPassword}
          >
            <h3 style={{ fontSize: 18, color: 'var(--navy)', marginBottom: 10 }}>
              🔑 重設登入密碼：{resetTarget.full_name}
            </h3>
            <p style={{ fontSize: 13, color: 'var(--ink-secondary)', marginBottom: 14 }}>
              帳號：<span className="mono">{resetTarget.student_code} / {resetTarget.email}</span>
            </p>
            <div className="form-field" style={{ marginBottom: 16 }}>
              <label className="form-label">輸入新密碼（至少 {settings.minPasswordLength} 碼）</label>
              <input
                type="password" autoComplete="new-password"
                required
                minLength={settings.minPasswordLength}
                className="input mono"
                value={resetPassword}
                onChange={(e) => setResetPassword(e.target.value)}
                placeholder="輸入新密碼…"
              />
            </div>
            <div className="flex-gap" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-secondary" onClick={() => {setResetPassword('');setResetTarget(null);}}>
                取消
              </button>
              <button type="submit" className="btn btn-primary">
                確認重設密碼
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
