import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  addPlaylist,
  deletePlaylist,
  fetchBootstrap,
  fetchNuvioProviders,
  probeStreams,
  refreshPlaylist,
  saveAppState,
  syncNuvioAddons,
  triggerProbeScan,
} from './api';
import {
  AppSettings,
  AppState,
  Catalog,
  MediaItem,
  NavTab,
  NuvioAddonInfo,
  NuvioMetaDetail,
  ProbeResult,
  ScanStatus,
  StreamingProvider,
} from './types';
import { StreamingHubView } from './components/StreamingHubView';
import { Sidebar } from './components/Sidebar';
import { HeroSpotlight, SpotlightTarget } from './components/HeroSpotlight';
import { MediaCard, MediaRail } from './components/MediaRail';
import { LiveTvView } from './components/LiveTvView';
import { PlaylistManagerView } from './components/PlaylistManagerView';
import { CommandSearchModal } from './components/CommandSearchModal';
import { PlayerController } from './components/PlayerController';
import { useTvRemote } from './hooks/useTvRemote';

export function App() {
  const [appState, setAppState] = useState<AppState | null>(null);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [activeProviderId, setActiveProviderId] = useState<string>('nfx');
  const [providers, setProviders] = useState<StreamingProvider[]>([]);
  const [nuvioAddons, setNuvioAddons] = useState<NuvioAddonInfo[]>([]);
  const [selectedStreamingDetail, setSelectedStreamingDetail] = useState<NuvioMetaDetail | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);

  const [playingItem, setPlayingItem] = useState<MediaItem | null>(null);

  useEffect(() => {
    const qs = new URLSearchParams(window.location.search);
    const tvParam = qs.get('tv');
    if (tvParam === '1') window.localStorage.setItem('atlas_tv_mode', '1');
    if (tvParam === '0') window.localStorage.removeItem('atlas_tv_mode');
    const ua = navigator.userAgent || '';
    const isSmartTvUa = /web0s|webos|tizen|smart-tv|smarttv|android tv|bravia|aft/i.test(ua);
    const enabled = tvParam === '1' || window.localStorage.getItem('atlas_tv_mode') === '1' || isSmartTvUa;
    document.body.classList.toggle('tv-mode', enabled);
  }, []);
  const [playerMinimized, setPlayerMinimized] = useState(false);

  const [probeMap, setProbeMap] = useState<Record<string, ProbeResult>>({});
  const [scanStatus, setScanStatus] = useState<ScanStatus | undefined>(undefined);
  const [probing, setProbing] = useState(false);
  const [ambientRgb, setAmbientRgb] = useState('16, 185, 129');

  useEffect(() => {
    fetchBootstrap()
      .then((res) => {
        setAppState(res.state);
        setCatalog(res.catalog);
        if (res.probeMap) setProbeMap(res.probeMap);
        if (res.scanStatus) setScanStatus(res.scanStatus);
      })
      .catch((err) => {
        setLoadError(err instanceof Error ? err.message : 'Falha ao carregar catálogo');
      })
      .finally(() => setLoading(false));

    fetchNuvioProviders()
      .then((res) => {
        setProviders(res.providers || []);
        setNuvioAddons(res.addons || []);
      })
      .catch(() => {});
  }, []);

  // Poll leve enquanto o scan automático de sinais roda em background
  useEffect(() => {
    if (!scanStatus?.running) return;
    const id = window.setInterval(() => {
      fetchBootstrap()
        .then((res) => {
          setCatalog(res.catalog);
          if (res.probeMap) setProbeMap(res.probeMap);
          if (res.scanStatus) setScanStatus(res.scanStatus);
        })
        .catch(() => {});
    }, 4000);
    return () => window.clearInterval(id);
  }, [scanStatus?.running]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const allItemsMap = useMemo(() => {
    const map = new Map<string, MediaItem>();
    if (!catalog) return map;
    for (const c of catalog.channels) map.set(c.id, c);
    return map;
  }, [catalog]);

  const handlePlayMedia = useCallback(
    (item: MediaItem) => {
      setPlayingItem(item);
      setPlayerMinimized(item.kind === 'radio');
      if (appState) {
        const nextRecent = [item.id, ...appState.recentIds.filter((id) => id !== item.id)].slice(0, 30);
        setAppState({ ...appState, recentIds: nextRecent });
        saveAppState({ recentIds: nextRecent }).catch(() => {});
      }
    },
    [appState]
  );

  const handleToggleFavorite = useCallback(
    (id: string) => {
      if (!appState) return;
      const exists = appState.favorites.includes(id);
      const nextFavs = exists
        ? appState.favorites.filter((f) => f !== id)
        : [id, ...appState.favorites];
      setAppState({ ...appState, favorites: nextFavs });
      saveAppState({ favorites: nextFavs }).catch(() => {});
    },
    [appState]
  );

  const handleSaveProgress = useCallback(
    (item: MediaItem, positionSec: number, durationSec: number) => {
      setAppState((prev) => {
        if (!prev) return prev;
        const nextProgress = {
          ...prev.watchProgress,
          [item.id]: { positionSec, durationSec, updatedAt: Date.now() },
        };
        saveAppState({ watchProgress: nextProgress }).catch(() => {});
        return { ...prev, watchProgress: nextProgress };
      });
    },
    []
  );

  const handleProbeItems = useCallback(
    async (items: Array<string | { url: string; referrer?: string; userAgent?: string }>) => {
      if (items.length === 0) return;
      setProbing(true);
      try {
        const results = await probeStreams(items);
        setProbeMap((prev) => ({ ...prev, ...results }));
      } finally {
        setProbing(false);
      }
    },
    []
  );

  const handleUpdateSettings = useCallback(
    (patch: Partial<AppSettings>) => {
      if (!appState) return;
      const nextSettings = { ...appState.settings, ...patch };
      setAppState({ ...appState, settings: nextSettings });
      saveAppState({ settings: nextSettings }).catch(() => {});
    },
    [appState]
  );

  const handleTogglePlaylist = useCallback(
    async (id: string) => {
      if (!appState) return;
      const nextPlaylists = appState.playlists.map((p) =>
        p.id === id ? { ...p, enabled: !p.enabled } : p
      );
      const res = await saveAppState({ playlists: nextPlaylists });
      setAppState(res.state);
      if (res.catalog) setCatalog(res.catalog);
    },
    [appState]
  );

  const handleZapChannel = useCallback(
    (delta: 1 | -1) => {
      if (!playingItem || playingItem.kind !== 'live' || !catalog) return;
      const sameCategory = catalog.channels.filter(
        (c) =>
          c.health !== 'offline' &&
          c.category === playingItem.category &&
          (!playingItem.country || c.country === playingItem.country)
      );
      const pool =
        sameCategory.length > 1
          ? sameCategory
          : catalog.channels.filter((c) => c.health !== 'offline');
      if (pool.length === 0) return;
      const idx = pool.findIndex((c) => c.id === playingItem.id);
      const nextIdx = idx < 0 ? 0 : (idx + delta + pool.length) % pool.length;
      handlePlayMedia(pool[nextIdx]);
    },
    [playingItem, catalog, handlePlayMedia]
  );

  useTvRemote({
    disabled: Boolean(playingItem && !playerMinimized) || searchOpen,
    onBack: () => {
      if (searchOpen) {
        setSearchOpen(false);
        return true;
      }
      if (playingItem && !playerMinimized) {
        setPlayerMinimized(true);
        return true;
      }
      if (selectedStreamingDetail) {
        setSelectedStreamingDetail(null);
        return true;
      }
      return false;
    },
  });

  const spotlightTargets = useMemo<SpotlightTarget[]>(() => {
    if (!catalog) return [];
    const list: SpotlightTarget[] = [];
    const findHealthy = (kw: string) =>
      catalog.channels.find(
        (c) => c.title.toLowerCase().includes(kw) && c.country === 'BR' && c.health !== 'offline'
      );

    const cultura = findHealthy('tv cultura');
    if (cultura) {
      list.push({
        type: 'media',
        item: cultura,
        subtitle: 'Programação cultural, educativa e jornalística ao vivo com sinal verificado.',
      });
    }

    const sbt = findHealthy('sbt');
    if (sbt) {
      list.push({
        type: 'media',
        item: sbt,
        subtitle: 'Entretenimento, jornalismo e programas ao vivo da rede SBT.',
      });
    }

    const redbull = findHealthy('red bull');
    if (redbull) {
      list.push({
        type: 'media',
        item: redbull,
        subtitle: 'Esportes radicais, automobilismo e documentários ao vivo em streaming contínuo.',
      });
    }

    if (list.length === 0) {
      const firstOk = catalog.channels.find((c) => c.health !== 'offline') || catalog.channels[0];
      if (firstOk) {
        list.push({
          type: 'media',
          item: firstOk,
          subtitle: 'Transmissão ao vivo disponível imediatamente no ATLAS TV.',
        });
      }
    }
    return list;
  }, [catalog]);

  const nextEpisode = null;

  const probeSummary = useMemo(() => {
    const vals = Object.values(probeMap);
    if (vals.length === 0) return null;
    const online = vals.filter((v) => v.ok);
    const avgLatency =
      online.length > 0
        ? Math.round(online.reduce((acc, v) => acc + v.latencyMs, 0) / online.length)
        : 0;
    return { total: vals.length, online: online.length, avgLatency };
  }, [probeMap]);

  if (loading || !appState || !catalog) {
    return (
      <div
        className="app-shell"
        style={{ alignItems: 'center', justifyContent: 'center', flexDirection: 'column', gap: 16 }}
      >
        <img src="/atlas-ribbon.png" alt="ATLAS TV" style={{ width: 58, height: 58 }} />
        <div style={{ fontFamily: 'var(--font-display)', fontSize: '1.15rem', fontWeight: 600 }}>
          {loadError ? `Erro ao iniciar ATLAS TV: ${loadError}` : 'Carregando catálogo ATLAS TV...'}
        </div>
      </div>
    );
  }

  const continueWatchingItems = appState.recentIds
    .map((id) => allItemsMap.get(id))
    .filter((x): x is MediaItem => Boolean(x))
    .slice(0, 14);

  const healthyBr = catalog.channels.filter((c) => c.country === 'BR' && c.health !== 'offline');
  const brFeatured = healthyBr.slice(0, 20);
  const newsAndSports = healthyBr
    .filter((c) => c.category === 'Notícias & Jornalismo' || c.category === 'Esportes')
    .slice(0, 18);
  const kidsChannels = healthyBr
    .filter((c) => c.category === 'Infantil & Família' || c.category === 'Animes & Geek')
    .slice(0, 16);

  const favoriteItems = appState.favorites
    .map((id) => allItemsMap.get(id))
    .filter((x): x is MediaItem => Boolean(x));

  const ambientStyle: React.CSSProperties =
    appState.settings.backgroundMode === 'minimal'
      ? {}
      : {
          background: `radial-gradient(ellipse 80% 50% at 62% -5%, rgba(${ambientRgb}, 0.16) 0%, transparent 70%)`,
        };

  return (
    <div className="app-shell" data-accent={appState.settings.accent}>
      <div className="ambient-backdrop" style={ambientStyle} />

      <Sidebar
        activeTab={activeTab}
        activeProviderId={activeProviderId}
        providers={providers}
        onSelectTab={(tab) => {
          setActiveTab(tab);
          if (tab !== 'streaming') setSelectedStreamingDetail(null);
        }}
        onSelectProvider={(providerId) => {
          setActiveProviderId(providerId);
          setSelectedStreamingDetail(null);
          setActiveTab('streaming');
        }}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((prev) => !prev)}
        onOpenSearch={() => setSearchOpen(true)}
        stats={catalog.stats}
        favoritesCount={appState.favorites.length}
      />

      <main className="main-viewport">
        {activeTab === 'home' && (
          <>
            <HeroSpotlight
              targets={spotlightTargets}
              backgroundMode={appState.settings.backgroundMode}
              favorites={appState.favorites}
              onPlayMedia={handlePlayMedia}
              onOpenSeries={() => setActiveTab('live')}
              onToggleFavorite={handleToggleFavorite}
              onAccentChange={setAmbientRgb}
            />

            <MediaRail
              title="Continuar Assistindo"
              items={continueWatchingItems}
              favorites={appState.favorites}
              progressMap={appState.watchProgress}
              probeMap={probeMap}
              onPlay={handlePlayMedia}
              onToggleFavorite={handleToggleFavorite}
            />

            <MediaRail
              title="TV Aberta & Destaques Brasil"
              items={brFeatured}
              favorites={appState.favorites}
              progressMap={appState.watchProgress}
              probeMap={probeMap}
              onPlay={handlePlayMedia}
              onToggleFavorite={handleToggleFavorite}
              actionLabel="Ver todos"
              onAction={() => setActiveTab('live')}
            />

            <MediaRail
              title="Notícias & Esportes"
              items={newsAndSports}
              favorites={appState.favorites}
              progressMap={appState.watchProgress}
              probeMap={probeMap}
              onPlay={handlePlayMedia}
              onToggleFavorite={handleToggleFavorite}
            />

            <MediaRail
              title="Infantil & Animes"
              items={kidsChannels}
              favorites={appState.favorites}
              progressMap={appState.watchProgress}
              probeMap={probeMap}
              onPlay={handlePlayMedia}
              onToggleFavorite={handleToggleFavorite}
            />
          </>
        )}

        {activeTab === 'live' && (
          <LiveTvView
            channels={catalog.channels}
            categories={catalog.categories}
            favorites={appState.favorites}
            progressMap={appState.watchProgress}
            probeMap={probeMap}
            scanStatus={scanStatus}
            probing={probing}
            onProbeItems={handleProbeItems}
            onPlay={handlePlayMedia}
            onToggleFavorite={handleToggleFavorite}
          />
        )}

        {activeTab === 'library' && (
          <div>
            <div className="page-header">
              <div>
                <h1 className="page-title">Minha Lista & Recentes</h1>
                <p className="page-subtitle">
                  {favoriteItems.length === 1 ? '1 favorito salvo' : `${favoriteItems.length} favoritos salvos`} · {continueWatchingItems.length} reproduzidos recentemente
                </p>
              </div>
              {continueWatchingItems.length > 0 && (
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => {
                    setAppState({ ...appState, recentIds: [] });
                    saveAppState({ recentIds: [] }).catch(() => {});
                  }}
                >
                  Limpar histórico
                </button>
              )}
            </div>

            {favoriteItems.length > 0 ? (
              <section className="section-block">
                <h2 className="section-title" style={{ marginBottom: 14 }}>
                  Favoritos
                </h2>
                <div className="cards-grid">
                  {favoriteItems.map((item) => (
                    <MediaCard
                      key={item.id}
                      item={item}
                      isFavorite={true}
                      progress={appState.watchProgress[item.id]}
                      probe={probeMap[item.url]}
                      onPlay={handlePlayMedia}
                      onToggleFavorite={handleToggleFavorite}
                    />
                  ))}
                </div>
              </section>
            ) : (
              <div
                style={{
                  padding: 36,
                  borderRadius: 16,
                  border: '1px solid var(--border-subtle)',
                  background: 'var(--bg-surface)',
                  color: 'var(--text-secondary)',
                  marginBottom: 28,
                }}
              >
                Nenhum canal ou título favoritado ainda. Clique no ícone de coração em qualquer card para salvar aqui.
              </div>
            )}

            <MediaRail
              title="Reproduzidos Recentemente"
              items={continueWatchingItems}
              favorites={appState.favorites}
              progressMap={appState.watchProgress}
              probeMap={probeMap}
              onPlay={handlePlayMedia}
              onToggleFavorite={handleToggleFavorite}
            />
          </div>
        )}

        {activeTab === 'playlists' && (
          <PlaylistManagerView
            playlists={appState.playlists}
            nuvioAddons={nuvioAddons}
            stats={catalog.stats}
            settings={appState.settings}
            probing={probing}
            probeSummary={probeSummary}
            onAddPlaylist={async (payload) => {
              const res = await addPlaylist(payload);
              setAppState(res.state);
              setCatalog(res.catalog);
            }}
            onRefreshPlaylist={async (id) => {
              const res = await refreshPlaylist(id);
              setAppState(res.state);
              setCatalog(res.catalog);
            }}
            onTogglePlaylist={handleTogglePlaylist}
            onDeletePlaylist={async (id) => {
              const res = await deletePlaylist(id);
              setAppState(res.state);
              setCatalog(res.catalog);
            }}
            onSyncAddons={async (url) => {
              const res = await syncNuvioAddons(url);
              setNuvioAddons(res.addons || []);
            }}
            onProbeAll={() => {
              triggerProbeScan()
                .then((res) => setScanStatus(res.scanStatus))
                .catch(() => {});
            }}
            onUpdateSettings={handleUpdateSettings}
          />
        )}

        {activeTab === 'streaming' && providers.length > 0 && (
          <StreamingHubView
            provider={providers.find((p) => p.id === activeProviderId) || providers[0]}
            selectedDetail={selectedStreamingDetail}
            onSelectDetail={setSelectedStreamingDetail}
            onPlayMedia={handlePlayMedia}
          />
        )}
      </main>

      <CommandSearchModal
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        channels={catalog.channels}
        onPlayMedia={handlePlayMedia}
      />

      <PlayerController
        item={playingItem}
        minimized={playerMinimized}
        channels={catalog.channels}
        autoFallback={appState.settings.autoFallback}
        autoPlayNext={appState.settings.autoPlayNext}
        savedProgress={playingItem ? appState.watchProgress[playingItem.id] : undefined}
        nextEpisode={nextEpisode}
        onMinimize={() => setPlayerMinimized(true)}
        onExpand={() => setPlayerMinimized(false)}
        onClose={() => setPlayingItem(null)}
        onSelectChannel={handlePlayMedia}
        onZapChannel={handleZapChannel}
        onSaveProgress={handleSaveProgress}
      />
    </div>
  );
}

export default App;
