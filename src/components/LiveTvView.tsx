import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Globe,
  Layers,
  LayoutGrid,
  List,
  Play,
  Search,
} from 'lucide-react';
import { CategoryInfo, MediaItem, ProbeResult, ScanStatus, WatchProgressEntry } from '../types';
import { CategoryIcon, MediaLogo } from './MediaArtwork';
import { MediaCard, MediaRail } from './MediaRail';

interface LiveTvViewProps {
  channels: MediaItem[];
  categories: CategoryInfo[];
  favorites: string[];
  progressMap: Record<string, WatchProgressEntry>;
  probeMap: Record<string, ProbeResult>;
  scanStatus?: ScanStatus;
  probing: boolean;
  onProbeItems: (items: Array<{ url: string; referrer?: string; userAgent?: string }>) => void;
  onPlay: (item: MediaItem) => void;
  onToggleFavorite: (id: string) => void;
}

const PAGE_SIZE = 72;

const COUNTRY_LABELS: Record<string, string> = {
  BR: 'Brasil (BR)',
  PT: 'Portugal (PT)',
  US: 'Estados Unidos (US)',
  ES: 'Espanha (ES)',
  AR: 'Argentina (AR)',
  UK: 'Reino Unido (UK)',
  FR: 'França (FR)',
  IT: 'Itália (IT)',
  DE: 'Alemanha (DE)',
  MX: 'México (MX)',
  JP: 'Japão (JP)',
  CA: 'Canadá (CA)',
};

const SUB_FILTERS: Record<string, Array<{ id: string; label: string; test: (t: string) => boolean }>> = {
  'Afiliadas & Regionais': [
    { id: 'globo', label: 'Globo', test: (t) => /globo|rbs|eptv|alterosa|verdes mares|anhanguera|morena|centro america|tribuna|vanguarda|tv tem|tv bahia|liberal/i.test(t) },
    { id: 'record', label: 'Record', test: (t) => /record|ric\s*tv|ndtv/i.test(t) },
    { id: 'sbt', label: 'SBT', test: (t) => /\bsbt\b|cidade verde|jangadeiro|serra dourada/i.test(t) },
    { id: 'band', label: 'Band', test: (t) => /\bband\b|rbatv|taroba/i.test(t) },
    { id: 'outras', label: 'Outras Regionais', test: (t) => !/globo|rbs|eptv|record|\bsbt\b|\bband\b/i.test(t) },
  ],
  Esportes: [
    { id: 'sportv', label: 'SporTV', test: (t) => /sportv/i.test(t) },
    { id: 'premiere', label: 'Premiere', test: (t) => /premiere/i.test(t) },
    { id: 'espn', label: 'ESPN & TNT Sports', test: (t) => /espn|tnt\s*sports|band\s*sports|bandsports/i.test(t) },
    { id: 'lutas', label: 'Lutas & Motor', test: (t) => /combate|ufc|red\s*bull|off|fuel|motor/i.test(t) },
    { id: 'ppv', label: 'Streams & PPV', test: (t) => /hbo\s*max|caz[eé]|dazn|paramount|nba|nfl|goat|pluto/i.test(t) },
  ],
  'Filmes & Séries': [
    { id: 'hbo', label: 'HBO', test: (t) => /\bhbo\b/i.test(t) },
    { id: 'telecine', label: 'Telecine', test: (t) => /telecine/i.test(t) },
    { id: 'tvpaga', label: 'Séries & TV Paga', test: (t) => /axn|warner|sony|universal|a&e|amc|megapix|space|tnt|cinemax|tcm|canal brasil/i.test(t) },
    { id: 'novelas', label: 'Novelas', test: (t) => /novela|viva|globoplay/i.test(t) },
    { id: 'cine24', label: 'Cine 24h', test: (t) => /cine\s|adrenalina|cindie|\+maisum|pluto/i.test(t) },
  ],
  'Documentários & Educação': [
    { id: 'discovery', label: 'Discovery', test: (t) => /discovery|animal planet/i.test(t) },
    { id: 'history', label: 'History & Ciência', test: (t) => /history|\bh2\b|natgeo|national|nature|science|investig/i.test(t) },
    { id: 'edu', label: 'Cultura & Educação', test: (t) => /futura|arte\s*1|sesc|fdr|tve|minas|ufop|libras|bem mais/i.test(t) },
    { id: 'agro', label: 'Agro & Pesca', test: (t) => /agro|rural|boi|fish|travel/i.test(t) },
  ],
};

export const LiveTvView: React.FC<LiveTvViewProps> = ({
  channels,
  categories,
  favorites,
  progressMap,
  probeMap,
  scanStatus,
  probing,
  onProbeItems,
  onPlay,
  onToggleFavorite,
}) => {
  const [regionFilter, setRegionFilter] = useState<'BR' | 'ALL'>('BR');
  const [countryCode, setCountryCode] = useState<string>('ALL');
  const [healthFilter, setHealthFilter] = useState<'online' | 'all' | 'multi'>('online');
  const [sortBy, setSortBy] = useState<'featured' | 'az' | 'latency'>('featured');
  const [selectedCategory, setSelectedCategory] = useState<string>('Todas');
  const [subFilter, setSubFilter] = useState<string>('ALL');
  const [layoutMode, setLayoutMode] = useState<'grouped' | 'grid' | 'epg'>('grouped');
  const [query, setQuery] = useState('');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const sentinelRef = useRef<HTMLDivElement>(null);

  const brChannels = useMemo(() => channels.filter((c) => c.country === 'BR'), [channels]);
  const hasProbedBrOnline = useMemo(
    () => brChannels.some((c) => (probeMap[c.url]?.ok ?? c.health === 'online')),
    [brChannels, probeMap]
  );

  const isOnline = (ch: MediaItem) => {
    const p = probeMap[ch.url];
    if (p) return p.ok;
    return ch.health === 'online';
  };

  const isOffline = (ch: MediaItem) => {
    const p = probeMap[ch.url];
    if (p) return !p.ok;
    return ch.health === 'offline';
  };

  // Base filtrada por região + saúde + busca (antes da categoria, para contagens reais)
  const baseFiltered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const effectiveHealth =
      regionFilter === 'BR' && healthFilter === 'online' && !hasProbedBrOnline
        ? 'all'
        : healthFilter;

    return channels.filter((ch) => {
      if (regionFilter === 'BR' && ch.country !== 'BR') return false;
      if (regionFilter === 'ALL' && countryCode !== 'ALL' && ch.country !== countryCode) return false;

      if (effectiveHealth === 'online') {
        if (regionFilter === 'BR') {
          if (!isOnline(ch)) return false;
        } else if (isOffline(ch)) {
          return false;
        }
      } else if (effectiveHealth === 'multi' && ch.signals.length < 2) {
        return false;
      }

      if (q) {
        const match =
          ch.title.toLowerCase().includes(q) ||
          ch.category.toLowerCase().includes(q) ||
          (ch.regionTag || '').toLowerCase().includes(q) ||
          (ch.country || '').toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [channels, regionFilter, countryCode, healthFilter, hasProbedBrOnline, query, probeMap]);

  // Categorias dinâmicas reais para o recorte atual
  const dynamicCategories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const ch of baseFiltered) {
      counts.set(ch.category, (counts.get(ch.category) || 0) + 1);
    }
    return categories
      .filter((c) => (counts.get(c.name) || 0) > 0)
      .map((c) => ({ ...c, count: counts.get(c.name) || 0 }));
  }, [baseFiltered, categories]);

  const activeSubFilters = SUB_FILTERS[selectedCategory] || [];

  const filtered = useMemo(() => {
    let list =
      selectedCategory === 'Todas'
        ? baseFiltered
        : baseFiltered.filter((c) => c.category === selectedCategory);

    if (subFilter !== 'ALL' && activeSubFilters.length > 0) {
      const rule = activeSubFilters.find((s) => s.id === subFilter);
      if (rule) list = list.filter((c) => rule.test(c.title));
    }

    if (sortBy === 'az') {
      return [...list].sort((a, b) => a.title.localeCompare(b.title, 'pt-BR', { numeric: true, sensitivity: 'base' }));
    }
    if (sortBy === 'latency') {
      return [...list].sort((a, b) => {
        const la = probeMap[a.url]?.latencyMs ?? a.latencyMs ?? 99999;
        const lb = probeMap[b.url]?.latencyMs ?? b.latencyMs ?? 99999;
        return la - lb;
      });
    }
    return list;
  }, [baseFiltered, selectedCategory, subFilter, activeSubFilters, sortBy, probeMap]);

  // Agrupamento editorial para o modo "Por Categoria"
  const groupedSections = useMemo(() => {
    const map = new Map<string, MediaItem[]>();
    for (const ch of filtered) {
      if (!map.has(ch.category)) map.set(ch.category, []);
      map.get(ch.category)!.push(ch);
    }
    return dynamicCategories
      .map((cat) => ({
        category: cat,
        items: map.get(cat.name) || [],
      }))
      .filter((sec) => sec.items.length > 0);
  }, [filtered, dynamicCategories]);

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [regionFilter, countryCode, healthFilter, selectedCategory, subFilter, query, sortBy]);

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || visibleCount >= filtered.length) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisibleCount((prev) => Math.min(filtered.length, prev + PAGE_SIZE));
        }
      },
      { rootMargin: '280px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [visibleCount, filtered.length]);

  const visibleChannels = useMemo(
    () => filtered.slice(0, visibleCount),
    [filtered, visibleCount]
  );

  const handleProbeVisible = () => {
    const items = visibleChannels.slice(0, 48).flatMap((ch) =>
      ch.signals.map((s) => ({ url: s.url, referrer: s.referrer, userAgent: s.userAgent }))
    );
    onProbeItems(items);
  };

  const activeLayout = selectedCategory === 'Todas' ? layoutMode : layoutMode === 'grouped' ? 'grid' : layoutMode;

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">TV ao Vivo</h1>
          <p className="page-subtitle">
            {filtered.length.toLocaleString('pt-BR')} canais
            {selectedCategory !== 'Todas' ? ` em ${selectedCategory}` : ''}
            {scanStatus?.running
              ? ` · Verificando sinais (${scanStatus.checked}/${scanStatus.total})...`
              : ''}
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div style={{ position: 'relative', width: 230 }}>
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
              placeholder="Buscar canal, UF ou país..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>

          <button
            type="button"
            className="btn-secondary"
            onClick={handleProbeVisible}
            disabled={probing || visibleChannels.length === 0}
          >
            <Activity size={16} strokeWidth={1.75} />
            {probing ? 'Testando...' : 'Verificar sinais'}
          </button>

          <button
            type="button"
            className={`icon-btn ${activeLayout === 'grouped' ? 'active' : ''}`}
            title="Organizado por Categoria"
            onClick={() => {
              setSelectedCategory('Todas');
              setLayoutMode('grouped');
            }}
          >
            <Layers size={16} />
          </button>
          <button
            type="button"
            className={`icon-btn ${activeLayout === 'grid' ? 'active' : ''}`}
            title="Grade"
            onClick={() => setLayoutMode('grid')}
          >
            <LayoutGrid size={16} />
          </button>
          <button
            type="button"
            className={`icon-btn ${activeLayout === 'epg' ? 'active' : ''}`}
            title="Guia Compacto"
            onClick={() => setLayoutMode('epg')}
          >
            <List size={16} />
          </button>
        </div>
      </div>

      {/* Barra de Escopo: Região, Saúde e Ordenação */}
      <div className="filter-bar" style={{ marginBottom: 12, justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className={`chip-btn ${regionFilter === 'BR' ? 'active' : ''}`}
            onClick={() => {
              setRegionFilter('BR');
              setCountryCode('ALL');
            }}
          >
            Brasil ({brChannels.length})
          </button>
          <button
            type="button"
            className={`chip-btn ${regionFilter === 'ALL' ? 'active' : ''}`}
            onClick={() => setRegionFilter('ALL')}
          >
            <Globe size={14} />
            Global ({channels.length.toLocaleString('pt-BR')})
          </button>

          {regionFilter === 'ALL' && (
            <select
              aria-label="Filtrar país"
              value={countryCode}
              onChange={(e) => setCountryCode(e.target.value)}
              style={{
                background: 'rgba(16, 22, 31, 0.9)',
                border: '1px solid var(--border-subtle)',
                borderRadius: 999,
                padding: '7px 12px',
                fontSize: '0.82rem',
              }}
            >
              <option value="ALL">Todos os Países</option>
              {Object.entries(COUNTRY_LABELS).map(([code, label]) => (
                <option key={code} value={code}>
                  {label}
                </option>
              ))}
            </select>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className={`chip-btn ${healthFilter === 'online' ? 'active' : ''}`}
            onClick={() => setHealthFilter('online')}
          >
            <CheckCircle2 size={14} />
            Somente Online
          </button>
          <button
            type="button"
            className={`chip-btn ${healthFilter === 'all' ? 'active' : ''}`}
            onClick={() => setHealthFilter('all')}
          >
            Todos os Sinais
          </button>
          <button
            type="button"
            className={`chip-btn ${healthFilter === 'multi' ? 'active' : ''}`}
            onClick={() => setHealthFilter('multi')}
          >
            Multi-Sinal (2+)
          </button>

          <select
            aria-label="Ordenar canais"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'featured' | 'az' | 'latency')}
            style={{
              background: 'rgba(16, 22, 31, 0.9)',
              border: '1px solid var(--border-subtle)',
              borderRadius: 999,
              padding: '7px 12px',
              fontSize: '0.82rem',
            }}
          >
            <option value="featured">Ordenar: Destaques</option>
            <option value="az">Ordenar: A–Z</option>
            <option value="latency">Ordenar: Menor Latência</option>
          </select>
        </div>
      </div>

      {/* Pílulas de Categoria com Contagens Reais Dinâmicas */}
      <div className="filter-bar">
        <button
          type="button"
          className={`chip-btn ${selectedCategory === 'Todas' ? 'active' : ''}`}
          onClick={() => {
            setSelectedCategory('Todas');
            setSubFilter('ALL');
          }}
        >
          Todas ({baseFiltered.length.toLocaleString('pt-BR')})
        </button>

        {dynamicCategories.map((cat) => (
          <button
            key={cat.name}
            type="button"
            className={`chip-btn ${selectedCategory === cat.name ? 'active' : ''}`}
            onClick={() => {
              setSelectedCategory(cat.name);
              setSubFilter('ALL');
            }}
          >
            <CategoryIcon icon={cat.icon} size={14} />
            {cat.name} ({cat.count.toLocaleString('pt-BR')})
          </button>
        ))}
      </div>

      {activeSubFilters.length > 0 && (
        <div className="filter-bar" style={{ marginTop: -8 }}>
          <button
            type="button"
            className={`chip-btn ${subFilter === 'ALL' ? 'active' : ''}`}
            onClick={() => setSubFilter('ALL')}
          >
            Todos
          </button>
          {activeSubFilters.map((sf) => (
            <button
              key={sf.id}
              type="button"
              className={`chip-btn ${subFilter === sf.id ? 'active' : ''}`}
              onClick={() => setSubFilter(sf.id)}
            >
              {sf.label}
            </button>
          ))}
        </div>
      )}

      {filtered.length === 0 ? (
        <div
          style={{
            padding: 48,
            borderRadius: 16,
            border: '1px solid var(--border-subtle)',
            background: 'var(--bg-surface)',
            textAlign: 'center',
            color: 'var(--text-secondary)',
          }}
        >
          Nenhum canal encontrado para os filtros selecionados.
        </div>
      ) : activeLayout === 'grouped' ? (
        <div>
          {groupedSections.map((sec) => (
            <MediaRail
              key={sec.category.name}
              title={`${sec.category.name} (${sec.items.length})`}
              items={sec.items.slice(0, 24)}
              favorites={favorites}
              progressMap={progressMap}
              probeMap={probeMap}
              onPlay={onPlay}
              onToggleFavorite={onToggleFavorite}
              actionLabel={sec.items.length > 10 ? `Ver todos (${sec.items.length})` : undefined}
              onAction={() => {
                setSelectedCategory(sec.category.name);
                setSubFilter('ALL');
                setLayoutMode('grid');
                document.querySelector('.main-viewport')?.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            />
          ))}
        </div>
      ) : activeLayout === 'grid' ? (
        <div className="cards-grid">
          {visibleChannels.map((ch) => (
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
      ) : (
        <div className="epg-list">
          {visibleChannels.map((ch) => {
            const p = probeMap[ch.url];
            const ok = p ? p.ok : ch.health === 'online';
            const lat = p?.latencyMs ?? ch.latencyMs;
            return (
              <div
                key={ch.id}
                className="epg-row"
                role="button"
                tabIndex={0}
                onClick={() => onPlay(ch)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') onPlay(ch);
                }}
              >
                <div
                  style={{
                    width: 48,
                    height: 36,
                    borderRadius: 8,
                    background: '#0b1017',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: 4,
                  }}
                >
                  <MediaLogo src={ch.logo} title={ch.title} icon={ch.categoryIcon} />
                </div>

                <div>
                  <div style={{ fontWeight: 600, fontSize: '0.94rem' }}>
                    {ch.title}{' '}
                    {ch.quality && (
                      <span className="pill-meta" style={{ fontSize: '0.7rem', marginLeft: 6 }}>
                        {ch.quality}
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                    {ch.category} · {ch.country || 'INTL'}
                    {ch.regionTag ? ` (${ch.regionTag})` : ''} · {ch.signals.length}{' '}
                    {ch.signals.length > 1 ? 'sinais' : 'sinal'}
                  </div>
                </div>

                <div
                  className="tabular-nums"
                  style={{
                    fontSize: '0.78rem',
                    color: ok ? 'var(--status-ok)' : 'var(--text-secondary)',
                  }}
                >
                  {ok && lat ? `Online · ${lat} ms` : ch.health === 'offline' ? 'Offline' : 'HLS'}
                </div>

                <button type="button" className="btn-primary" style={{ padding: '7px 14px' }}>
                  <Play size={14} fill="currentColor" />
                  Assistir
                </button>
              </div>
            );
          })}
        </div>
      )}

      {activeLayout !== 'grouped' && visibleCount < filtered.length && (
        <div
          ref={sentinelRef}
          style={{ display: 'flex', justifyContent: 'center', padding: '24px 0 8px' }}
        >
          <button
            type="button"
            className="btn-secondary"
            onClick={() => setVisibleCount((prev) => Math.min(filtered.length, prev + PAGE_SIZE))}
          >
            Carregar mais canais ({filtered.length - visibleCount} restantes)
          </button>
        </div>
      )}
    </div>
  );
};
