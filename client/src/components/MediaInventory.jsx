import React, { useEffect, useState } from 'react';
import { LockKeyhole, LockKeyholeOpen, LoaderCircle, CircleAlert } from 'lucide-react';
import { apiFetch } from '../utils/api.js';
import './mediaInventory.css';

export function displaySize(bytes) {
  if (bytes >= 1024 ** 3) return (bytes / 1024 ** 3).toFixed(2) + ' GiB';
  return (bytes / 1024 ** 2).toFixed(1) + ' MiB';
}

export function HlsActionButton({ ready, busy, disabled, supported, onClick }) {
  const Icon = busy ? LoaderCircle : !supported ? CircleAlert : ready ? LockKeyholeOpen : LockKeyhole;
  const label = busy ? '處理中…' : !supported ? '請確認來源' : ready ? '釋放 HLS 空間' : '轉碼加密 HLS';
  return (
    <button
      type="button"
      className="btn btn-sm hls-action"
      data-action={ready ? 'release' : 'encode'}
      aria-busy={busy}
      disabled={busy || disabled || !supported}
      onClick={onClick}
    >
      <Icon size={16} aria-hidden="true" />
      {label}
    </button>
  );
}

export default function MediaInventory({ busyId, onSwitch, refresh }) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState(null);
  const [cached, setCached] = useState(false);
  const [search, setSearch] = useState('');
  useEffect(() => {
    if (!open || busyId !== null) return;
    let valid = true;
    setRows(null);
    apiFetch('/api/admin/media-inventory')
      .then(r => { if (valid) setRows(r.lessons); })
      .catch(() => { if (valid) setRows(false); });
    return () => { valid = false; };
  }, [open, busyId, refresh]);
  const ready = (rows || []).filter(r => r.ready);
  const visible = (cached ? ready : rows || []).filter(r =>
    [r.code, r.course, r.title].join(' ').toLowerCase().includes(search.trim().toLowerCase()));
  if (cached) visible.sort((a,b) => a.seconds - b.seconds || b.bytes - a.bytes);

  return <div className="media-inventory">
    <button type="button" aria-expanded={open} onClick={() => setOpen(v => !v)}>
      {open ? '收合' : '查看'}熱門影片與 HLS 管理 {open ? '↑' : '↓'}
    </button>
    {open && <div className="media-body">
      <div className="media-actions">
        <button type="button" aria-pressed={!cached} onClick={() => setCached(false)}>近 30 天熱門影片</button>
        <button type="button" aria-pressed={cached} onClick={() => setCached(true)}>已轉碼 HLS {rows && '· ' + ready.length + ' 部'}</button>
        <input type="search" aria-label="搜尋課程或影片" placeholder="搜尋課號、課名或影片" value={search} onChange={e => setSearch(e.target.value)} />
      </div>
      <p>{cached ? '依觀看時間由少到多排列，方便優先釋放較少觀看的影片。' : '依學員近 30 天累計觀看時間排序，未計入閱讀或教師試看。'}
        {rows && <strong> HLS 共占用 {displaySize(ready.reduce((n, l) => n + l.bytes, 0))}</strong>}</p>
      <div className="media-list" aria-live="polite">
        {!rows ? <p>{rows === false ? '讀取失敗，請按「更新容量」重試。' : '讀取中…'}</p> : !visible.length ? <p>目前沒有符合的影片。</p> :
          visible.map(r => <div key={r.id} className="media-item">
            <div><small>{r.code} · {r.course}</small><b>{r.title}</b></div>
            <div>{r.viewers} 人 · {r.seconds ? Math.ceil(r.seconds / 60) : 0} 分鐘
              <small>{r.ready ? 'HLS · ' + displaySize(r.bytes) : r.local ? '本機原片' : 'Drive 原片'}</small>
            </div>
            <HlsActionButton
              ready={r.ready}
              supported={r.supported}
              busy={busyId === r.id || r.busy}
              disabled={busyId !== null}
              onClick={() => onSwitch(r.courseId, r.id, r.ready, r.title, r.bytes)}
            />
          </div>)}
      </div>
    </div>}
  </div>;
}
