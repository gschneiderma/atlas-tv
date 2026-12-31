import React, { useMemo, useState } from 'react';
import { ArrowLeft, Play, Search } from 'lucide-react';
import { MediaItem, SeriesCollection, WatchProgressEntry } from '../types';
import { useDominantColor } from '../hooks/useDominantColor';
import { MediaLogo } from './MediaArtwork';

interface SeriesHubViewProps {
  seriesList: SeriesCollection[];
  selectedSeries: SeriesCollection | null;
  onSelectSeries: (series: SeriesCollection | null) => void;
  progressMap: Record<string, WatchProgressEntry>;
  playingId?: string;
  onPlayEpisode: (episode: MediaItem) => void;
}

export const SeriesHubView: React.FC<SeriesHubViewProps> = ({
  seriesList,
  selectedSeries,
  onSelectSeries,
  progressMap,
  playingId,
  onPlayEpisode,
}) => {
  const [epQuery, setEpQuery] = useState('');
  const dominantRgb = useDominantColor(selectedSeries?.poster, selectedSeries?.category);

  const filteredEpisodes = useMemo(() => {
    if (!selectedSeries) return [];
    const q = epQuery.trim().toLowerCase();
    if (!q) return selectedSeries.episodes;
    return selectedSeries.episodes.filter(
      (ep) =>
        ep.title.toLowerCase().includes(q) ||
        String(ep.episodeNumber || '').includes(q)
    );
  }, [selectedSeries, epQuery]);

  if (selectedSeries) {
    // Encontrar próximo episódio com progresso ou primeiro
    const resumeEpisode =
      selectedSeries.episodes.find((ep) => {
        const pr = progressMap[ep.id];
        return pr && pr.durationSec > 0 && pr.positionSec / pr.durationSec < 0.92;
      }) || selectedSeries.episodes[0];

    return (
      <div>
        <button
          type="button"
          className="btn-secondary"
          style={{ marginBottom: 18 }}
          onClick={() => {
            setEpQuery('');
            onSelectSeries(null);
          }}
        >
          <ArrowLeft size={16} />
          Voltar para Séries & Coleções
        </button>

        {/* Banner Cinematográfico estilo Nuvio */}
        <div
          className="hero-spotlight"
          style={{ minHeight: 230, marginBottom: 26, gridTemplateColumns: '1.3fr 0.7fr' }}
        >
          <div
            className="hero-glow"
            style={{
              background: `radial-gradient(ellipse 75% 90% at 75% 20%, rgba(${dominantRgb}, 0.30) 0%, transparent 72%)`,
            }}
          />

          <div className="hero-content">
            <div className="hero-status-row">
              <span className="pill-meta tabular-nums">
                {selectedSeries.episodeCount} episódios
              </span>
              <span className="pill-meta">
                {selectedSeries.episodes[0]?.format.toUpperCase() || 'VOD'}
              </span>
            </div>
            <h1 className="hero-title">{selectedSeries.title}</h1>
            <p className="hero-desc">
              Coleção completa organizada automaticamente a partir da lista M3U com retomada de progresso e reprodução contínua.
            </p>
            {resumeEpisode && (
              <div className="hero-actions">
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => onPlayEpisode(resumeEpisode)}
                >
                  <Play size={16} fill="currentColor" />
                  {progressMap[resumeEpisode.id]
                    ? `Continuar Ep. ${resumeEpisode.episodeNumber}`
                    : `Assistir Ep. ${resumeEpisode.episodeNumber}`}
                </button>
              </div>
            )}
          </div>

          <div className="hero-visual">
            <div className="hero-artwork-card" style={{ maxWidth: 250 }}>
              <MediaLogo
                src={selectedSeries.poster}
                title={selectedSeries.title}
                icon={selectedSeries.categoryIcon}
              />
            </div>
          </div>
        </div>

        <div className="section-header" style={{ marginBottom: 16 }}>
          <h2 className="section-title">Episódios ({filteredEpisodes.length})</h2>
          <div style={{ position: 'relative', width: 250 }}>
            <Search
              size={15}
              style={{
                position: 'absolute',
                left: 12,
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--text-muted)',
              }}
            />
            <input
              type="text"
              className="text-input"
              style={{ paddingLeft: 36 }}
              placeholder="Buscar episódio ou número..."
              value={epQuery}
              onChange={(e) => setEpQuery(e.target.value)}
            />
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {filteredEpisodes.map((ep) => {
            const prog = progressMap[ep.id];
            const pct =
              prog && prog.durationSec > 0
                ? Math.min(100, Math.round((prog.positionSec / prog.durationSec) * 100))
                : 0;
            const isPlaying = playingId === ep.id;

            return (
              <button
                key={ep.id}
                type="button"
                className="episode-row"
                style={
                  isPlaying
                    ? { borderColor: 'var(--accent)', background: 'var(--accent-soft)' }
                    : undefined
                }
                onClick={() => onPlayEpisode(ep)}
              >
                <div className="episode-num tabular-nums">
                  {String(ep.episodeNumber || 1).padStart(2, '0')}
                </div>

                <div style={{ minWidth: 0 }}>
                  <div
                    style={{
                      fontWeight: 600,
                      fontSize: '0.94rem',
                      color: 'var(--text-primary)',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {ep.title}
                  </div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: 3 }}>
                    {ep.format.toUpperCase()} ·{' '}
                    {isPlaying
                      ? 'Reproduzindo agora'
                      : pct > 0
                      ? `${pct}% assistido`
                      : 'Pronto para reproduzir'}
                  </div>
                  {pct > 0 && (
                    <div
                      style={{
                        marginTop: 6,
                        height: 3,
                        width: 180,
                        maxWidth: '100%',
                        borderRadius: 999,
                        background: 'rgba(255,255,255,0.1)',
                        overflow: 'hidden',
                      }}
                    >
                      <div style={{ width: `${pct}%`, height: '100%', background: 'var(--accent)' }} />
                    </div>
                  )}
                </div>

                <span className="pill-meta">
                  <Play size={13} fill="currentColor" />
                  Assistir
                </span>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Séries & Coleções</h1>
          <p className="page-subtitle">
            {seriesList.length} coleções completas disponíveis para reprodução sob demanda
          </p>
        </div>
      </div>

      <div className="cards-grid">
        {seriesList.map((s) => (
          <div
            key={s.id}
            className="media-card"
            role="button"
            tabIndex={0}
            onClick={() => onSelectSeries(s)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') onSelectSeries(s);
            }}
          >
            <div className="media-card-thumb">
              <MediaLogo src={s.poster} title={s.title} icon={s.categoryIcon} />
              <span className="card-badge-top tabular-nums">{s.episodeCount} ep.</span>
            </div>
            <div className="media-card-body">
              <h3 className="media-card-title">{s.title}</h3>
              <div className="media-card-sub">
                <span>Coleção VOD</span>
                <span className="tabular-nums">{s.episodes[0]?.format.toUpperCase()}</span>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
