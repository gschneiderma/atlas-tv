export type MediaKind = 'live' | 'episode' | 'movie' | 'radio';
export type StreamHealth = 'online' | 'offline' | 'unknown';

export interface SubtitleTrack {
  id: string;
  lang: string;
  label: string;
  url: string;
}

export interface SignalSource {
  label: string;
  url: string;
  quality?: string;
  referrer?: string;
  userAgent?: string;
  isHls?: boolean;
  verified?: boolean;
}

export interface MediaItem {
  id: string;
  kind: MediaKind;
  title: string;
  rawTitle?: string;
  seriesId?: string;
  seriesTitle?: string;
  episodeNumber?: number;
  logo: string;
  category: string;
  categoryIcon: string;
  categoryOrder?: number;
  format: 'hls' | 'mkv' | 'mp4' | 'audio' | 'unknown';
  country?: string;
  quality?: string;
  regionTag?: string;
  providerTag?: string;
  featuredScore?: number;
  health?: StreamHealth;
  latencyMs?: number;
  url: string;
  referrer?: string;
  userAgent?: string;
  signals: SignalSource[];
  subtitles?: SubtitleTrack[];
  playlistId: string;
}

export interface SeriesCollection {
  id: string;
  title: string;
  category: string;
  categoryIcon: string;
  poster: string;
  episodeCount: number;
  episodes: MediaItem[];
  playlistId: string;
}

export interface CategoryInfo {
  name: string;
  count: number;
  icon: string;
  order?: number;
}

export interface CatalogStats {
  liveChannels: number;
  onlineBrChannels?: number;
  totalSignals: number;
  seriesCount: number;
  episodesCount: number;
  moviesCount: number;
  radiosCount: number;
  categoriesCount: number;
}

export interface Catalog {
  channels: MediaItem[];
  series: SeriesCollection[];
  movies: MediaItem[];
  radios: MediaItem[];
  categories: CategoryInfo[];
  stats: CatalogStats;
}

export interface PlaylistConfig {
  id: string;
  name: string;
  sourceUrl: string;
  resolvedUrl: string;
  enabled: boolean;
  addedAt: number;
  lastUpdatedAt: number;
}

export interface WatchProgressEntry {
  positionSec: number;
  durationSec: number;
  updatedAt: number;
}

export type AccentTheme = 'emerald' | 'violet' | 'ocean' | 'amber';
export type BackgroundMode = 'dominant_color' | 'cinematic' | 'minimal';

export interface AppSettings {
  accent: AccentTheme;
  backgroundMode: BackgroundMode;
  autoFallback: boolean;
  autoPlayNext: boolean;
}

export interface AppState {
  playlists: PlaylistConfig[];
  favorites: string[];
  recentIds: string[];
  watchProgress: Record<string, WatchProgressEntry>;
  settings: AppSettings;
}

export interface ProbeResult {
  url: string;
  ok: boolean;
  status: number;
  latencyMs: number;
  contentType?: string;
  icy?: boolean;
  checkedAt?: number;
  error?: string;
}

export interface ScanStatus {
  running: boolean;
  checked: number;
  total: number;
  updatedAt?: number;
}

export interface StreamingProvider {
  id: string;
  name: string;
  short: string;
  color: string;
}

export interface NuvioAddonInfo {
  id: string;
  name: string;
  version: string;
  host: string;
  catalogsCount: number;
  resources: string[];
}

export interface NuvioCatalogItem {
  id: string;
  imdbId: string;
  type: 'movie' | 'series';
  title: string;
  poster: string;
  background: string;
  year: string;
  imdbRating: string;
  description: string;
  genres: string[];
}

export interface NuvioEpisode {
  id: string;
  title: string;
  season: number;
  episode: number;
  overview: string;
  thumbnail: string;
  released: string;
}

export interface NuvioMetaDetail extends NuvioCatalogItem {
  runtime?: string;
  cast?: string[];
  videos: NuvioEpisode[];
}

export type NavTab = 'home' | 'live' | 'library' | 'playlists' | 'streaming';
