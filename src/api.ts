import {
  AppState,
  Catalog,
  NuvioAddonInfo,
  NuvioCatalogItem,
  NuvioMetaDetail,
  ProbeResult,
  ScanStatus,
  SignalSource,
  StreamingProvider,
  SubtitleTrack,
} from './types';

export interface BootstrapResponse {
  state: AppState;
  catalog: Catalog;
  probeMap?: Record<string, ProbeResult>;
  scanStatus?: ScanStatus;
}

export function getApiBase(): string {
  if (typeof window === 'undefined') return '';
  try {
    const qs = new URLSearchParams(window.location.search);
    const fromQuery = qs.get('server');
    if (fromQuery) {
      const clean = fromQuery.replace(/\/+$/, '');
      window.localStorage.setItem('atlas_tv_server_url', clean);
      return clean;
    }
    const stored = window.localStorage.getItem('atlas_tv_server_url');
    if (stored) return stored.replace(/\/+$/, '');
    const injected = (window as unknown as { __ATLAS_TV_SERVER__?: string }).__ATLAS_TV_SERVER__;
    if (injected) return injected.replace(/\/+$/, '');
  } catch {
    // ignore storage errors
  }
  return '';
}

export function setApiBase(url: string): void {
  if (typeof window === 'undefined') return;
  const clean = url.trim().replace(/\/+$/, '');
  if (!clean) window.localStorage.removeItem('atlas_tv_server_url');
  else window.localStorage.setItem('atlas_tv_server_url', clean);
}

export function apiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const base = getApiBase();
  return base ? `${base}${path.startsWith('/') ? path : `/${path}`}` : path;
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(apiUrl(url), {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Erro HTTP ${res.status}`);
  }
  return data as T;
}

export function fetchBootstrap(refresh = false): Promise<BootstrapResponse> {
  return requestJson<BootstrapResponse>(`/api/bootstrap${refresh ? '?refresh=1' : ''}`);
}

export function saveAppState(patch: Partial<AppState>): Promise<{ state: AppState; catalog?: Catalog }> {
  return requestJson<{ state: AppState; catalog?: Catalog }>('/api/state', {
    method: 'PUT',
    body: JSON.stringify(patch),
  });
}

export function addPlaylist(payload: {
  name: string;
  url?: string;
  rawContent?: string;
}): Promise<BootstrapResponse> {
  return requestJson<BootstrapResponse>('/api/playlists', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function refreshPlaylist(id: string): Promise<BootstrapResponse> {
  return requestJson<BootstrapResponse>(`/api/playlists/${encodeURIComponent(id)}/refresh`, {
    method: 'POST',
  });
}

export function deletePlaylist(id: string): Promise<BootstrapResponse> {
  return requestJson<BootstrapResponse>(`/api/playlists/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export async function probeStreams(
  items: Array<string | { url: string; referrer?: string; userAgent?: string }>
): Promise<Record<string, ProbeResult>> {
  const res = await requestJson<{ results: Record<string, ProbeResult> }>('/api/probe', {
    method: 'POST',
    body: JSON.stringify({ items }),
  });
  return res.results;
}

export function triggerProbeScan(): Promise<{ started: boolean; scanStatus: ScanStatus }> {
  return requestJson<{ started: boolean; scanStatus: ScanStatus }>('/api/probe/scan', {
    method: 'POST',
  });
}

export function proxiedImageUrl(url?: string): string {
  if (!url) return '';
  return apiUrl(`/api/proxy/image?url=${encodeURIComponent(url)}`);
}

export function fetchNuvioProviders(): Promise<{
  providers: StreamingProvider[];
  addons: NuvioAddonInfo[];
}> {
  return requestJson('/api/nuvio/providers');
}

export function fetchNuvioCatalog(
  provider: string,
  type: 'all' | 'movie' | 'series' = 'all',
  search = ''
): Promise<{ items: NuvioCatalogItem[] }> {
  const qs = `provider=${encodeURIComponent(provider)}&type=${encodeURIComponent(type)}${
    search ? `&search=${encodeURIComponent(search)}` : ''
  }`;
  return requestJson(`/api/nuvio/catalog?${qs}`);
}

export function fetchNuvioMeta(
  type: 'movie' | 'series',
  id: string
): Promise<{ meta: NuvioMetaDetail }> {
  return requestJson(`/api/nuvio/meta?type=${encodeURIComponent(type)}&id=${encodeURIComponent(id)}`);
}

export function fetchNuvioStreams(
  type: 'movie' | 'series',
  id: string,
  imdbId = ''
): Promise<{ streams: SignalSource[]; subtitles: SubtitleTrack[]; p2pCount: number }> {
  return requestJson(
    `/api/nuvio/streams?type=${encodeURIComponent(type)}&id=${encodeURIComponent(id)}&imdbId=${encodeURIComponent(imdbId)}`
  );
}

export function syncNuvioAddons(url?: string): Promise<{ addons: NuvioAddonInfo[] }> {
  return requestJson('/api/nuvio/addons', {
    method: 'POST',
    body: JSON.stringify(url ? { url } : { reload: true }),
  });
}
