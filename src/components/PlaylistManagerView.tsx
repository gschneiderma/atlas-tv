import React, { useState } from 'react';
import { Activity, Plus, Power, RefreshCw, Trash2, Upload } from 'lucide-react';
import {
  AccentTheme,
  AppSettings,
  BackgroundMode,
  CatalogStats,
  NuvioAddonInfo,
  PlaylistConfig,
} from '../types';

interface PlaylistManagerViewProps {
  playlists: PlaylistConfig[];
  nuvioAddons: NuvioAddonInfo[];
  stats: CatalogStats;
  settings: AppSettings;
  probing: boolean;
  probeSummary: { total: number; online: number; avgLatency: number } | null;
  onAddPlaylist: (payload: { name: string; url?: string; rawContent?: string }) => Promise<void>;
  onRefreshPlaylist: (id: string) => Promise<void>;
  onTogglePlaylist: (id: string) => Promise<void>;
  onDeletePlaylist: (id: string) => Promise<void>;
  onSyncAddons: (url?: string) => Promise<void>;
  onProbeAll: () => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
}

const ACCENTS: Array<{ id: AccentTheme; label: string; color: string }> = [
  { id: 'emerald', label: 'ATLAS Esmeralda', color: '#10b981' },
  { id: 'violet', label: 'Nuvio Violeta', color: '#8b5cf6' },
  { id: 'ocean', label: 'Oceano', color: '#0ea5e9' },
  { id: 'amber', label: 'Âmbar', color: '#f59e0b' },
];

const BG_MODES: Array<{ id: BackgroundMode; label: string; desc: string }> = [
  { id: 'dominant_color', label: 'Cor Dominante', desc: 'Extrai a cor da logo/arte em destaque' },
  { id: 'cinematic', label: 'Cinematográfico', desc: 'Brilho atmosférico mais intenso' },
  { id: 'minimal', label: 'Minimalista', desc: 'Fundo escuro puro sem iluminação' },
];

const IPTV_ORG_PRESETS = [
  { name: 'IPTV-Org — Língua Portuguesa', url: 'https://iptv-org.github.io/iptv/languages/por.m3u' },
  { name: 'IPTV-Org — Esportes', url: 'https://iptv-org.github.io/iptv/categories/sports.m3u' },
  { name: 'IPTV-Org — Notícias', url: 'https://iptv-org.github.io/iptv/categories/news.m3u' },
];

export const PlaylistManagerView: React.FC<PlaylistManagerViewProps> = ({
  playlists,
  nuvioAddons,
  stats,
  settings,
  probing,
  probeSummary,
  onAddPlaylist,
  onRefreshPlaylist,
  onTogglePlaylist,
  onDeletePlaylist,
  onSyncAddons,
  onProbeAll,
  onUpdateSettings,
}) => {
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [addonUrl, setAddonUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!url.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await onAddPlaylist({ name: name.trim() || 'Lista M3U Personalizada', url: url.trim() });
      setName('');
      setUrl('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao adicionar lista');
    } finally {
      setBusy(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const text = await file.text();
      await onAddPlaylist({ name: file.name.replace(/\.(m3u8?|txt)$/i, ''), rawContent: text });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Arquivo inválido');
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>
      <div className="page-header" style={{ marginBottom: 0 }}>
        <div>
          <h1 className="page-title">Listas M3U & Ajustes</h1>
          <p className="page-subtitle">
            Gerencie suas fontes de IPTV, execute diagnóstico de sinais e personalize o visual do ATLAS TV
          </p>
        </div>

        <button type="button" className="btn-primary" onClick={onProbeAll} disabled={probing}>
          <Activity size={16} />
          {probing ? 'Testando amostra...' : 'Testar Sinais da Lista'}
        </button>
      </div>

      {/* Resumo do Catálogo */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
          gap: 14,
        }}
      >
        {[
          { label: 'Canais ao Vivo', value: stats.liveChannels.toLocaleString('pt-BR') },
          { label: 'Séries & Coleções', value: `${stats.seriesCount} (${stats.episodesCount}ep)` },
          { label: 'Filmes VOD', value: stats.moviesCount },
          { label: 'Rádios', value: stats.radiosCount },
          ...(probeSummary
            ? [
                {
                  label: 'Sinais Verificados Online',
                  value: `${probeSummary.online}/${probeSummary.total} (${probeSummary.avgLatency} ms)`,
                },
              ]
            : []),
        ].map((stat) => (
          <div
            key={stat.label}
            style={{
              padding: '16px 18px',
              borderRadius: 14,
              border: '1px solid var(--border-subtle)',
              background: 'var(--bg-surface)',
            }}
          >
            <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>{stat.label}</div>
            <div
              className="tabular-nums"
              style={{ fontSize: '1.35rem', fontWeight: 700, marginTop: 6 }}
            >
              {stat.value}
            </div>
          </div>
        ))}
      </div>

      {/* Listas configuradas */}
      <section>
        <h2 className="section-title" style={{ marginBottom: 12 }}>
          Fontes M3U Configuradas
        </h2>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {playlists.map((pl) => (
            <div
              key={pl.id}
              style={{
                padding: '18px 20px',
                borderRadius: 14,
                border: '1px solid var(--border-subtle)',
                background: 'var(--bg-surface)',
                opacity: pl.enabled ? 1 : 0.65,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 16,
                flexWrap: 'wrap',
              }}
            >
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span style={{ fontWeight: 600, fontSize: '1rem' }}>{pl.name}</span>
                  <span className="pill-meta" style={{ fontSize: '0.72rem' }}>
                    {pl.enabled ? 'Ativa' : 'Pausada'}
                  </span>
                </div>
                <div
                  className="tabular-nums"
                  style={{
                    fontSize: '0.78rem',
                    color: 'var(--text-secondary)',
                    marginTop: 4,
                    wordBreak: 'break-all',
                  }}
                >
                  Origem: {pl.sourceUrl}
                </div>
                {pl.resolvedUrl && pl.resolvedUrl !== pl.sourceUrl && (
                  <div
                    className="tabular-nums"
                    style={{
                      fontSize: '0.74rem',
                      color: 'var(--accent)',
                      marginTop: 2,
                      wordBreak: 'break-all',
                    }}
                  >
                    Feed resolvido: {pl.resolvedUrl}
                  </div>
                )}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => onTogglePlaylist(pl.id)}
                >
                  <Power size={15} />
                  {pl.enabled ? 'Pausar' : 'Ativar'}
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => onRefreshPlaylist(pl.id)}
                >
                  <RefreshCw size={15} />
                  Atualizar
                </button>
                {playlists.length > 1 && (
                  <button
                    type="button"
                    className="icon-btn"
                    title="Remover lista"
                    onClick={() => onDeletePlaylist(pl.id)}
                  >
                    <Trash2 size={16} />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Adicionar Nova Lista */}
      <section
        style={{
          padding: 22,
          borderRadius: 16,
          border: '1px solid var(--border-subtle)',
          background: 'var(--bg-surface)',
        }}
      >
        <h2 className="section-title" style={{ marginBottom: 14 }}>
          Adicionar Lista M3U
        </h2>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 12 }}>
            <input
              type="text"
              className="text-input"
              placeholder="Nome da lista (ex: Canais Abertos)"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <input
              type="url"
              className="text-input"
              placeholder="URL .m3u, .m3u8 ou link do GitHub"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
          </div>

          {error && <div style={{ color: '#fca5a5', fontSize: '0.85rem' }}>{error}</div>}

          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <button type="submit" className="btn-primary" disabled={busy || !url.trim()}>
              <Plus size={16} />
              {busy ? 'Importando...' : 'Importar URL M3U'}
            </button>

            <label className="btn-secondary" style={{ cursor: 'pointer' }}>
              <Upload size={15} />
              Carregar arquivo .m3u
              <input
                type="file"
                accept=".m3u,.m3u8,.txt"
                style={{ display: 'none' }}
                onChange={handleFileUpload}
              />
            </label>

            {IPTV_ORG_PRESETS.filter(
              (pr) => !playlists.some((pl) => pl.resolvedUrl === pr.url)
            ).map((preset) => (
              <button
                key={preset.url}
                type="button"
                className="chip-btn"
                disabled={busy}
                onClick={() => onAddPlaylist({ name: preset.name, url: preset.url })}
              >
                + {preset.name}
              </button>
            ))}
          </div>
        </form>
      </section>

      {/* Addons do Nuvio Conectados */}
      <section
        style={{
          padding: 22,
          borderRadius: 16,
          border: '1px solid var(--border-subtle)',
          background: 'var(--bg-surface)',
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
          <div>
            <h2 className="section-title">Addons Nuvio Conectados ({nuvioAddons.length})</h2>
            <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginTop: 4 }}>
              Sincronizados automaticamente da sua instalação local do Nuvio para catálogos de streaming, metadados e legendas PT-BR
            </div>
          </div>
          <button type="button" className="btn-secondary" onClick={() => onSyncAddons()}>
            <RefreshCw size={15} />
            Ressincronizar Addons
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 10 }}>
          {nuvioAddons.map((ad) => (
            <div
              key={`${ad.id}-${ad.host}`}
              style={{
                padding: '12px 14px',
                borderRadius: 12,
                border: '1px solid var(--border-subtle)',
                background: 'rgba(8, 11, 16, 0.45)',
              }}
            >
              <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>{ad.name}</div>
              <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                {ad.host}
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                {ad.resources.map((r) => (
                  <span key={r} className="pill-meta" style={{ fontSize: '0.68rem', padding: '2px 8px' }}>
                    {r}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>

        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!addonUrl.trim()) return;
            await onSyncAddons(addonUrl.trim());
            setAddonUrl('');
          }}
          style={{ display: 'flex', gap: 10, marginTop: 4 }}
        >
          <input
            type="url"
            className="text-input"
            placeholder="Adicionar outro manifest.json do Stremio/Nuvio..."
            value={addonUrl}
            onChange={(e) => setAddonUrl(e.target.value)}
          />
          <button type="submit" className="btn-secondary" disabled={!addonUrl.trim()}>
            <Plus size={15} />
            Adicionar Addon
          </button>
        </form>
      </section>

      {/* Preferências Nuvio */}
      <section
        style={{
          padding: 22,
          borderRadius: 16,
          border: '1px solid var(--border-subtle)',
          background: 'var(--bg-surface)',
          display: 'flex',
          flexDirection: 'column',
          gap: 20,
        }}
      >
        <h2 className="section-title">Aparência & Reprodução (Estilo Nuvio)</h2>

        <div>
          <div style={{ fontSize: '0.86rem', color: 'var(--text-secondary)', marginBottom: 10 }}>
            Cor de destaque
          </div>
          <div className="filter-bar" style={{ marginBottom: 0 }}>
            {ACCENTS.map((a) => (
              <button
                key={a.id}
                type="button"
                className={`chip-btn ${settings.accent === a.id ? 'active' : ''}`}
                onClick={() => onUpdateSettings({ accent: a.id })}
              >
                <span
                  style={{
                    width: 10,
                    height: 10,
                    borderRadius: '50%',
                    background: a.color,
                  }}
                />
                {a.label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <div style={{ fontSize: '0.86rem', color: 'var(--text-secondary)', marginBottom: 10 }}>
            Iluminação do Backdrop
          </div>
          <div className="filter-bar" style={{ marginBottom: 0 }}>
            {BG_MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                className={`chip-btn ${settings.backgroundMode === m.id ? 'active' : ''}`}
                onClick={() => onUpdateSettings({ backgroundMode: m.id })}
                title={m.desc}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap' }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={settings.autoFallback}
              onChange={(e) => onUpdateSettings({ autoFallback: e.target.checked })}
            />
            <span style={{ fontSize: '0.9rem' }}>
              Troca automática de sinal / FFmpeg em caso de falha
            </span>
          </label>

          <label style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={settings.autoPlayNext}
              onChange={(e) => onUpdateSettings({ autoPlayNext: e.target.checked })}
            />
            <span style={{ fontSize: '0.9rem' }}>
              Reproduzir próximo episódio automaticamente
            </span>
          </label>
        </div>
      </section>
    </div>
  );
};
