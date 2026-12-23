import React, { useState } from 'react';
import { Upload, FileText, CheckCircle2, Clock, AlertCircle, Download } from 'lucide-react';
import { useI18n } from '../i18n/translations.js';
import { apiFetch, withAuthQuery } from '../utils/api.js';
import { formatDateTimeInTz } from '../utils/timezone.js';

export default function AssignmentPanel({ course, submissions = [], userTimezone, onSubmitted }) {
  const { lang, t } = useI18n();
  const [contentText, setContentText] = useState('');
  const [file, setFile] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const latest = submissions[0] || null;
  const isApproved = latest?.status === 'APPROVED';

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    if (!contentText.trim() && !file) {
      setError('請輸入作業內容或選擇上傳附件 / Please enter text or attach a file.');
      return;
    }

    setSubmitting(true);
    try {
      const formData = new FormData();
      formData.append('content_text', contentText);
      if (file) formData.append('attachment', file);

      const res = await apiFetch(`/api/assignments/course/${course.id}/submit`, {
        method: 'POST',
        body: formData,
      });
      setContentText('');
      setFile(null);
      setSuccessMsg('作業已成功提交！教務教師批改通過後，系統將自動檢核並核發學分。');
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
          <div style={{ fontSize: 13.5, color: 'var(--ink-secondary)', marginBottom: 14, display: 'flex', alignItems: 'center', gap: 6 }}>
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
          {course.assignment_prompt || '請依據課程內容撰寫學習心得與專題報告。'}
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
              id="assignment-file"
              type="file"
              className="input"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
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
                    {sub.score !== null && sub.score !== undefined && (
                      <span className="badge badge-gold mono">
                        {t('scoreLabel')}: {sub.score} / 100
                      </span>
                    )}
                  </div>
                  <span className="mono text-muted" style={{ fontSize: 12.5 }}>
                    {formatDateTimeInTz(sub.submitted_at, userTimezone, lang)}
                  </span>
                </div>

                {sub.content_text && (
                  <p style={{ whiteSpace: 'pre-wrap', marginBottom: 10, fontSize: 14.5 }}>{sub.content_text}</p>
                )}

                {sub.file_name && (
                  <a
                    href={withAuthQuery(`/api/assignments/${sub.id}/download`)}
                    className="btn btn-secondary btn-sm"
                    style={{ marginBottom: 10 }}
                  >
                    <Download size={14} />
                    <FileText size={14} />
                    {sub.file_name}
                  </a>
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
