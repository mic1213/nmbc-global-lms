import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  ShieldCheck,
  AlertTriangle,
  Play,
  Pause,
  Radio,
  Clock,
  CheckCircle2,
  Lock,
  Maximize2,
  Minimize2,
} from 'lucide-react';
import { useI18n } from '../i18n/translations.js';
import { apiFetch } from '../utils/api.js';
import { formatVideoClock } from '../utils/timezone.js';

/**
 * Protected VideoPlayer supporting:
 * 1) AES-128 Encrypted HLS (.m3u8 + .ts + authenticated key) via hls.js / Safari native HLS
 *    with short-lived signed playback token, anti-fast-forward guard, 1.5x speed cap, 5s heartbeat sync,
 *    right-click disable, and dynamic moving Student ID/Email watermark (persists in Fullscreen!)
 * 2) Direct / Google Drive API Range Stream fallback
 * 3) Google Drive Preview Embed (iframe) with Active Study Timer
 */
export default function VideoPlayer({ lesson, requiredPercent = 80, onProgressSynced, onPlayStateChange }) {
  const { t, lang } = useI18n();
  const stageRef = useRef(null);
  const videoRef = useRef(null);
  const hlsRef = useRef(null);
  const refreshed = useRef(null);
  const mounted = useRef(false);
  const requestNumber = useRef(0);
  const started = useRef(false);
  const [savedAt, setSavedAt] = useState(lesson?.progress?.lastPosition || 0);
  const [resumeAt, setResumeAt] = useState(0);
  const text = (tw, cn, en) => lang === 'en' ? en : lang === 'zh-CN' ? cn : tw;

  const [segments, setSegments] = useState(lesson?.progress?.watchedSegments || []);
  const [maxReached, setMaxReached] = useState(lesson?.progress?.maxReachedPosition || 0);
  const [lessonPct, setLessonPct] = useState(lesson?.progress?.lessonPct || 0);
  const [currentTime, setCurrentTime] = useState(lesson?.progress?.lastPosition || 0);
  const [duration, setDuration] = useState(lesson?.duration_seconds || 30);
  const [syncState, setSyncState] = useState('idle');
  const [antiSkipAlert, setAntiSkipAlert] = useState('');
  const [streamError, setStreamError] = useState('');
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Encrypted HLS & Watermark state
  const [playbackInfo, setPlaybackInfo] = useState(null);
  const [isPlaying, setIsPlaying] = useState(false);

  // Embed mode active-study timer state
  const [embedTimerRunning, setEmbedTimerRunning] = useState(false);

  // Refs for interval tracking
  const segStartRef = useRef(lesson?.progress?.lastPosition || 0);
  const lastWallRef = useRef(Date.now());
  const maxReachedRef = useRef(lesson?.progress?.maxReachedPosition || 0);
  const isCompletedRef = useRef(Boolean(lesson?.progress?.isCompleted));
  const isSnappingRef = useRef(false);

  useEffect(() => {
    setSegments(lesson?.progress?.watchedSegments || []);
    setMaxReached(lesson?.progress?.maxReachedPosition || 0);
    maxReachedRef.current = lesson?.progress?.maxReachedPosition || 0;
    isCompletedRef.current = Boolean(lesson?.progress?.isCompleted);
    setLessonPct(lesson?.progress?.lessonPct || 0);
    setCurrentTime(lesson?.progress?.lastPosition || 0);
    setDuration(lesson?.duration_seconds || 30);
    segStartRef.current = lesson?.progress?.lastPosition || 0;
    lastWallRef.current = Date.now();
    setAntiSkipAlert('');
    setStreamError('');
    setEmbedTimerRunning(false);
    setIsPlaying(false);
    setPlaybackInfo(null);
  }, [lesson?.id]);

  // Notify parent (e.g. ReadingPanel) whenever active playback starts or stops
  useEffect(() => {
    const active =
      lesson?.video_source_type === 'gdrive_embed' && !playbackInfo?.hlsReady
        ? embedTimerRunning
        : isPlaying;
    onPlayStateChange?.(Boolean(active));
    return () => onPlayStateChange?.(false);
  }, [isPlaying, embedTimerRunning, lesson?.video_source_type, playbackInfo?.hlsReady]);

  // Auto-pause embed timer when browser tab becomes hidden
  useEffect(() => {
    const onVis = () => {
      if (document.hidden) {
        setEmbedTimerRunning(false);
        const v = videoRef.current;
        if (v && !v.paused) {
          v.pause();
        }
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  // Fetch short-lived signed playback token + watermark string
  useEffect(() => {
    if (!lesson || lesson.video_source_type === 'none') return;
    let cancelled = false;

    const loadToken = async () => {
      try {
        const info = await apiFetch(`/api/videos/lesson/${lesson.id}/playback-token`, {
          method: 'POST',
        });
        if (!cancelled) setPlaybackInfo(info);
      } catch (err) {
        if (!cancelled) setStreamError(err.message);
      }
    };

    loadToken();
    const refreshTimer = setInterval(loadToken, 10 * 60 * 1000); // refresh before 15m TTL
    return () => {
      cancelled = true;
      clearInterval(refreshTimer);
    };
  }, [lesson?.id, lesson?.video_source_type]);

  // Attach hls.js or native HLS / fallback source when playbackInfo arrives
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !lesson || playbackInfo?.lessonId !== Number(lesson.id)) return;
    if ((lesson.video_source_type === 'gdrive_embed' && !playbackInfo.hlsReady) || lesson.video_source_type === 'none') return;

    const previous = refreshed.current;
    refreshed.current = {
      lessonId: lesson.id,
      time: previous?.time ?? null,
      play: previous?.play ?? false,
    };
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    const fallbackUrl =
      (lesson.video_source_type === 'gdrive_api' || lesson.video_source_type === 'demo_local') && lesson.stream_url
        ? lesson.stream_url + '?pt=' + encodeURIComponent(playbackInfo.playbackToken)
        : lesson.stream_url;

    if (playbackInfo.hlsReady && playbackInfo.playlistUrl) {
      if (Hls.isSupported()) {
        const hls = new Hls({
          enableWorker: false,
          lowLatencyMode: false,
          maxBufferLength: 20,
        });
        hls.loadSource(playbackInfo.playlistUrl);
        hls.attachMedia(v);
        hls.on(Hls.Events.ERROR, (_ev, data) => {
          if (data.fatal) {
            if (data.response?.code === 401) {
              setStreamError(
                text(
                  '播放授權已過期或帳號已在其他裝置登入，請重新整理頁面。',
                  '播放授权已过期或账号已在其他设备登录，请刷新页面。',
                  'Playback session expired. Please refresh the page.'
                )
              );
            } else if (fallbackUrl) {
              hls.destroy();
              hlsRef.current = null;
              v.src = fallbackUrl;
              v.load();
            } else {
              setStreamError(
                text(
                  '影片載入失敗，請重新整理頁面再試。',
                  '视频加载失败，请刷新页面重试。',
                  'Unable to load video. Please refresh and try again.'
                )
              );
            }
          }
        });
        hlsRef.current = hls;
      } else if (v.canPlayType('application/vnd.apple.mpegurl')) {
        // Safari native AES-128 HLS playback
        v.src = playbackInfo.playlistUrl;
        v.load();
      } else if (fallbackUrl) {
        v.src = fallbackUrl;
        v.load();
      } else {
        setStreamError(
          text(
            '您的瀏覽器不支援此影片播放，請改用新版 Chrome / Edge / Safari。',
            '您的浏览器不支持此视频播放，请改用新版 Chrome / Edge / Safari。',
            'Your browser does not support this video format. Please use Chrome, Edge, or Safari.'
          )
        );
      }
    } else if (fallbackUrl) {
      v.src = fallbackUrl;
      v.load();
    }

    return () => {
      // Capture position before hls.destroy() detaches and resets the element.
      if (v.readyState && refreshed.current) {
        refreshed.current.time = v.currentTime;
        refreshed.current.play = !v.paused;
      }
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, [lesson?.id, playbackInfo?.playlistUrl, playbackInfo?.hlsReady,
      (lesson?.video_source_type === 'gdrive_api' || lesson?.video_source_type === 'demo_local') ? playbackInfo?.playbackToken : null]);

  // Listen to fullscreen state so watermark stays overlaid in fullscreen
  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleProtectedFullscreen = async () => {
    const el = stageRef.current;
    if (!el) return;
    try {
      if (!document.fullscreenElement) {
        await el.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // ignore if unsupported
    }
  };

  const sendVideoHeartbeat = async (explicitEnd = null, v = videoRef.current) => {
    if (!v || !lesson || !started.current || !v.readyState || v.seeking || isSnappingRef.current) return;
    const nowPos = explicitEnd !== null ? explicitEnd : v.currentTime;
    const startPos = segStartRef.current;
    const elapsedWall = Math.max(0.5, (Date.now() - lastWallRef.current) / 1000);

    if (nowPos <= startPos || !Number.isFinite(nowPos)) return;
    // Advance before awaiting the response so pause/pagehide cannot count a segment twice.
    const seq = ++requestNumber.current;
    segStartRef.current = nowPos;
    lastWallRef.current = Date.now();
    if (mounted.current) setSyncState('syncing');
    try {
      const res = await apiFetch('/api/progress/video-heartbeat', {
        method: 'POST', keepalive: true,
        body: {
          lessonId: lesson.id,
          segmentStart: Number(startPos.toFixed(2)),
          segmentEnd: Number(nowPos.toFixed(2)),
          currentPosition: Number(nowPos.toFixed(2)),
          durationSeconds: v.duration && Number.isFinite(v.duration) ? Math.round(v.duration) : duration,
          elapsedWallSeconds: Number(elapsedWall.toFixed(2)),
          playbackRate: v.playbackRate || 1.0,
          mode: 'video',
        },
      });
      if (!mounted.current || seq !== requestNumber.current) return;
      setSavedAt(res.lastPosition);
      setSegments(res.watchedSegments || []);
      setMaxReached(res.maxReachedPosition || 0);
      maxReachedRef.current = Math.max(maxReachedRef.current, res.maxReachedPosition || 0);
      const updatedLesson = res.courseProgress?.lessons?.find((l) => l.lessonId === lesson.id);
      if (updatedLesson) {
        setLessonPct(updatedLesson.lessonPct);
        if (updatedLesson.isCompleted) isCompletedRef.current = true;
      }
      setSyncState('synced');
      if (onProgressSynced && res.courseProgress) {
        onProgressSynced(res.courseProgress);
      }
    } catch {
      if (mounted.current && seq === requestNumber.current) {
        setSyncState('failed');
        // Permit a retry of the same window after a network interruption.
        if (segStartRef.current === nowPos && !v.seeking) {
          segStartRef.current = startPos;
          lastWallRef.current -= elapsedWall * 1000;
        }
      }
    }
  };

  useLayoutEffect(() => {
    mounted.current = true;
    const v = videoRef.current;
    const flush = () => { if (v) sendVideoHeartbeat(null, v); };
    window.addEventListener('pagehide', flush);
    window.addEventListener('online', flush);
    return () => {
      mounted.current = false;
      window.removeEventListener('pagehide', flush);
      window.removeEventListener('online', flush);
      flush();
    };
  }, [lesson?.id, playbackInfo?.hlsReady && lesson?.video_source_type === 'gdrive_embed']);

  // Periodic 5-second heartbeat while video is playing
  useEffect(() => {
    if (!lesson || lesson.video_source_type === 'none') return;
    const timer = setInterval(() => {
      const v = videoRef.current;
      if (v && !v.paused && !v.ended) {
        sendVideoHeartbeat();
      }
    }, 5000);
    return () => clearInterval(timer);
  }, [lesson?.id, lesson?.video_source_type]);

  // Active-focus study timer for Google Drive Embed iframe mode
  useEffect(() => {
    if (playbackInfo?.hlsReady || !embedTimerRunning || !lesson || lesson.video_source_type !== 'gdrive_embed') return;
    const timer = setInterval(async () => {
      if (document.hidden) return;
      setSyncState('syncing');
      try {
        const res = await apiFetch('/api/progress/video-heartbeat', {
          method: 'POST',
          body: {
            lessonId: lesson.id,
            elapsedWallSeconds: 5,
            mode: 'embed_study',
          },
        });
        const updatedLesson = res.courseProgress?.lessons?.find((l) => l.lessonId === lesson.id);
        if (updatedLesson) setLessonPct(updatedLesson.lessonPct);
        setSyncState('synced');
        if (onProgressSynced && res.courseProgress) {
          onProgressSynced(res.courseProgress);
        }
      } catch {
        setSyncState('idle');
      }
    }, 5000);
    return () => clearInterval(timer);
  }, [embedTimerRunning, lesson?.id, lesson?.video_source_type, playbackInfo?.hlsReady]);

  if (!lesson) {
    return null;
  }

  if (lesson.video_source_type === 'none') {
    return (
      <div className="card card-pad" style={{ background: '#142236', color: '#e2e8f0', textAlign: 'center', padding: '44px 24px' }}>
        <div style={{ fontSize: 34, marginBottom: 10 }}>🎞️</div>
        <h3 style={{ color: '#f4d28b', fontSize: 18, marginBottom: 8 }}>本單元課程影片候補中</h3>
        <p style={{ fontSize: 13.5, color: '#cbd5e1', maxWidth: 480, margin: '0 auto', lineHeight: 1.7 }}>
          {text('課程影片尚未上架，請靜候學院通知或依實體面授課表上課。', '课程视频尚未上架，请静候学院通知或依实体面授课表上课。', 'Lecture video is coming soon.')}
        </p>
      </div>
    );
  }

  // Mode B: Google Drive Preview Embed (iframe)
  if (lesson.video_source_type === 'gdrive_embed' && !playbackInfo?.hlsReady) {
    return (
      <div className="card" style={{ overflow: 'hidden' }} onContextMenu={(e) => e.preventDefault()}>
        <div className="video-stage" ref={stageRef}>
          <div className="video-frame-wrap">
            {lesson.gdrive_embed_url ? (
              <iframe
                src={lesson.gdrive_embed_url}
                allow="autoplay; fullscreen"
                allowFullScreen
                title={lesson.title_zh_tw}
              />
            ) : (
              <div style={{ padding: 48, textAlign: 'center', color: '#cfd8e3' }}>
                Google Drive File ID 未設定
              </div>
            )}
            {playbackInfo?.watermarkText && (
              <div className="dynamic-watermark" aria-hidden="true">
                {playbackInfo.watermarkText}
              </div>
            )}
          </div>
          <div className="video-telemetry-bar">
            <div className="flex-gap">
              <Radio size={15} color={embedTimerRunning ? '#4ad4a0' : '#94a3b8'} />
              <span>{t('embedModeBadge')}</span>
            </div>
            <div className="flex-gap">
              <span className="mono" style={{ fontWeight: 600, color: '#f3c874' }}>
                {lessonPct}% / {requiredPercent}%
              </span>
              <button
                type="button"
                className={`btn btn-sm ${embedTimerRunning ? 'btn-secondary' : 'btn-emerald'}`}
                onClick={() => setEmbedTimerRunning((v) => !v)}
              >
                {embedTimerRunning ? <Pause size={14} /> : <Play size={14} />}
                {embedTimerRunning ? t('embedTimerPause') : t('embedTimerStart')}
              </button>
            </div>
          </div>
        </div>
        <div style={{ padding: '10px 16px', background: 'var(--bg-inset)', borderTop: '1px solid var(--border-hairline)', fontSize: 12.5, color: 'var(--ink-secondary)', fontWeight: 600 }}>
          🔒 {text('僅供學院學生上課使用 請勿轉載', '仅供学院学生上课使用 请勿转载', 'For Academy students only. Do not redistribute.')}
        </div>
      </div>
    );
  }

  const badgeLabel = text('課程影片播放', '课程视频播放', 'Course Video');

  const handleLoadedMetadata = () => {
    const v = videoRef.current;
    if (!v) return;
    if (Number.isFinite(v.duration) && v.duration > 0) {
      setDuration(Math.round(v.duration));
    }
    const saved = refreshed.current?.time ?? lesson.progress?.lastPosition ?? 0;
    const target = isCompletedRef.current ? saved : Math.min(saved, maxReachedRef.current);
    const length = Number.isFinite(v.duration) ? v.duration : duration;
    const position = target > 0 && target < length - 0.25 ? target : 0;
    if (position) v.currentTime = position;
    segStartRef.current = position;
    setCurrentTime(position);
    if (!started.current) setResumeAt(position);
    if (refreshed.current?.play) {
      refreshed.current.play = false;
      v.play().catch(() => {});
    }
  };

  const handleTimeUpdate = () => {
    const v = videoRef.current;
    if (!v || isSnappingRef.current) return;
    const cur = v.currentTime;
    setCurrentTime(cur);

    if (!isCompletedRef.current && cur > maxReachedRef.current + 2.5) {
      isSnappingRef.current = true;
      v.currentTime = maxReachedRef.current;
      segStartRef.current = maxReachedRef.current;
      setAntiSkipAlert(t('antiSkipBlocked'));
      setTimeout(() => {
        isSnappingRef.current = false;
      }, 250);
      return;
    }

    if (cur > maxReachedRef.current && cur <= maxReachedRef.current + 2.5) {
      maxReachedRef.current = cur;
      setMaxReached(cur);
    }
  };

  const handleSeeking = () => {
    const v = videoRef.current;
    if (!v || isSnappingRef.current) return;
    if (!isCompletedRef.current && v.currentTime > maxReachedRef.current + 2.0) {
      isSnappingRef.current = true;
      v.currentTime = maxReachedRef.current;
      segStartRef.current = maxReachedRef.current;
      setAntiSkipAlert(t('antiSkipBlocked'));
      setTimeout(() => {
        isSnappingRef.current = false;
      }, 250);
    } else {
      segStartRef.current = v.currentTime;
      lastWallRef.current = Date.now();
    }
  };

  const handleRateChange = () => {
    const v = videoRef.current;
    if (v && v.playbackRate > 1.5) {
      v.playbackRate = 1.5;
    }
  };

  const handlePlay = () => {
    started.current = true;
    setResumeAt(0);
    const v = videoRef.current;
    if (v) {
      segStartRef.current = v.currentTime;
      lastWallRef.current = Date.now();
    }
    setIsPlaying(true);
    setAntiSkipAlert('');
  };

  const handleManualPlayClick = () => {
    const v = videoRef.current;
    if (!v) return;
    v.play().catch((err) => {
      setStreamError(`瀏覽器阻擋播放或串流載入失敗：${err?.message || '請點擊下方播放器控制列播放'}`);
    });
  };

  const posterUrl = lesson.stream_url?.includes('corinthians-1-part1')
    ? '/poster-cor-1.png'
    : lesson.stream_url?.includes('corinthians-1-part2')
    ? '/poster-cor-2.png'
    : lesson.stream_url?.includes('corinthians-1-part3')
    ? '/poster-cor-3.png'
    : undefined;

  return (
    <div className="card" style={{ overflow: 'hidden' }} onContextMenu={(e) => e.preventDefault()}>
      <div className="video-stage" ref={stageRef}>
        <div className="video-frame-wrap">
          {streamError ? (
            <div style={{ padding: 48, textAlign: 'center', color: '#f3c874' }}>
              <AlertTriangle size={28} style={{ marginBottom: 10 }} />
              <div style={{ fontWeight: 600, marginBottom: 6 }}>{text('影片載入失敗', '视频加载失败', 'Unable to Load Video')}</div>
              <div style={{ fontSize: 13, color: '#cbd5e1', maxWidth: 480, margin: '0 auto' }}>
                {streamError}
              </div>
            </div>
          ) : (
            <video
              key={lesson.id}
              ref={videoRef}
              controls
              preload="auto"
              poster={posterUrl}
              controlsList="nodownload noremoteplayback"
              disablePictureInPicture
              playsInline
              onContextMenu={(e) => e.preventDefault()}
              onLoadedMetadata={handleLoadedMetadata}
              onTimeUpdate={handleTimeUpdate}
              onSeeking={handleSeeking}
              onRateChange={handleRateChange}
              onPlay={handlePlay}
              onPlaying={() => setIsPlaying(true)}
              onWaiting={() => setIsPlaying(false)}
              onStalled={() => setIsPlaying(false)}
              onPause={() => {
                setIsPlaying(false);
                sendVideoHeartbeat();
              }}
              onEnded={() => {
                setIsPlaying(false);
                sendVideoHeartbeat(videoRef.current?.duration || duration);
              }}
            />
          )}

          {/* Clickable Center Play Button before playback starts */}
          {!isPlaying && !streamError && (
            <button
              type="button"
              className="video-play-overlay"
              onClick={handleManualPlayClick}
              aria-label={text('播放課程影片', '播放课程视频', 'Play lecture video')}
            >
              <span className="video-play-circle">
                <Play size={28} fill="#ffffff" color="#ffffff" style={{ marginLeft: 3 }} />
              </span>
              <span style={{ fontSize: 13, fontWeight: 600, background: 'rgba(13,22,36,0.72)', padding: '4px 12px', borderRadius: 999 }}>
                {text('點擊開始播放課程影片', '点击开始播放课程视频', 'Click to play lecture')}
              </span>
            </button>
          )}

          {/* Top 10% Semi-Transparent Watermark (persists in Fullscreen!) */}
          {playbackInfo?.watermarkText && !streamError && (
            <div className="dynamic-watermark" aria-hidden="true">
              {playbackInfo.watermarkText}
            </div>
          )}
        </div>

        <div className="video-telemetry-bar">
          <div className="flex-gap">
            {playbackInfo?.hlsReady ? <Lock size={15} color="#4ad4a0" /> : <ShieldCheck size={15} color="#4ad4a0" />}
            <span>{badgeLabel}</span>
          </div>
          <div className="flex-gap" style={{ flexWrap: 'wrap' }}>
            <span
              className="badge"
              style={{
                background: isPlaying ? 'rgba(62,181,138,0.22)' : 'rgba(148,163,184,0.2)',
                color: isPlaying ? '#6ee7b7' : '#cbd5e1',
              }}
            >
              {isPlaying
                ? text('● 播放計時中', '● 播放计时中', '● Playing')
                : text('⏸ 已暫停', '⏸ 已暂停', '⏸ Paused')}
            </span>
            <span className="mono">
              {formatVideoClock(currentTime)} / {formatVideoClock(duration)}
            </span>
            <span
              className="badge"
              style={{
                background: lessonPct >= requiredPercent ? 'rgba(62,181,138,0.22)' : 'rgba(243,200,116,0.2)',
                color: lessonPct >= requiredPercent ? '#6ee7b7' : '#f5d08a',
              }}
            >
              {lessonPct >= requiredPercent ? <CheckCircle2 size={12} /> : <Clock size={12} />}
              {lessonPct}% / {requiredPercent}%
            </span>
            <button
              type="button"
              className="btn btn-sm"
              style={{ background: 'rgba(255,255,255,0.1)', color: '#e2e8f0', padding: '4px 8px' }}
              onClick={toggleProtectedFullscreen}
              title={text('全螢幕播放', '全屏播放', 'Fullscreen')}
            >
              {isFullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
            </button>
            <span style={{ fontSize: 12, color: syncState === 'synced' ? '#6ee7b7' : '#94a3b8' }}>
              {syncState === 'syncing' ? t('syncing') : syncState === 'synced'
                ? text('已同步至 ', '已同步至 ', 'Saved at ') + formatVideoClock(savedAt)
                : syncState === 'failed' ? text('同步失敗，請檢查網路', '同步失败，请检查网络', 'Sync failed. Check your connection.')
                : resumeAt > 0 ? text('從上次位置繼續 ', '从上次位置继续 ', 'Resume at ') + formatVideoClock(resumeAt) : ''}
            </span>
          </div>
        </div>
      </div>

      {/* Watched Segments Coverage Map & Usage Notice */}
      <div style={{ padding: '10px 16px', background: 'var(--bg-inset)', borderTop: '1px solid var(--border-hairline)' }}>
        <div className="flex-between" style={{ fontSize: 12.5, color: 'var(--ink-secondary)', flexWrap: 'wrap', gap: 6 }}>
          <span style={{ fontWeight: 600 }}>
            🔒 {text('僅供學院學生上課使用 請勿轉載', '仅供学院学生上课使用 请勿转载', 'For Academy students only. Do not redistribute.')}
          </span>
        </div>
        <div className="segment-map" title="Watched video intervals (green)">
          {segments.map(([s, e], idx) => {
            const left = Math.min(100, (s / Math.max(1, duration)) * 100);
            const width = Math.max(0.8, ((e - s) / Math.max(1, duration)) * 100);
            return (
              <div
                key={idx}
                className="segment-chunk"
                style={{ left: `${left}%`, width: `${Math.min(100 - left, width)}%` }}
              />
            );
          })}
          <div
            className="segment-cursor"
            style={{ left: `${Math.min(99, (currentTime / Math.max(1, duration)) * 100)}%` }}
          />
        </div>

        {antiSkipAlert && (
          <div className="alert-crimson" style={{ marginTop: 10, display: 'flex', alignItems: 'center', gap: 8 }}>
            <AlertTriangle size={16} />
            <span>{antiSkipAlert}</span>
          </div>
        )}
      </div>
    </div>
  );
}
