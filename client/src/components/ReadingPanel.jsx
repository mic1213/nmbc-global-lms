import React, { useEffect, useState } from 'react';
import { BookOpen, Clock } from 'lucide-react';
import { useI18n } from '../i18n/translations.js';
import { apiFetch } from '../utils/api.js';
import { isSystemBoilerplateReading } from '../utils/categoryColors.js';
import { formatDuration } from '../utils/timezone.js';

function renderSimpleMarkdown(text) {
  if (!text) return null;
  const lines = text.split('\n');
  const elements = [];
  let listItems = [];

  const flushList = (keyBase) => {
    if (listItems.length > 0) {
      elements.push(
        <ul key={`ul-${keyBase}`}>
          {listItems.map((item, idx) => (
            <li key={idx} dangerouslySetInnerHTML={{ __html: formatInline(item) }} />
          ))}
        </ul>
      );
      listItems = [];
    }
  };

  const formatInline = (line) =>
    line
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/`(.+?)`/g, '<code class="mono" style="background:#efece4;padding:1px 5px;border-radius:4px;font-size:13px;">$1</code>');

  lines.forEach((raw, idx) => {
    const line = raw.trim();
    if (!line) {
      flushList(idx);
      return;
    }
    if (line.startsWith('### ')) {
      flushList(idx);
      elements.push(<h3 key={idx}>{line.slice(4)}</h3>);
    } else if (line.startsWith('#### ')) {
      flushList(idx);
      elements.push(<h4 key={idx}>{line.slice(5)}</h4>);
    } else if (line.startsWith('- ') || line.startsWith('* ')) {
      listItems.push(line.slice(2));
    } else if (/^\d+\.\s+/.test(line)) {
      listItems.push(line.replace(/^\d+\.\s+/, ''));
    } else if (line.startsWith('> ')) {
      flushList(idx);
      elements.push(
        <blockquote key={idx} dangerouslySetInnerHTML={{ __html: formatInline(line.slice(2)) }} />
      );
    } else {
      flushList(idx);
      elements.push(<p key={idx} dangerouslySetInnerHTML={{ __html: formatInline(line) }} />);
    }
  });
  flushList('end');
  return elements;
}

export default function ReadingPanel({ lesson, onProgressSynced, isActive = true }) {
  const { t } = useI18n();
  const [readingSeconds, setReadingSeconds] = useState(lesson?.progress?.readingSeconds || 0);
  const [isVisible, setIsVisible] = useState(!document.hidden);

  useEffect(() => {
    setReadingSeconds(lesson?.progress?.readingSeconds || 0);
  }, [lesson?.id, lesson?.progress?.readingSeconds]);

  useEffect(() => {
    const onVis = () => setIsVisible(!document.hidden);
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  const counting = Boolean(isVisible && isActive);

  const hasRealReading = Boolean(lesson?.reading_content && !isSystemBoilerplateReading(lesson.reading_content));

  // Record reading hours ONLY while page is visible AND lesson video is actively playing (stops when video pauses!)
  useEffect(() => {
    if (!lesson || !hasRealReading || !counting) return;
    const timer = setInterval(async () => {
      if (document.hidden) return;
      try {
        const res = await apiFetch('/api/progress/reading-heartbeat', {
          method: 'POST',
          body: { lessonId: lesson.id, deltaSeconds: 10 },
        });
        setReadingSeconds(res.readingSeconds || 0);
        if (onProgressSynced && res.courseProgress) {
          onProgressSynced(res.courseProgress);
        }
      } catch {
        // silent retry next tick
      }
    }, 10000);
    return () => clearInterval(timer);
  }, [lesson?.id, hasRealReading, counting]);

  if (!hasRealReading) return null;

  return (
    <section className="card card-pad" style={{ marginTop: 20 }}>
      <div className="flex-between" style={{ paddingBottom: 14, borderBottom: '1px solid var(--border-hairline)', marginBottom: 16, flexWrap: 'wrap' }}>
        <div className="flex-gap">
          <BookOpen size={18} color="var(--navy)" />
          <h3 style={{ fontSize: 17 }}>{t('readingSectionTitle')}</h3>
        </div>
        <div className="flex-gap">
          <span className={`badge ${counting ? 'badge-emerald' : 'badge-neutral'}`}>
            <Clock size={12} />
            {counting ? t('readingActive') : '⏸ 影片暫停・計時已停止'}
          </span>
          <span className="badge badge-navy mono">
            {t('readingLogged')}: {formatDuration(readingSeconds)}
          </span>
        </div>
      </div>

      <div className="reading-prose">{renderSimpleMarkdown(lesson.reading_content)}</div>
    </section>
  );
}
