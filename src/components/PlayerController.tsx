import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import { apiUrl } from '../api';
import {
  ArrowLeft,
  ListMusic,
  Maximize2,
  Minimize2,
  Pause,
  PictureInPicture2,
  Play,
  Radio,
  Search,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { MediaItem, WatchProgressEntry } from '../types';
import { MediaLogo } from './MediaArtwork';

type EngineMode = 'hls' | 'direct' | 'remux' | 'transcode' | 'audio';

interface PlayerControllerProps {
  item: MediaItem | null;
  minimized: boolean;
  channels: MediaItem[];
  autoFallback: boolean;
  autoPlayNext: boolean;
  savedProgress?: WatchProgressEntry;
  nextEpisode?: MediaItem | null;
  onMinimize: () => void;
  onExpand: () => void;
  onClose: () => void;
  onSelectChannel: (item: MediaItem) => void;
  onZapChannel?: (delta: 1 | -1) => void;
  onSaveProgress: (item: MediaItem, positionSec: number, durationSec: number) => void;
}

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '00:00';
  const s = Math.floor(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function appendProxyHeaders(base: string, ref?: string, ua?: string): string {
  let out = base;
  if (ref) out += `&ref=${encodeURIComponent(ref)}`;
  if (ua) out += `&ua=${encodeURIComponent(ua)}`;
  return out;
}

function getDefaultEngineMode(item: MediaItem | null, signalUrl?: string): EngineMode {
  if (!item) return 'direct';
  if (item.kind === 'radio') return 'direct';
  if (item.kind === 'live') {
    const u = (signalUrl || item.url || '').toLowerCase();
    const isHls = u.includes('.m3u8') || u.includes('smil:') || u.includes('/hls/');
    return isHls ? 'hls' : 'remux';
  }
  return 'direct';
}

export const PlayerController: React.FC<PlayerControllerProps> = ({
  item,
  minimized,
  channels,
  autoFallback,
  autoPlayNext,
  savedProgress,
  nextEpisode,
  onMinimize,
  onExpand,
  onClose,
  onSelectChannel,
  onZapChannel,
  onSaveProgress,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const hudTimerRef = useRef<number | null>(null);
  const pendingSeekRef = useRef<number>(0);

  const [signalIndex, setSignalIndex] = useState(0);
  const [modeOverride, setModeOverride] = useState<{
    itemId: string;
    signalIdx: number;
    mode: EngineMode;
  } | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [hudVisible, setHudVisible] = useState(true);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerQuery, setDrawerQuery] = useState('');
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [seekOffset, setSeekOffset] = useState(0);
  const [activeSubUrl, setActiveSubUrl] = useState<string>('');

  useEffect(() => {
    if (!item) return;
    setSignalIndex(0);
    setModeOverride(null);
    setSeekOffset(0);
    setCurrentTime(0);
    setDuration(0);
    setStatusNotice(null);
    setDrawerOpen(false);
    setDrawerQuery('');
    setHudVisible(true);
    setActiveSubUrl('');
  }, [item]);

  const activeSignal =
    item?.signals[signalIndex] ||
    (item ? { label: 'Sinal 1', url: item.url, referrer: item.referrer, userAgent: item.userAgent } : null);

  const engineMode: EngineMode =
    modeOverride && item && modeOverride.itemId === item.id && modeOverride.signalIdx === signalIndex
      ? modeOverride.mode
      : getDefaultEngineMode(item, activeSignal?.url);

  const setEngineMode = useCallback(
    (mode: EngineMode) => {
      if (!item) return;
      setModeOverride({ itemId: item.id, signalIdx: signalIndex, mode });
    },
    [item, signalIndex]
  );

  const drawerChannels = useMemo(() => {
    const q = drawerQuery.trim().toLowerCase();
    const healthy = channels.filter((c) => c.health !== 'offline');
    if (q) {
      return healthy
        .filter((c) => c.title.toLowerCase().includes(q) || c.category.toLowerCase().includes(q))
        .sort((a, b) => (a.country === 'BR' ? 0 : 1) - (b.country === 'BR' ? 0 : 1))
        .slice(0, 80);
    }
    if (item) {
      const sameGroup = healthy.filter(
        (c) => c.category === item.category && c.country === item.country
      );
      const rest = healthy.filter(
        (c) => c.category !== item.category || c.country !== item.country
      );
      return [...sameGroup, ...rest].slice(0, 80);
    }
    return healthy.slice(0, 80);
  }, [channels, drawerQuery, item]);

  const triggerFallback = useCallback(
    (reason: string) => {
      if (!item || !autoFallback) {
        setStatusNotice(reason);
        return;
      }

      if (signalIndex + 1 < item.signals.length) {
        const nextIdx = signalIndex + 1;
        setSignalIndex(nextIdx);
        setStatusNotice(`Alternando automaticamente para ${item.signals[nextIdx].label}...`);
        return;
      }

      if (item.kind === 'radio' && engineMode !== 'audio') {
        setEngineMode('audio');
        setStatusNotice('Convertendo áudio via FFmpeg local...');
        return;
      }

      if (engineMode !== 'remux' && engineMode !== 'transcode') {
        setSeekOffset(Math.floor(videoRef.current?.currentTime || 0));
        setEngineMode('remux');
        setStatusNotice('Ativando remux FFmpeg para compatibilidade...');
        return;
      }

      if (engineMode === 'remux') {
        setEngineMode('transcode');
        setStatusNotice('Ativando transcodificação H.264/AAC...');
        return;
      }

      setStatusNotice(reason);
    },
    [item, autoFallback, signalIndex, engineMode, setEngineMode]
  );

  // Preservar volume escolhido pelo usuário ao trocar de canal ou motor
  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.volume = muted ? 0 : volume;
    }
  }, [item, engineMode, volume, muted]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v || !v.textTracks) return;
    for (let i = 0; i < v.textTracks.length; i++) {
      v.textTracks[i].mode = activeSubUrl ? 'showing' : 'hidden';
    }
  }, [activeSubUrl, item]);

  useEffect(() => {
    const video = videoRef.current;
    if (!item || !activeSignal || !video) return;

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    const targetUrl = activeSignal.url;
    const ref = activeSignal.referrer || item.referrer;
    const ua = activeSignal.userAgent || item.userAgent;
    let cancelled = false;

    if (engineMode === 'hls') {
      const hlsSrc = apiUrl(appendProxyHeaders(`/api/proxy/hls?url=${encodeURIComponent(targetUrl)}`, ref, ua));
      if (Hls.isSupported()) {
        let netRetries = 0;
        let mediaRetries = 0;
        const hls = new Hls({
          enableWorker: true,
          lowLatencyMode: false,
          liveSyncDurationCount: 4,
          liveMaxLatencyDurationCount: 10,
          maxBufferLength: 60,
          maxMaxBufferLength: 120,
          backBufferLength: 30,
          abrBandWidthFactor: 0.75,
          manifestLoadingMaxRetry: 4,
          levelLoadingMaxRetry: 4,
          fragLoadingMaxRetry: 6,
          fragLoadingRetryDelay: 800,
          manifestLoadingTimeOut: 15000,
          fragLoadingTimeOut: 15000,
        });
        hlsRef.current = hls;
        hls.loadSource(hlsSrc);
        hls.attachMedia(video);

        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          if (!cancelled) {
            setStatusNotice(null);
            video.play().catch(() => {});
          }
        });

        hls.on(Hls.Events.ERROR, (_, data) => {
          if (data.fatal && !cancelled) {
            const httpCode = Number(data.response?.code || 0);
            if (httpCode >= 400) {
              triggerFallback(`Sinal indisponível (HTTP ${httpCode}).`);
              return;
            }
            if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
              if (netRetries < 1) {
                netRetries++;
                setStatusNotice('Reconectando stream...');
                hls.startLoad();
              } else {
                triggerFallback('Sinal indisponível no momento.');
              }
            } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
              if (mediaRetries < 1) {
                mediaRetries++;
                hls.recoverMediaError();
              } else {
                triggerFallback('Erro ao decodificar stream HLS.');
              }
            } else {
              triggerFallback('Erro ao decodificar stream HLS.');
            }
          }
        });
      } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
        video.src = hlsSrc;
        video.play().catch(() => {});
      }
    } else if (engineMode === 'direct') {
      video.src = apiUrl(appendProxyHeaders(`/api/proxy/stream?url=${encodeURIComponent(targetUrl)}`, ref, ua));
      video.load();
      video.play().catch(() => {});
    } else {
      video.src = appendProxyHeaders(
        apiUrl(`/api/proxy/transcode?url=${encodeURIComponent(targetUrl)}&mode=${engineMode}&start=${seekOffset}`),
        ref,
        ua
      );
      video.load();
      video.play().catch(() => {});
    }

    if ('mediaSession' in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: item.title,
        artist: item.seriesTitle || item.category,
      });
    }

    return () => {
      cancelled = true;
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, [item, activeSignal, engineMode, seekOffset, triggerFallback]);

  // Watchdog de congelamento (stall) para TV ao vivo
  useEffect(() => {
    const video = videoRef.current;
    if (!item || item.kind !== 'live' || !video) return;

    let lastTime = video.currentTime;
    let stalledMs = 0;
    let nudged = false;

    const timer = window.setInterval(() => {
      if (video.paused || video.ended) {
        stalledMs = 0;
        return;
      }
      if (Math.abs(video.currentTime - lastTime) > 0.05) {
        lastTime = video.currentTime;
        stalledMs = 0;
        nudged = false;
        return;
      }
      stalledMs += 1500;
      if (stalledMs >= 7500 && !nudged) {
        nudged = true;
        setStatusNotice('Buffer instável — reconectando...');
        hlsRef.current?.startLoad();
      } else if (stalledMs >= 13500) {
        stalledMs = 0;
        nudged = false;
        triggerFallback('Sinal instável — trocando fonte...');
      }
    }, 1500);

    return () => window.clearInterval(timer);
  }, [item, activeSignal, engineMode, triggerFallback]);

  useEffect(() => {
    const video = videoRef.current;
    if (!item || !video || !savedProgress) return;
    if (item.kind !== 'movie' && item.kind !== 'episode') return;
    if (savedProgress.positionSec < 5) return;

    const onMeta = () => {
      if (
        engineMode === 'direct' &&
        Number.isFinite(video.duration) &&
        savedProgress.positionSec < video.duration - 10
      ) {
        video.currentTime = savedProgress.positionSec;
      }
    };
    video.addEventListener('loadedmetadata', onMeta, { once: true });
    return () => video.removeEventListener('loadedmetadata', onMeta);
  }, [item, savedProgress, engineMode]);

  useEffect(() => {
    if (!item || (item.kind !== 'movie' && item.kind !== 'episode')) return;
    const id = window.setInterval(() => {
      const v = videoRef.current;
      if (v && !v.paused && Number.isFinite(v.currentTime) && v.currentTime > 2) {
        onSaveProgress(item, v.currentTime + seekOffset, v.duration || 0);
      }
    }, 5000);
    return () => window.clearInterval(id);
  }, [item, seekOffset, onSaveProgress]);

  const bumpHud = useCallback(() => {
    setHudVisible(true);
    if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current);
    hudTimerRef.current = window.setTimeout(() => {
      setHudVisible(false);
    }, 3200);
  }, []);

  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) v.play().catch(() => {});
    else v.pause();
  }, []);

  const toggleFullscreen = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else el.requestFullscreen().catch(() => {});
  }, []);

  const togglePiP = useCallback(async () => {
    const v = videoRef.current;
    if (!v) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if (document.pictureInPictureEnabled) {
        await v.requestPictureInPicture();
      }
    } catch {
      // PiP indisponível
    }
  }, []);

  useEffect(() => {
    if (!item || minimized) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.key === ' ') {
        e.preventDefault();
        togglePlay();
      } else if (e.key.toLowerCase() === 'f') {
        toggleFullscreen();
      } else if (e.key.toLowerCase() === 'm') {
        setMuted((prev) => !prev);
      } else if (e.key.toLowerCase() === 'p') {
        togglePiP();
      } else if (e.key.toLowerCase() === 'c') {
        setDrawerOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        if (drawerOpen) setDrawerOpen(false);
        else onMinimize();
      } else if (e.key === 'ArrowRight' && videoRef.current) {
        videoRef.current.currentTime += 10;
      } else if (e.key === 'ArrowLeft' && videoRef.current) {
        videoRef.current.currentTime = Math.max(0, videoRef.current.currentTime - 10);
      } else if ((e.key === 'PageUp' || e.keyCode === 427) && item.kind === 'live') {
        onZapChannel?.(1);
      } else if ((e.key === 'PageDown' || e.keyCode === 428) && item.kind === 'live') {
        onZapChannel?.(-1);
      }
      bumpHud();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [item, minimized, drawerOpen, togglePlay, toggleFullscreen, togglePiP, onMinimize, onZapChannel, bumpHud]);

  if (!item) return null;

  const isVod = item.kind === 'movie' || item.kind === 'episode';

  return (
    <div
      ref={containerRef}
      className={minimized ? 'mini-player' : 'player-overlay'}
      onMouseMove={!minimized ? bumpHud : undefined}
    >
      <div
        className="player-video-stage"
        style={minimized ? { height: item.kind === 'radio' ? 76 : 196 } : undefined}
        onDoubleClick={!minimized ? toggleFullscreen : onExpand}
      >
        <video
          ref={videoRef}
          crossOrigin="anonymous"
          playsInline
          muted={muted}
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
          onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
          onLoadedMetadata={(e) => {
            setDuration(e.currentTarget.duration);
            if (pendingSeekRef.current > 2 && item.kind !== 'live' && item.kind !== 'radio') {
              e.currentTarget.currentTime = pendingSeekRef.current;
              pendingSeekRef.current = 0;
            }
          }}
          onError={() => triggerFallback('Falha ao reproduzir stream.')}
          onEnded={() => {
            if (autoPlayNext && nextEpisode) {
              onSelectChannel(nextEpisode);
            }
          }}
          style={
            item.kind === 'radio'
              ? { position: 'absolute', width: 1, height: 1, opacity: 0, pointerEvents: 'none' }
              : undefined
          }
        >
          {activeSubUrl && (
            <track kind="subtitles" src={apiUrl(activeSubUrl)} srcLang="pt" label="Português" default />
          )}
        </video>

        {item.kind === 'radio' && (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 16,
              padding: minimized ? 12 : 36,
              textAlign: 'center',
            }}
          >
            <div style={{ width: minimized ? 44 : 110, height: minimized ? 44 : 110 }}>
              <MediaLogo src={item.logo} title={item.title} icon="radio" />
            </div>
            {!minimized && (
              <>
                <div style={{ fontFamily: 'var(--font-display)', fontSize: '1.5rem', fontWeight: 700 }}>
                  {item.title}
                </div>
                <div className="pill-meta">
                  <Radio size={14} color="var(--accent)" />
                  Transmissão de Rádio ao Vivo
                </div>
              </>
            )}
          </div>
        )}

        {!minimized && (
          <div className={`player-hud-top ${hudVisible ? '' : 'player-hud-hidden'}`}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <button type="button" className="icon-btn" onClick={onMinimize} title="Voltar (Esc)">
                <ArrowLeft size={18} />
              </button>
              <div>
                <div style={{ fontFamily: 'var(--font-display)', fontWeight: 700, fontSize: '1.08rem' }}>
                  {item.title}
                </div>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                  {item.seriesTitle || item.category}
                  {statusNotice ? ` · ${statusNotice}` : ''}
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {item.signals.length > 1 && item.signals.length <= 4 &&
                item.signals.map((sig, idx) => (
                  <button
                    key={sig.url}
                    type="button"
                    className={`chip-btn ${idx === signalIndex ? 'active' : ''}`}
                    onClick={() => {
                      if (item.kind !== 'live' && item.kind !== 'radio') pendingSeekRef.current = currentTime;
                      setSignalIndex(idx);
                    }}
                  >
                    {sig.label}
                  </button>
                ))}

              {item.signals.length > 4 && (
                <select
                  aria-label="Selecionar fonte do addon"
                  value={signalIndex}
                  onChange={(e) => {
                    if (item.kind !== 'live' && item.kind !== 'radio') pendingSeekRef.current = currentTime;
                    setSignalIndex(Number(e.target.value));
                  }}
                  style={{
                    maxWidth: 230,
                    background: 'rgba(16, 22, 31, 0.9)',
                    border: '1px solid var(--border-subtle)',
                    borderRadius: 10,
                    padding: '6px 10px',
                    fontSize: '0.8rem',
                  }}
                >
                  {item.signals.map((sig, idx) => (
                    <option key={`${sig.url}-${idx}`} value={idx}>
                      {sig.label}
                    </option>
                  ))}
                </select>
              )}

              {item.subtitles && item.subtitles.length > 0 && (
                <select
                  aria-label="Legendas PT-BR"
                  value={activeSubUrl}
                  onChange={(e) => setActiveSubUrl(e.target.value)}
                  style={{
                    background: 'rgba(16, 22, 31, 0.9)',
                    border: '1px solid var(--border-subtle)',
                    borderRadius: 10,
                    padding: '6px 10px',
                    fontSize: '0.8rem',
                  }}
                >
                  <option value="">Sem legenda</option>
                  {item.subtitles.map((sub) => (
                    <option key={sub.id} value={sub.url}>
                      {sub.label}
                    </option>
                  ))}
                </select>
              )}

              {item.kind !== 'radio' && (
                <select
                  aria-label="Modo de decodificação"
                  value={engineMode}
                  onChange={(e) => setEngineMode(e.target.value as EngineMode)}
                  style={{
                    background: 'rgba(16, 22, 31, 0.9)',
                    border: '1px solid var(--border-subtle)',
                    borderRadius: 10,
                    padding: '6px 10px',
                    fontSize: '0.8rem',
                  }}
                >
                  {item.kind === 'live' && <option value="hls">Motor HLS</option>}
                  <option value="direct">Direto</option>
                  <option value="remux">FFmpeg Remux</option>
                  <option value="transcode">FFmpeg Transcode</option>
                </select>
              )}

              <button
                type="button"
                className="btn-secondary"
                style={{ padding: '7px 12px', fontSize: '0.82rem' }}
                onClick={() => setDrawerOpen((prev) => !prev)}
              >
                <ListMusic size={15} />
                Canais
              </button>
            </div>
          </div>
        )}

        {!minimized && (
          <div className={`player-hud-bottom ${hudVisible ? '' : 'player-hud-hidden'}`}>
            {isVod && Number.isFinite(duration) && duration > 0 && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <span className="tabular-nums" style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                  {formatTime(currentTime + seekOffset)}
                </span>
                <input
                  type="range"
                  min={0}
                  max={duration}
                  value={Math.min(currentTime + seekOffset, duration)}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    if (engineMode === 'remux' || engineMode === 'transcode') {
                      setSeekOffset(Math.floor(val));
                      setCurrentTime(0);
                    } else {
                      if (videoRef.current) videoRef.current.currentTime = val;
                      setCurrentTime(val);
                    }
                  }}
                  style={{ flex: 1, accentColor: 'var(--accent)', cursor: 'pointer' }}
                />
                <span className="tabular-nums" style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                  {formatTime(duration)}
                </span>
              </div>
            )}

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <button type="button" className="btn-primary" style={{ padding: '8px 16px' }} onClick={togglePlay}>
                  {isPlaying ? <Pause size={16} /> : <Play size={16} fill="currentColor" />}
                  {isPlaying ? 'Pausar' : 'Reproduzir'}
                </button>

                {item.kind === 'live' && onZapChannel && (
                  <>
                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ padding: '7px 11px', fontSize: '0.8rem' }}
                      onClick={() => onZapChannel(-1)}
                      title="Canal anterior (CH-)"
                    >
                      CH -
                    </button>
                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ padding: '7px 11px', fontSize: '0.8rem' }}
                      onClick={() => onZapChannel(1)}
                      title="Próximo canal (CH+)"
                    >
                      CH +
                    </button>
                  </>
                )}

                {nextEpisode && (
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ padding: '8px 14px' }}
                    onClick={() => onSelectChannel(nextEpisode)}
                  >
                    <SkipForward size={15} />
                    Próximo ep.
                  </button>
                )}

                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => setMuted((prev) => !prev)}
                  aria-label="Alternar mudo"
                >
                  {muted ? <VolumeX size={17} /> : <Volume2 size={17} />}
                </button>

                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={muted ? 0 : volume}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setVolume(v);
                    setMuted(v === 0);
                    if (videoRef.current) videoRef.current.volume = v;
                  }}
                  style={{ width: 88, accentColor: 'var(--accent)' }}
                />
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                {item.kind !== 'radio' && (
                  <button type="button" className="icon-btn" onClick={togglePiP} title="Picture-in-Picture (P)">
                    <PictureInPicture2 size={17} />
                  </button>
                )}
                <button type="button" className="icon-btn" onClick={onMinimize} title="Mini-player">
                  <Minimize2 size={17} />
                </button>
                <button type="button" className="icon-btn" onClick={toggleFullscreen} title="Tela cheia (F)">
                  <Maximize2 size={17} />
                </button>
                <button type="button" className="icon-btn" onClick={onClose} title="Fechar player">
                  <X size={17} />
                </button>
              </div>
            </div>
          </div>
        )}

        {!minimized && drawerOpen && (
          <div className="player-drawer">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
              <span style={{ fontFamily: 'var(--font-display)', fontWeight: 700 }}>
                Troca Rápida
              </span>
              <button type="button" className="icon-btn" onClick={() => setDrawerOpen(false)}>
                <X size={16} />
              </button>
            </div>
            <div style={{ position: 'relative', marginBottom: 10 }}>
              <Search
                size={14}
                style={{
                  position: 'absolute',
                  left: 10,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: 'var(--text-muted)',
                }}
              />
              <input
                type="text"
                className="text-input"
                style={{ paddingLeft: 32, paddingTop: 7, paddingBottom: 7, fontSize: '0.84rem' }}
                placeholder="Buscar canal..."
                value={drawerQuery}
                onChange={(e) => setDrawerQuery(e.target.value)}
              />
            </div>
            <div style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
              {drawerChannels.map((ch) => (
                <button
                  key={ch.id}
                  type="button"
                  className={`nav-btn ${ch.id === item.id ? 'active' : ''}`}
                  onClick={() => onSelectChannel(ch)}
                >
                  <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {ch.title}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {minimized && (
        <div
          style={{
            padding: '10px 14px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
          }}
        >
          <div style={{ minWidth: 0, flex: 1 }}>
            <div
              style={{
                fontWeight: 600,
                fontSize: '0.88rem',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {item.title}
            </div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
              {item.seriesTitle || item.category}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button type="button" className="icon-btn" onClick={togglePlay} aria-label="Play/Pause">
              {isPlaying ? <Pause size={15} /> : <Play size={15} fill="currentColor" />}
            </button>
            <button type="button" className="icon-btn" onClick={onExpand} title="Expandir player">
              <Maximize2 size={15} />
            </button>
            <button type="button" className="icon-btn" onClick={onClose} title="Fechar player">
              <X size={15} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
