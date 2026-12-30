import React, { useState } from 'react';
import { Download, ExternalLink, FileText, FolderDown, Plus, Trash2, Upload } from 'lucide-react';
import { useI18n } from '../i18n/translations.js';
import { apiFetch, getStoredToken } from '../utils/api.js';
import { isSafeHttpUrl } from '../utils/categoryColors.js';

function formatBytes(bytes) {
  const n = Number(bytes || 0);
  if (!n) return '';
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(n / 1024))} KB`;
}

function categoryMeta(cat, lbl) {
  if (cat === 'supplement') return { cls: 'badge-gold', label: `📎 ${lbl('補充資料', '补充资料', 'Supplement')}` };
  if (cat === 'link') return { cls: 'badge-emerald', label: `🔗 ${lbl('延伸閱讀', '延伸阅读', 'Reference Link')}` };
  return { cls: 'badge-navy', label: `📘 ${lbl('課程講義', '课程讲义', 'Handout')}` };
}

export default function CourseMaterialsPanel({
  courseId,
  materials = [],
  canManage = false,
  onChanged,
  compact = false,
}) {
  const { lang } = useI18n();
  const lbl = (tw, cn, en) => (lang === 'en' ? en : lang === 'zh-CN' ? cn : tw);
  const [showAdd, setShowAdd] = useState(compact && canManage);
  const [category, setCategory] = useState('handout');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [externalUrl, setExternalUrl] = useState('');
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [downloadingId, setDownloadingId] = useState(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const handleDownload = async (item) => {
    setError('');
    setDownloadingId(item.id);
    try {
      const token = getStoredToken();
      const res = await fetch(`/api/courses/${courseId}/materials/${item.id}/download`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || lbl(`下載失敗 (${res.status})`, `下载失败 (${res.status})`, `Download failed (${res.status})`));
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = item.file_name || `${item.title}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    } catch (err) {
      setError(err.message);
    } finally {
      setDownloadingId(null);
    }
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    setError('');
    setNotice('');
    if (!title.trim()) return setError('請填寫資料標題。');
    if (!file && !externalUrl.trim()) return setError('請上傳檔案或填寫 Google Drive／外部連結（至少擇一）。');
    if (externalUrl.trim() && !isSafeHttpUrl(externalUrl.trim())) {
      return setError('外部連結僅支援 http:// 或 https:// 網址。');
    }

    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('category', category);
      fd.append('title', title.trim());
      fd.append('description', description.trim());
      fd.append('external_url', externalUrl.trim());
      if (file) fd.append('file', file);

      await apiFetch(`/api/courses/${courseId}/materials`, {
        method: 'POST',
        body: fd,
      });
      setTitle('');
      setDescription('');
      setExternalUrl('');
      setFile(null);
      setNotice('✅ 已成功上架講義／補充資料！');
      if (onChanged) await onChanged();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (item) => {
    if (!confirm(`確定移除「${item.title}」？`)) return;
    setError('');
    setNotice('');
    try {
      await apiFetch(`/api/courses/${courseId}/materials/${item.id}`, { method: 'DELETE' });
      setNotice('🗑️ 已移除該筆資料。');
      if (onChanged) await onChanged();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div className={compact ? '' : 'card card-pad'} style={compact ? {} : { marginTop: 18 }}>
      {!compact && (
        <div
          className="flex-between"
          style={{
            paddingBottom: 12,
            borderBottom: '1px solid var(--border-hairline)',
            marginBottom: 14,
            flexWrap: 'wrap',
            gap: 8,
          }}
        >
          <div>
            <h3 style={{ fontSize: 16, color: 'var(--navy)', display: 'flex', alignItems: 'center', gap: 8 }}>
              <FolderDown size={18} />
              {lbl('講義下載與補充資料', '讲义下载与补充资料', 'Course Handouts & Materials')}
            </h3>
          </div>
          <div className="flex-gap">
            {materials.length > 0 && (
              <span className="badge badge-neutral mono">
                {lbl(`共 ${materials.length} 份`, `共 ${materials.length} 份`, `${materials.length} items`)}
              </span>
            )}
            {canManage && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => setShowAdd((v) => !v)}
              >
                <Plus size={14} />
                {showAdd ? lbl('收合表單', '收起表单', 'Close') : lbl('上傳講義／新增資料', '上传讲义／新增资料', 'Add Handout')}
              </button>
            )}
          </div>
        </div>
      )}

      {notice && <div className="alert-emerald" style={{ marginBottom: 12 }}>{notice}</div>}
      {error && <div className="alert-crimson" style={{ marginBottom: 12 }}>{error}</div>}

      {materials.length === 0 ? (
        <div
          style={{
            padding: '14px',
            textAlign: 'center',
            color: 'var(--ink-muted)',
            fontSize: 13.5,
            background: 'var(--bg-inset)',
            borderRadius: 10,
            marginBottom: showAdd ? 14 : 0,
          }}
        >
          {lbl('無講義', '无讲义', 'No handouts')}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: showAdd ? 16 : 0 }}>
          {materials.map((item) => {
            const meta = categoryMeta(item.category, lbl);
            const hasFile = Boolean(item.file_name);
            const sizeStr = formatBytes(item.file_size);
            const safeUrl = isSafeHttpUrl(item.external_url) ? item.external_url.trim() : '';
            return (
              <div
                key={item.id}
                style={{
                  padding: '12px 14px',
                  border: '1px solid var(--border-hairline)',
                  borderRadius: 10,
                  background: 'var(--bg-inset)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 12,
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ flex: 1, minWidth: 180 }}>
                  <div className="flex-gap" style={{ marginBottom: 4, flexWrap: 'wrap' }}>
                    <span className={`badge ${meta.cls}`}>{meta.label}</span>
                    <strong style={{ fontSize: 14.5, color: 'var(--navy)' }}>{item.title}</strong>
                    {sizeStr && (
                      <span className="mono" style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
                        {sizeStr}
                      </span>
                    )}
                  </div>
                  {item.description && (
                    <div style={{ fontSize: 13, color: 'var(--ink-secondary)', lineHeight: 1.55 }}>
                      {item.description}
                    </div>
                  )}
                  {item.file_name && (
                    <div
                      className="mono"
                      style={{ fontSize: 11.5, color: 'var(--ink-muted)', marginTop: 4, display: 'flex', alignItems: 'center', gap: 5 }}
                    >
                      <FileText size={12} /> {item.file_name}
                    </div>
                  )}
                </div>

                <div className="flex-gap" style={{ flexWrap: 'wrap' }}>
                  {hasFile && (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={downloadingId === item.id}
                      onClick={() => handleDownload(item)}
                    >
                      <Download size={14} />
                      {downloadingId === item.id ? lbl('下載中…', '下载中…', 'Downloading…') : lbl('下載講義', '下载讲义', 'Download')}
                    </button>
                  )}
                  {safeUrl && (
                    <a
                      href={safeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`btn btn-sm ${hasFile ? 'btn-secondary' : 'btn-emerald'}`}
                    >
                      <ExternalLink size={14} />
                      {lbl('開啟連結', '打开链接', 'Open Link')}
                    </a>
                  )}
                  {canManage && (
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      onClick={() => handleDelete(item)}
                      title={lbl('移除此筆資料', '移除此条资料', 'Delete')}
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {canManage && showAdd && (
        <form
          onSubmit={handleCreate}
          style={{
            padding: 14,
            borderRadius: 10,
            background: 'var(--bg-inset)',
            border: '1px solid var(--border-hairline)',
          }}
        >
          <div style={{ fontWeight: 700, fontSize: 13.5, color: 'var(--navy)', marginBottom: 10, display: 'flex', alignItems: 'center', gap: 6 }}>
            <Upload size={15} /> 上傳新講義檔案或新增補充資料連結
          </div>
          <div className="form-grid" style={{ gap: 10 }}>
            <div className="form-field">
              <label className="form-label">資料類型</label>
              <select className="select" value={category} onChange={(e) => setCategory(e.target.value)}>
                <option value="handout">📘 課程講義（PDF / Word / PPT）</option>
                <option value="supplement">📎 補充資料 / 小組題綱</option>
                <option value="link">🔗 延伸閱讀 / Google Drive 連結</option>
              </select>
            </div>
            <div className="form-field">
              <label className="form-label">資料標題 *</label>
              <input
                className="input"
                required
                placeholder="例如：第一講投影片講義 PDF"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>
            <div className="form-field full">
              <label className="form-label">簡短說明（選填）</label>
              <input
                className="input"
                placeholder="例如：含經文架構圖表與課後複習重點"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
            <div className="form-field">
              <label className="form-label">上傳檔案（最大 30MB）</label>
              <input
                className="input"
                type="file"
                onChange={(e) => setFile(e.target.files?.[0] || null)}
              />
            </div>
            <div className="form-field">
              <label className="form-label">或貼上 Google Drive / 外部連結</label>
              <input
                className="input mono"
                type="url"
                placeholder="https://drive.google.com/..."
                value={externalUrl}
                onChange={(e) => setExternalUrl(e.target.value)}
              />
            </div>
          </div>
          <div className="flex-gap" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
            <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
              <Upload size={14} />
              {busy ? '上傳中…' : '上架此份資料'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
