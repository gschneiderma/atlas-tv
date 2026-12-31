import React, { useEffect, useState } from 'react';
import { Bookmark, Check, Play, Radio as RadioIcon } from 'lucide-react';
import { BackgroundMode, MediaItem, SeriesCollection } from '../types';
import { useDominantColor } from '../hooks/useDominantColor';
import { CategoryIcon, MediaLogo } from './MediaArtwork';

export type SpotlightTarget =
  | { type: 'media'; item: MediaItem; subtitle: string }
  | { type: 'series'; series: SeriesCollection; subtitle: string };

interface HeroSpotlightProps {
  targets: SpotlightTarget[];
  backgroundMode: BackgroundMode;
  favorites: string[];
  onPlayMedia: (item: MediaItem) => void;
  onOpenSeries: (series: SeriesCollection) => void;
  onToggleFavorite: (id: string) => void;
  onAccentChange?: (rgb: string) => void;
}

export const HeroSpotlight: React.FC<HeroSpotlightProps> = ({
  targets,
  backgroundMode,
  favorites,
  onPlayMedia,
  onOpenSeries,
  onToggleFavorite,
  onAccentChange,
}) => {
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (targets.length <= 1) return;
    const timer = window.setInterval(() => {
      setIndex((prev) => (prev + 1) % targets.length);
    }, 9000);
    return () => window.clearInterval(timer);
  }, [targets.length]);

  const current = targets[index] || targets[0];
  const imageUrl = current
    ? current.type === 'media'
      ? current.item.logo
      : current.series.poster
    : undefined;
  const category = current
    ? current.type === 'media'
      ? current.item.category
      : current.series.category
    : undefined;

  const dominantRgb = useDominantColor(imageUrl, category);

  useEffect(() => {
    onAccentChange?.(dominantRgb);
  }, [dominantRgb, onAccentChange]);

  if (!current) return null;

  const isMedia = current.type === 'media';
  const title = isMedia ? current.item.title : current.series.title;
  const icon = isMedia ? current.item.categoryIcon : current.series.categoryIcon;
  const targetId = isMedia ? current.item.id : current.series.id;
  const isFav = favorites.includes(targetId);

  const glowStyle: React.CSSProperties =
    backgroundMode === 'minimal'
      ? { background: 'transparent' }
      : {
          background: `radial-gradient(ellipse 75% 85% at 78% 24%, rgba(${dominantRgb}, ${
            backgroundMode === 'cinematic' ? '0.34' : '0.26'
          }) 0%, transparent 70%)`,
        };

  return (
    <section className="hero-spotlight" aria-label="Destaque principal">
      <div className="hero-glow" style={glowStyle} />

      <div className="hero-content">
        <div className="hero-status-row">
          {isMedia && current.item.kind === 'live' ? (
            <span className="pill-live">
              <span className="live-dot" />
              AO VIVO
            </span>
          ) : (
            <span className="pill-meta">
              <CategoryIcon icon={icon} size={13} />
              {isMedia ? 'VOD' : `${current.series.episodeCount} episódios`}
            </span>
          )}

          <span className="pill-meta">
            <CategoryIcon icon={icon} size={13} />
            {category}
          </span>

          {isMedia && current.item.signals.length > 1 && (
            <span className="pill-meta tabular-nums">
              <RadioIcon size={13} />
              {current.item.signals.length} sinais disponíveis
            </span>
          )}
        </div>

        <h1 className="hero-title">{title}</h1>
        <p className="hero-desc">{current.subtitle}</p>

        <div className="hero-actions">
          <button
            type="button"
            className="btn-primary"
            onClick={() => {
              if (current.type === 'media') onPlayMedia(current.item);
              else onOpenSeries(current.series);
            }}
          >
            <Play size={17} fill="currentColor" strokeWidth={1.75} />
            {current.type === 'media' ? 'Assistir Agora' : 'Explorar Episódios'}
          </button>

          {isMedia && (
            <button
              type="button"
              className="btn-secondary"
              onClick={() => onToggleFavorite(targetId)}
            >
              {isFav ? <Check size={17} strokeWidth={1.75} /> : <Bookmark size={17} strokeWidth={1.75} />}
              {isFav ? 'Na Minha Lista' : 'Minha Lista'}
            </button>
          )}
        </div>
      </div>

      <div className="hero-visual">
        <div className="hero-artwork-card">
          <MediaLogo src={imageUrl} title={title} icon={icon} />
        </div>

        {targets.length > 1 && (
          <div className="hero-dots" role="tablist" aria-label="Destaques">
            {targets.map((t, i) => (
              <button
                key={t.type === 'media' ? t.item.id : t.series.id}
                type="button"
                className={`hero-dot ${i === index ? 'active' : ''}`}
                onClick={() => setIndex(i)}
                aria-label={`Destaque ${i + 1}`}
              />
            ))}
          </div>
        )}
      </div>
    </section>
  );
};
