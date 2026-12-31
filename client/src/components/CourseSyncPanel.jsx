import React, { useEffect, useRef, useState } from 'react';
import { CloudDownload } from 'lucide-react';
import { apiFetch } from '../utils/api.js';

const endpoint = '/api/admin/course-sync';

export default function CourseSyncPanel({ onRefresh }) {
  const [job, setJob] = useState(null);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const refresh = useRef(onRefresh);
  refresh.current = onRefresh;

  // Only the explicit POST starts Drive work. GET reads the server's latest report.
  useEffect(() => {
    if (job && !job.running) return;
    let disposed = false;
    const timer = setTimeout(async () => {
      try {
        const status = await apiFetch(endpoint);
        if (disposed) return;
        setJob(status);
        if (job?.running && !status.running) {
          try { await refresh.current(); }
          catch { setError('課程清單更新失敗，請重新整理頁面。'); }
        }
      } catch {
        if (!disposed) setError('暫時無法取得同步進度，請重新整理頁面查看。');
      }
    }, job ? 1500 : 0);
    return () => { disposed = true; clearTimeout(timer); };
  }, [job]);

  async function start() {
    setPending(true);
    setError('');
    try { setJob(await apiFetch(endpoint, { method: 'POST', body: {} })); }
    catch { setError('無法確認是否已啟動，請重新整理查看同步狀態。'); }
    finally { setPending(false); }
  }

  const busy = pending || job?.running;
  return <section className="card card-pad" aria-label="Drive 課程同步" style={{ padding: '16px 18px', overflowWrap: 'anywhere', lineHeight: 1.65, fontSize: 14 }}>
    <div className="flex-between" style={{ flexWrap: 'wrap', gap: 12 }}>
      <div>
        <h4 style={{ fontSize: 16 }}>從 Google Drive 上架課程</h4>
        <p className="text-secondary">只在按下按鈕時讀取 youtube。依課號更新課程資料，新增影片時開放選課，並嘗試移至「_已同步LMS」。</p>
      </div>
      <button type="button" className="btn btn-primary" disabled={busy || !job} onClick={start}>
        <CloudDownload size={17} aria-hidden="true" />{busy ? '同步中…' : '一鍵同步並上架'}
      </button>
    </div>
    <details style={{ marginTop: 8 }}>
      <summary style={{ cursor: 'pointer', fontWeight: 600 }}>資料夾和影片怎麼命名？</summary>
      <ul style={{ paddingLeft: 20 }}>
        <li>一門課一個資料夾，依序填寫【課程編號】【課程名稱】【授課老師】【課程分類】【2學分】【12堂】。</li>
        <li>範例：<code style={{ whiteSpace: 'normal' }}>【NMBC-35】【職場領導】【陳老師】【職場應用】【2學分】【12堂】</code></li>
        <li>原課請沿用後台課號。即使影片相同，仍會更新課名、老師、分類與學分。新課可填 0 學分。</li>
        <li>堂數填整門課的總數。只放 MP4，從 01.mp4 連號。若已有 10 堂，補到 12 堂只需放 11.mp4 和 12.mp4。</li>
        <li>全部上傳完成後再按同步。系統不會覆蓋原有影片、寄發通知或自動轉碼。</li>
      </ul>
    </details>
    <div role="status" aria-live="polite" style={{ marginTop: 6 }}>
      {job?.running && <strong>已檢查 {job.results.length} / {job.total} 個資料夾　{job.current}</strong>}
      {job?.finished && <div>上次執行 {new Date(job.finished).toLocaleString('zh-TW')} · {job.results.length || job.error
        ? '更新 ' + job.results.filter(r => r.updated).length + ' 門課程資料 · 新增 ' + job.results.reduce((n, r) => n + (r.added || 0), 0) + ' 部影片'
        : '沒有待同步的課程資料夾'}</div>}
      {job?.results.map((r, index) => <p key={index} style={{ color: r.warning ? '#994507' : 'inherit' }}><strong>{r.name}</strong>　{r.message}</p>)}
      {(error || job?.error) && <p role="alert">{error || job.error}</p>}
    </div>
  </section>;
}
