import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Film, Loader2, Play, Search, Star, Tv } from 'lucide-react';
import {
  fetchNuvioCatalog,
  fetchNuvioMeta,
  fetchNuvioStreams,
  proxiedImageUrl,
} from '../api';
import {
  MediaItem,
  NuvioCatalogItem,
  NuvioEpisode,
  NuvioMetaDetail,
  StreamingProvider,
} from '../types';

interface StreamingHubViewProps {
  provider: StreamingProvider;
  selectedDetail: NuvioMetaDetail | null;
  onSelectDetail: (meta: NuvioMetaDetail | null) => void;
  onPlayMedia: (item: MediaItem) => void;
}

export const StreamingHubView: React.FC<StreamingHubViewProps> = ({
  provider,
  selectedDetail,
  onSelectDetail,
  onPlayMedia,
}) => {
  const [mediaFilter, setMediaFilter] = useState<'all' | 'movie' | 'series'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [items, setItems] = useState<NuvioCatalogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedSeason, setSelectedSeason] = useState<number>(1);
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [resolvedStreams, setResolvedStreams] = useState<
    Array<{ label: string; url: string; referrer?: string; userAgent?: string }>
  >([]);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQuery(searchQuery.trim()), 350);
    return () => window.clearTimeout(t);
  }, [searchQuery]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchNuvioCatalog(provider.id, mediaFilter, debouncedQuery)
      .then((res) => {
        if (!cancelled) setItems(res.items || []);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Erro ao carregar catálogo');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [provider.id, mediaFilter, debouncedQuery]);

  useEffect(() => {
    setResolvedStreams([]);
    setStreamError(null);
    if (selectedDetail?.videos?.length) {
      const seasons = Array.from(new Set(selectedDetail.videos.map((v) => v.season)));
      setSelectedSeason(seasons.includes(1) ? 1 : seasons[0]);
    }
  }, [selectedDetail]);

  const handleOpenCard = async (card: NuvioCatalogItem) => {
    setStreamError(null);
    setResolvedStreams([]);
    const vp = document.querySelector('.main-viewport');
    if (vp) vp.scrollTo({ top: 0, behavior: 'smooth' });
    try {
      const res = await fetchNuvioMeta(card.type, card.id);
      onSelectDetail(res.meta);
    } catch {
      onSelectDetail({ ...card, videos: [] });
    }
  };

  const handlePlayTarget = async (
    type: 'movie' | 'series',
    streamId: string,
    title: string,
    poster: string,
    episodeNumber?: number,
    seriesTitle?: string
  ) => {
    setResolvingId(streamId);
    setStreamError(null);
    try {
      const imdbId = selectedDetail?.imdbId || '';
      const res = await fetchNuvioStreams(type, streamId, imdbId);
      setResolvedStreams(res.streams);
      if (res.streams.length === 0) {
        setStreamError(
          res.p2pCount > 0
            ? `Encontradas apenas ${res.p2pCount} fontes torrent P2P (sem link HTTP direto nos addons).`
            : 'Nenhuma fonte HTTP encontrada nos addons do Nuvio para este título.'
        );
        return;
      }

      const best = res.streams[0];
      onPlayMedia({
        id: `nuvio_${streamId}`,
        kind: type === 'series' ? 'episode' : 'movie',
        title,
        seriesTitle: seriesTitle || provider.name,
        episodeNumber,
        logo: poster,
        category: provider.name,
        categoryIcon: 'film',
        format: best.isHls || best.url.toLowerCase().includes('.m3u8') ? 'hls' : 'mp4',
        url: best.url,
        referrer: best.referrer,
        userAgent: best.userAgent,
        signals: res.streams,
        subtitles: res.subtitles,
        playlistId: 'nuvio-addons',
      });
    } catch (err) {
      setStreamError(err instanceof Error ? err.message : 'Falha ao resolver stream');
    } finally {
      setResolvingId(null);
    }
  };

  const seasons = useMemo(() => {
    if (!selectedDetail?.videos?.length) return [];
    return Array.from(new Set(selectedDetail.videos.map((v) => v.season)));
  }, [selectedDetail]);

  const seasonEpisodes = useMemo(() => {
    if (!selectedDetail?.videos?.length) return [];
    return selectedDetail.videos.filter((v) => v.season === selectedSeason);
  }, [selectedDetail, selectedSeason]);

  if (selectedDetail) {
    return (
      <div>
        <button
          type="button"
          className="btn-secondary"
          style={{ marginBottom: 18 }}
          onClick={() => onSelectDetail(null)}
        >
          <ArrowLeft size={16} />
          Voltar para {provider.name}
        </button>

        <section
          className="hero-spotlight"
          style={{ minHeight: 280, marginBottom: 26, gridTemplateColumns: '1.35fr 0.65fr' }}
        >
          <div
            className="hero-glow"
            style={{
              background: `radial-gradient(ellipse 75% 85% at 75% 20%, ${provider.color}44 0%, transparent 72%)`,
            }}
          />

          <div className="hero-content">
            <div className="hero-status-row">
              <span className="pill-meta" style={{ borderColor: `${provider.color}66` }}>
                {provider.name}
              </span>
              <span className="pill-meta">
                {selectedDetail.type === 'series' ? 'Série' : 'Filme'}
              </span>
              {selectedDetail.year && <span className="pill-meta tabular-nums">{selectedDetail.year}</span>}
              {selectedDetail.imdbRating && (
                <span className="pill-meta tabular-nums">
                  <Star size={12} fill="#fbbf24" color="#fbbf24" />
                  {selectedDetail.imdbRating}
                </span>
              )}
              {selectedDetail.runtime && <span className="pill-meta">{selectedDetail.runtime}</span>}
            </div>

            <h1 className="hero-title">{selectedDetail.title}</h1>
            <p className="hero-desc">
              {selectedDetail.description || 'Sinopse indisponível nos addons de metadados.'}
            </p>

            {selectedDetail.genres?.length > 0 && (
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {selectedDetail.genres.slice(0, 5).map((g) => (
                  <span key={g} className="pill-meta" style={{ fontSize: '0.74rem' }}>
                    {g}
                  </span>
                ))}
              </div>
            )}

            {selectedDetail.type === 'movie' && (
              <div className="hero-actions">
                <button
                  type="button"
                  className="btn-primary"
                  disabled={Boolean(resolvingId)}
                  onClick={() =>
                    handlePlayTarget(
                      'movie',
                      selectedDetail.imdbId || selectedDetail.id,
                      selectedDetail.title,
                      selectedDetail.poster
                    )
                  }
                >
                  {resolvingId ? <Loader2 size={16} /> : <Play size={16} fill="currentColor" />}
                  {resolvingId ? 'Buscando fontes nos addons...' : 'Assistir Agora'}
                </button>
              </div>
            )}

            {streamError && (
              <div style={{ color: '#fca5a5', fontSize: '0.88rem', marginTop: 4 }}>{streamError}</div>
            )}
          </div>

          <div className="hero-visual">
            <div
              style={{
                width: 190,
                aspectRatio: '2 / 3',
                borderRadius: 14,
                overflow: 'hidden',
                border: '1px solid rgba(255,255,255,0.14)',
                boxShadow: '0 22px 44px rgba(0,0,0,0.55)',
              }}
            >
              {selectedDetail.poster && (
                <img
                  src={proxiedImageUrl(selectedDetail.poster)}
                  alt={selectedDetail.title}
                  style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                />
              )}
            </div>
          </div>
        </section>

        {resolvedStreams.length > 0 && selectedDetail.type === 'movie' && (
          <section className="section-block">
            <h2 className="section-title" style={{ marginBottom: 12 }}>
              Fontes Encontradas ({resolvedStreams.length})
            </h2>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {resolvedStreams.slice(0, 12).map((st, idx) => (
                <button
                  key={`${st.url}-${idx}`}
                  type="button"
                  className="episode-row"
                  onClick={() =>
                    onPlayMedia({
                      id: `nuvio_${selectedDetail.id}_${idx}`,
                      kind: 'movie',
                      title: selectedDetail.title,
                      seriesTitle: provider.name,
                      logo: selectedDetail.poster,
                      category: provider.name,
                      categoryIcon: 'film',
                      format: st.url.toLowerCase().includes('.m3u8') ? 'hls' : 'mp4',
                      url: st.url,
                      referrer: st.referrer,
                      userAgent: st.userAgent,
                      signals: resolvedStreams,
                      playlistId: 'nuvio-addons',
                    })
                  }
                >
                  <div className="episode-num tabular-nums">{String(idx + 1).padStart(2, '0')}</div>
                  <div style={{ fontWeight: 500, fontSize: '0.9rem' }}>{st.label}</div>
                  <span className="pill-meta">
                    <Play size={13} fill="currentColor" />
                    Reproduzir
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}

        {selectedDetail.type === 'series' && seasons.length > 0 && (
          <section className="section-block">
            <div className="filter-bar">
              {seasons.map((s) => (
                <button
                  key={s}
                  type="button"
                  className={`chip-btn ${selectedSeason === s ? 'active' : ''}`}
                  onClick={() => setSelectedSeason(s)}
                >
                  {s === 0 ? 'Especiais' : `Temporada ${s}`}
                </button>
              ))}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {seasonEpisodes.map((ep: NuvioEpisode) => (
                <button
                  key={ep.id}
                  type="button"
                  className="episode-row"
                  disabled={Boolean(resolvingId)}
                  onClick={() =>
                    handlePlayTarget(
                      'series',
                      ep.id,
                      `${selectedDetail.title} · T${ep.season}E${ep.episode} — ${ep.title}`,
                      ep.thumbnail || selectedDetail.poster,
                      ep.episode,
                      selectedDetail.title
                    )
                  }
                >
                  <div className="episode-num tabular-nums">
                    {String(ep.episode).padStart(2, '0')}
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: '0.94rem' }}>{ep.title}</div>
                    <div
                      style={{
                        fontSize: '0.78rem',
                        color: 'var(--text-secondary)',
                        marginTop: 3,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {ep.overview || ep.released || 'Clique para buscar fontes nos addons Nuvio'}
                    </div>
                  </div>
                  <span className="pill-meta">
                    {resolvingId === ep.id ? 'Buscando...' : 'Assistir'}
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}
      </div>
    );
  }

  return (
    <div>
      <div className="page-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <span
            className="provider-badge"
            style={{ background: provider.color, width: 40, height: 40, fontSize: '1rem', borderRadius: 10 }}
          >
            {provider.short}
          </span>
          <div>
            <h1 className="page-title">{provider.name}</h1>
            <p className="page-subtitle">
              Catálogo sincronizado dos seus addons Nuvio ({items.length} títulos carregados)
            </p>
          </div>
        </div>

        <div style={{ position: 'relative', width: 260 }}>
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
            placeholder="Buscar nos addons Nuvio..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>
      </div>

      <div className="filter-bar">
        <button
          type="button"
          className={`chip-btn ${mediaFilter === 'all' ? 'active' : ''}`}
          onClick={() => setMediaFilter('all')}
        >
          Todos
        </button>
        <button
          type="button"
          className={`chip-btn ${mediaFilter === 'movie' ? 'active' : ''}`}
          onClick={() => setMediaFilter('movie')}
        >
          <Film size={14} />
          Filmes
        </button>
        <button
          type="button"
          className={`chip-btn ${mediaFilter === 'series' ? 'active' : ''}`}
          onClick={() => setMediaFilter('series')}
        >
          <Tv size={14} />
          Séries
        </button>
      </div>

      {loading ? (
        <div style={{ padding: 48, textAlign: 'center', color: 'var(--text-secondary)' }}>
          Carregando catálogo de {provider.name} via addons Nuvio...
        </div>
      ) : error ? (
        <div style={{ padding: 36, borderRadius: 14, background: 'var(--bg-surface)', color: '#fca5a5' }}>
          {error}
        </div>
      ) : items.length === 0 ? (
        <div style={{ padding: 48, textAlign: 'center', color: 'var(--text-secondary)' }}>
          Nenhum título encontrado neste catálogo.
        </div>
      ) : (
        <div className="poster-grid">
          {items.map((item) => (
            <button
              key={`${item.type}:${item.id}`}
              type="button"
              className="poster-card"
              onClick={() => handleOpenCard(item)}
            >
              <div className="poster-thumb">
                {item.poster && (
                  <img
                    src={proxiedImageUrl(item.poster)}
                    alt={item.title}
                    loading="lazy"
                  />
                )}
              </div>
              <div className="media-card-body">
                <h3 className="media-card-title" title={item.title}>
                  {item.title}
                </h3>
                <div className="media-card-sub">
                  <span className="tabular-nums">
                    {item.year ? `${item.year} · ` : ''}
                    {item.type === 'series' ? 'Série' : 'Filme'}
                  </span>
                  {item.imdbRating && (
                    <span className="tabular-nums" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <Star size={11} fill="#fbbf24" color="#fbbf24" />
                      {item.imdbRating}
                    </span>
                  )}
                </div>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
