import React, { useEffect, useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { MediaItem, ProbeResult, WatchProgressEntry } from '../types';
import { MediaCard } from './MediaRail';

interface MoviesViewProps {
  movies: MediaItem[];
  movieChannels: MediaItem[];
  favorites: string[];
  progressMap: Record<string, WatchProgressEntry>;
  probeMap: Record<string, ProbeResult>;
  onPlay: (item: MediaItem) => void;
  onToggleFavorite: (id: string) => void;
}

const PAGE_SIZE = 72;

export const MoviesView: React.FC<MoviesViewProps> = ({
  movies,
  movieChannels,
  favorites,
  progressMap,
  probeMap,
  onPlay,
  onToggleFavorite,
}) => {
  const [genre, setGenre] = useState('Todos');
  const [query, setQuery] = useState('');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  const genres = useMemo(() => {
    const counts = new Map<string, number>();
    for (const m of movies) {
      counts.set(m.category, (counts.get(m.category) || 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [movies]);

  const filteredMovies = useMemo(() => {
    const q = query.trim().toLowerCase();
    return movies.filter((m) => {
      if (genre !== 'Todos' && m.category !== genre) return false;
      if (q && !m.title.toLowerCase().includes(q) && !m.category.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [movies, genre, query]);

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [genre, query]);

  const visibleMovies = useMemo(
    () => filteredMovies.slice(0, visibleCount),
    [filteredMovies, visibleCount]
  );

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Filmes & Cinema 24h</h1>
          <p className="page-subtitle">
            {filteredMovies.length.toLocaleString('pt-BR')} filmes sob demanda ·{' '}
            {movieChannels.length} canais contínuos de cinema
          </p>
        </div>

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
            placeholder="Buscar filme ou gênero..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      </div>

      {genres.length > 1 && (
        <div className="filter-bar">
          <button
            type="button"
            className={`chip-btn ${genre === 'Todos' ? 'active' : ''}`}
            onClick={() => setGenre('Todos')}
          >
            Todos ({movies.length.toLocaleString('pt-BR')})
          </button>
          {genres.slice(0, 14).map(([name, count]) => (
            <button
              key={name}
              type="button"
              className={`chip-btn ${genre === name ? 'active' : ''}`}
              onClick={() => setGenre(name)}
            >
              {name} ({count})
            </button>
          ))}
        </div>
      )}

      {visibleMovies.length > 0 && (
        <section className="section-block">
          <div className="section-header">
            <h2 className="section-title">Filmes Sob Demanda</h2>
          </div>
          <div className="cards-grid">
            {visibleMovies.map((m) => (
              <MediaCard
                key={m.id}
                item={m}
                isFavorite={favorites.includes(m.id)}
                progress={progressMap[m.id]}
                probe={probeMap[m.url]}
                onPlay={onPlay}
                onToggleFavorite={onToggleFavorite}
              />
            ))}
          </div>

          {visibleCount < filteredMovies.length && (
            <div style={{ display: 'flex', justifyContent: 'center', paddingTop: 22 }}>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setVisibleCount((p) => Math.min(filteredMovies.length, p + PAGE_SIZE))}
              >
                Carregar mais filmes ({filteredMovies.length - visibleCount} restantes)
              </button>
            </div>
          )}
        </section>
      )}

      {movieChannels.length > 0 && genre === 'Todos' && !query && (
        <section className="section-block">
          <div className="section-header">
            <h2 className="section-title">Canais 24h de Filmes e Séries</h2>
          </div>
          <div className="cards-grid">
            {movieChannels.map((ch) => (
              <MediaCard
                key={ch.id}
                item={ch}
                isFavorite={favorites.includes(ch.id)}
                progress={progressMap[ch.id]}
                probe={probeMap[ch.url]}
                onPlay={onPlay}
                onToggleFavorite={onToggleFavorite}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
