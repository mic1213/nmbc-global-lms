import React, { useRef, useState } from 'react';
import { Upload, FileText, CheckCircle2, Clock, AlertCircle, Download } from 'lucide-react';
import { useI18n } from '../i18n/translations.js';
import { apiFetch, openAttachment } from '../utils/api.js';
import { formatDateTimeInTz } from '../utils/timezone.js';

const ALLOWED_EXT_RE = /\.(pdf|docx?|pptx?|xlsx?|txt|zip|jpe?g|png|webp|gif)$/i;

export default function AssignmentPanel({ course, submissions = [], userTimezone, onSubmitted }) {
  const { lang, t } = useI18n();
  const lbl = (tw, cn, en) => (lang === 'en' ? en : lang === 'zh-CN' ? cn : tw);
  const fileInputRef = useRef(null);
  const [contentText, setContentText] = useState('');
  const [file, setFile] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const practice = course.code==='NMBC-TONGUES';
  const [confirmed,setConfirmed] = useState(false);
  const latest = submissions[0] || null;
  const isApproved = latest?.status === 'APPROVED';

  const handleFileChange = (e) => {
    const picked = e.target.files?.[0] || null;
    setError('');
    if (!picked) {
      setFile(null);
      return;
    }
    if (picked.size > 25 * 1024 * 1024) {
      setError(lbl('附件檔案不可超過 25MB。', '附件文件不可超过 25MB。', 'Attachment size cannot exceed 25MB.'));
      e.target.value = '';
      setFile(null);
      return;
    }
    if (!ALLOWED_EXT_RE.test(picked.name || '')) {
      setError(
        lbl(
          '不支援此檔案格式。僅支援 PDF、Word、PowerPoint、Excel、TXT、ZIP 或圖片檔。',
          '不支持此文件格式。仅支持 PDF、Word、PowerPoint、Excel、TXT、ZIP 或图片文件。',
          'Unsupported file type. Allowed: PDF, Word, PowerPoint, Excel, TXT, ZIP, or images.'
        )
      );
      e.target.value = '';
      setFile(null);
      return;
    }
    setFile(picked);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    if (!practice && !contentText.trim() && !file) {
      setError(lbl('請輸入作業內容或選擇上傳附件。', '请输入作业内容或选择上传附件。', 'Please enter a response or attach a file.'));
      return;
    }

    setSubmitting(true);
    try {
      const formData = new FormData();
      formData.append('content_text', contentText);
      if (practice && confirmed) formData.append('practice_confirmed','1');
      if (file) formData.append('attachment', file);

      const res = await apiFetch(`/api/assignments/course/${course.id}/submit`, {
        method: 'POST',
        body: formData,
      });
      setContentText('');
      setConfirmed(false);
      setFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      setSuccessMsg(
        lbl(
          '作業已成功提交！待老師批改通過後即會計入修課進度。',
          '作业已成功提交！待老师批改通过后即会计入修课进度。',
          'Assignment submitted. Credits will be evaluated once approved by your instructor.'
        )
      );
      if (onSubmitted) onSubmitted(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const renderStatusBadge = (status) => {
    if (status === 'APPROVED') {
      return (
        <span className="badge badge-emerald">
          <CheckCircle2 size={13} />
          {t('status_APPROVED')}
        </span>
      );
    }
    if (status === 'NEEDS_REVISION') {
      return (
        <span className="badge badge-crimson">
          <AlertCircle size={13} />
          {t('status_NEEDS_REVISION')}
        </span>
      );
    }
    return (
      <span className="badge badge-gold">
        <Clock size={13} />
        {t('status_SUBMITTED')}
      </span>
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Assignment Brief */}
      <div className="card card-pad">
        <div className="flex-between" style={{ marginBottom: 12, flexWrap: 'wrap' }}>
          <h3 style={{ fontFamily: 'var(--font-serif)', fontSize: 20, color: 'var(--navy)' }}>
            {course.assignment_title || t('assignmentBrief')}
          </h3>
          {latest ? renderStatusBadge(latest.status) : <span className="badge badge-neutral">{t('status_NOT_SUBMITTED')}</span>}
        </div>

        {course.assignment_due_at && (
          <div style={{ fontSize: 13.5, color: 'var(--ink-secondary)', marginBottom: 14, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <Clock size={14} color="var(--gold)" />
            <span>{t('deadlineLocal')}:</span>
            <strong className="mono">{formatDateTimeInTz(course.assignment_due_at, userTimezone, lang)}</strong>
          </div>
        )}

        <div
          style={{
            padding: '14px 16px',
            background: 'var(--bg-inset)',
            borderRadius: 'var(--radius-sm)',
            border: '1px solid var(--border-hairline)',
            whiteSpace: 'pre-wrap',
            lineHeight: 1.75,
          }}
        >
          {course.assignment_prompt || (practice && lbl('完成以下操練後，請勾選並送出作業。可另附心得或檔案。','完成以下操练后，请勾选并提交作业。可另附心得或文件。','After completing the practice, check the box and submit. Notes and files are optional.')) ||
            lbl(
              '請依據課程內容撰寫學習心得與專題報告。',
              '请依据课程内容撰写学习心得与专题报告。',
              'Please write your reflection and course assignment based on the lectures.'
            )}
        </div>
      </div>

      {/* Submission Form (hidden if already approved, or allow resubmission if pending/needs revision) */}
      {!isApproved && (
        <form className="card card-pad" onSubmit={handleSubmit}>
          <h4 style={{ fontSize: 16, marginBottom: 14 }}>
            {latest ? t('resubmitAssignment') : t('submitAssignment')}
          </h4>

          {error && <div className="alert-crimson" style={{ marginBottom: 12 }}>{error}</div>}
          {successMsg && <div className="alert-emerald" style={{ marginBottom: 12 }}>{successMsg}</div>}

          {practice && <label style={{display:'flex',alignItems:'center',gap:12,padding:16,background:'var(--emerald-soft)',borderRadius:10,marginBottom:18,cursor:'pointer',fontWeight:600}}>
            <input type="checkbox" style={{width:20,height:20,flexShrink:0}} required checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} />
            {lbl('連續一個月每天操練方言禱告一小時','连续一个月每天操练方言祷告一小时','Practice praying in tongues for one hour every day for one consecutive month.')}
          </label>}
          <div className="form-field" style={{ marginBottom: 14 }}>
            <label className="form-label" htmlFor="assignment-text">
              {t('writeAnswer')}
            </label>
            <textarea
              id="assignment-text"
              className="textarea"
              style={{ minHeight: 150 }}
              placeholder={t('answerPlaceholder')}
              value={contentText}
              onChange={(e) => setContentText(e.target.value)}
            />
          </div>

          <div className="form-field" style={{ marginBottom: 18 }}>
            <label className="form-label" htmlFor="assignment-file">
              {t('uploadAttachment')}
            </label>
            <input
              ref={fileInputRef}
              id="assignment-file"
              type="file"
              accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,.zip,.jpg,.jpeg,.png,.webp,.gif"
              className="input"
              onChange={handleFileChange}
            />
          </div>

          <button type="submit" className="btn btn-primary" disabled={submitting}>
            <Upload size={16} />
            {submitting ? t('submitting') : latest ? t('resubmitAssignment') : t('submitAssignment')}
          </button>
        </form>
      )}

      {/* Submission History */}
      {submissions.length > 0 && (
        <div className="card card-pad">
          <h4 style={{ fontSize: 16, marginBottom: 14 }}>{t('submissionHistory')}</h4>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {submissions.map((sub) => (
              <div
                key={sub.id}
                style={{
                  padding: 16,
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-hairline)',
                  background: 'var(--bg-inset)',
                }}
              >
                <div className="flex-between" style={{ marginBottom: 10, flexWrap: 'wrap' }}>
                  <div className="flex-gap">
                    <span className="badge badge-navy mono">v{sub.version}</span>
                    {renderStatusBadge(sub.status)}
                  </div>
                  <span className="mono text-muted" style={{ fontSize: 12.5 }}>
                    {formatDateTimeInTz(sub.submitted_at, userTimezone, lang)}
                  </span>
                </div>

                {sub.content_text && (
                  <p style={{ whiteSpace: 'pre-wrap', marginBottom: 10, fontSize: 14.5 }}>{sub.content_text}</p>
                )}

                {sub.file_name && (
                  <button
                    type="button"
                    onClick={() => openAttachment(sub, 'download')}
                    className="btn btn-secondary btn-sm"
                    style={{ marginBottom: 10 }}
                  >
                    <Download size={14} />
                    <FileText size={14} />
                    {sub.file_name}
                  </button>
                )}

                {sub.feedback && (
                  <div
                    style={{
                      marginTop: 8,
                      padding: '10px 12px',
                      borderRadius: 6,
                      background: sub.status === 'APPROVED' ? 'var(--emerald-soft)' : 'var(--crimson-soft)',
                      fontSize: 13.5,
                    }}
                  >
                    <strong>{t('instructorFeedback')}</strong>
                    {sub.grader_name ? ` (${sub.grader_name})` : ''}: {sub.feedback}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
