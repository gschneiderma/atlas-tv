import React, { useRef } from 'react';
import { ChevronLeft, ChevronRight, Heart, Play } from 'lucide-react';
import { MediaItem, ProbeResult, WatchProgressEntry } from '../types';
import { MediaLogo } from './MediaArtwork';

interface MediaCardProps {
  item: MediaItem;
  isFavorite: boolean;
  progress?: WatchProgressEntry;
  probe?: ProbeResult;
  onPlay: (item: MediaItem) => void;
  onToggleFavorite: (id: string) => void;
}

export const MediaCard: React.FC<MediaCardProps> = ({
  item,
  isFavorite,
  progress,
  probe,
  onPlay,
  onToggleFavorite,
}) => {
  const pct =
    progress && progress.durationSec > 0
      ? Math.min(100, Math.round((progress.positionSec / progress.durationSec) * 100))
      : 0;

  const isOnline = probe ? probe.ok : item.health === 'online';
  const isOffline = probe ? !probe.ok : item.health === 'offline';
  const latency = probe?.latencyMs ?? item.latencyMs;

  return (
    <div
      className="media-card"
      role="button"
      tabIndex={0}
      onClick={() => onPlay(item)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onPlay(item);
        }
      }}
    >
      <div className="media-card-thumb">
        <MediaLogo src={item.logo} title={item.title} icon={item.categoryIcon} />

        <span className="card-badge-top">
          {item.kind === 'live' ? (
            <>
              <span
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: '50%',
                  background: isOnline
                    ? 'var(--status-ok)'
                    : isOffline
                    ? '#ef4444'
                    : 'var(--status-live)',
                }}
              />
              {isOnline && latency
                ? `${latency} ms`
                : isOffline
                ? 'Offline'
                : item.quality || 'AO VIVO'}
            </>
          ) : item.kind === 'radio' ? (
            'RÁDIO'
          ) : (
            item.format.toUpperCase()
          )}
        </span>

        <button
          type="button"
          className={`card-fav-btn ${isFavorite ? 'is-fav' : ''}`}
          title={isFavorite ? 'Remover da Minha Lista' : 'Adicionar à Minha Lista'}
          onClick={(e) => {
            e.stopPropagation();
            onToggleFavorite(item.id);
          }}
        >
          <Heart size={14} fill={isFavorite ? 'currentColor' : 'none'} strokeWidth={1.75} />
        </button>

        {pct > 0 && (
          <div className="progress-track">
            <div className="progress-fill" style={{ width: `${pct}%` }} />
          </div>
        )}
      </div>

      <div className="media-card-body">
        <h3 className="media-card-title" title={item.title}>
          {item.title}
        </h3>
        <div className="media-card-sub">
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {item.seriesTitle ? item.seriesTitle : item.category}
            {item.regionTag ? ` · ${item.regionTag}` : ''}
          </span>
          {item.signals.length > 1 ? (
            <span className="tabular-nums">{item.signals.length} sinais</span>
          ) : item.quality && item.kind === 'live' ? (
            <span className="tabular-nums">{item.quality}</span>
          ) : (
            <Play size={12} strokeWidth={2} />
          )}
        </div>
      </div>
    </div>
  );
};

interface MediaRailProps {
  title: string;
  items: MediaItem[];
  favorites: string[];
  progressMap: Record<string, WatchProgressEntry>;
  probeMap: Record<string, ProbeResult>;
  onPlay: (item: MediaItem) => void;
  onToggleFavorite: (id: string) => void;
  actionLabel?: string;
  onAction?: () => void;
}

export const MediaRail: React.FC<MediaRailProps> = ({
  title,
  items,
  favorites,
  progressMap,
  probeMap,
  onPlay,
  onToggleFavorite,
  actionLabel,
  onAction,
}) => {
  const railRef = useRef<HTMLDivElement>(null);

  if (items.length === 0) return null;

  const scrollBy = (delta: number) => {
    railRef.current?.scrollBy({ left: delta, behavior: 'smooth' });
  };

  return (
    <section className="section-block">
      <div className="section-header">
        <h2 className="section-title">{title}</h2>
        <div className="section-controls">
          {actionLabel && onAction && (
            <button type="button" className="chip-btn" onClick={onAction}>
              {actionLabel}
            </button>
          )}
          <button
            type="button"
            className="icon-btn"
            aria-label="Rolar para esquerda"
            onClick={() => scrollBy(-540)}
          >
            <ChevronLeft size={16} strokeWidth={1.75} />
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label="Rolar para direita"
            onClick={() => scrollBy(540)}
          >
            <ChevronRight size={16} strokeWidth={1.75} />
          </button>
        </div>
      </div>

      <div className="rail-scroll" ref={railRef}>
        {items.map((item) => (
          <MediaCard
            key={item.id}
            item={item}
            isFavorite={favorites.includes(item.id)}
            progress={progressMap[item.id]}
            probe={probeMap[item.url]}
            onPlay={onPlay}
            onToggleFavorite={onToggleFavorite}
          />
        ))}
      </div>
    </section>
  );
};
