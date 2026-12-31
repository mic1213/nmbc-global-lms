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
        <p className="text-secondary">只在按下按鈕時檢查 youtube 資料夾。通過檢查的課程會開放選課，並嘗試移至「_已同步LMS」。</p>
      </div>
      <button type="button" className="btn btn-primary" disabled={busy || !job} onClick={start}>
        <CloudDownload size={17} aria-hidden="true" />{busy ? '同步中…' : '一鍵同步並上架'}
      </button>
    </div>
    <details style={{ marginTop: 8 }}>
      <summary style={{ cursor: 'pointer', fontWeight: 600 }}>資料夾和影片怎麼命名？</summary>
      <ul style={{ paddingLeft: 20 }}>
        <li>每門課一個資料夾。新課範例「職場領導【2學分】【12堂】」，可填 0 學分。預設分類「其他」、不要求作業。</li>
        <li>既有課程用原課名或課號，學分不變。可加「【3堂】」核對這次上傳的部數。</li>
        <li>只放 MP4，依序命名為 01.mp4、02.mp4 或 第03堂.mp4。續加影片請接續原堂號。</li>
        <li>全部上傳完成後再按同步。系統不會覆蓋原有影片、寄發通知或自動轉碼。</li>
      </ul>
    </details>
    <div role="status" aria-live="polite" style={{ marginTop: 6 }}>
      {job?.running && <strong>已檢查 {job.results.length} / {job.total} 個資料夾　{job.current}</strong>}
      {job?.finished && <div>上次執行 {new Date(job.finished).toLocaleString('zh-TW')} · {job.results.length || job.error
        ? '新增 ' + job.results.reduce((n, r) => n + (r.added || 0), 0) + ' 部影片'
        : '沒有待同步的課程資料夾'}</div>}
      {job?.results.map((r, index) => <p key={index} style={{ color: r.warning ? '#994507' : 'inherit' }}><strong>{r.name}</strong>　{r.message}</p>)}
      {(error || job?.error) && <p role="alert">{error || job.error}</p>}
    </div>
  </section>;
}
