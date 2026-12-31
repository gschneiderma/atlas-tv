import fs from 'node:fs/promises';
import path from 'node:path';

const NUVIO_ADDONS_PATHS = [
  path.join(process.env.HOME || '/tmp', '.var/app/com.nuvio.media.desktop/config/nuvio/nuvio_addons.properties'),
  path.join(process.env.HOME || '/tmp', 'stremio-nuvio-backup-final-2026-12-25/nuvio/nuvio_addons.properties'),
];

const PUBLIC_FALLBACK_ADDONS = [
  'https://catalog.nuvio.tv/%7B%22language%22%3A%22pt-BR%22%2C%22region%22%3A%22BR%22%7D/manifest.json',
  'https://v3-cinemeta.strem.io/manifest.json',
  'https://opensubtitles-v3.strem.io/manifest.json',
];

export const STREAMING_PROVIDERS = [
  {
    id: 'nfx',
    name: 'Netflix',
    short: 'N',
    color: '#E50914',
    catalogs: [
      { type: 'movie', id: 'streaming.nfx', fallback: 'netflix-movies' },
      { type: 'series', id: 'streaming.nfx', fallback: 'netflix-series' },
    ],
  },
  {
    id: 'amp',
    name: 'Prime Video',
    short: 'PV',
    color: '#00A8E1',
    catalogs: [
      { type: 'movie', id: 'streaming.amp', fallback: 'prime-video-movies' },
      { type: 'series', id: 'streaming.amp', fallback: 'prime-video-series' },
    ],
  },
  {
    id: 'hbm',
    name: 'Max',
    short: 'MX',
    color: '#3B82F6',
    catalogs: [
      { type: 'series', id: 'streaming.hbm' },
      { type: 'movie', id: 'streaming.hbm' },
    ],
  },
  {
    id: 'dnp',
    name: 'Disney+',
    short: 'D+',
    color: '#2563EB',
    catalogs: [
      { type: 'movie', id: 'streaming.dnp', fallback: 'disney-plus-movies' },
      { type: 'series', id: 'streaming.dnp', fallback: 'disney-plus-series' },
    ],
  },
  {
    id: 'gop',
    name: 'Globoplay',
    short: 'GP',
    color: '#FB2C36',
    catalogs: [
      { type: 'series', id: 'streaming.gop' },
      { type: 'movie', id: 'streaming.gop' },
    ],
  },
  {
    id: 'atp',
    name: 'Apple TV+',
    short: 'TV',
    color: '#A1A1AA',
    catalogs: [
      { type: 'series', id: 'streaming.atp' },
      { type: 'movie', id: 'streaming.atp' },
    ],
  },
  {
    id: 'pmp',
    name: 'Paramount+',
    short: 'P+',
    color: '#38BDF8',
    catalogs: [
      { type: 'movie', id: 'streaming.pmp_movie' },
      { type: 'series', id: 'streaming.pmp_series' },
    ],
  },
  {
    id: 'cru',
    name: 'Crunchyroll',
    short: 'CR',
    color: '#F97316',
    catalogs: [
      { type: 'series', id: 'streaming.cru' },
      { type: 'movie', id: 'streaming.cru_movie' },
    ],
  },
  {
    id: 'mub',
    name: 'MUBI',
    short: 'MB',
    color: '#8B5CF6',
    catalogs: [
      { type: 'movie', id: 'streaming.mub' },
      { type: 'series', id: 'streaming.mub_series' },
    ],
  },
];

let addonsCache = { loadedAt: 0, list: [] };
const catalogCache = new Map();
const metaCache = new Map();

async function fetchJsonWithTimeout(url, timeoutMs = 9500) {
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function unescapePropertiesValue(val) {
  return val.replace(/\\:/g, ':').replace(/\\\//g, '/').replace(/\\=/g, '=');
}

async function readLocalNuvioAddonUrls() {
  for (const filePath of NUVIO_ADDONS_PATHS) {
    try {
      const txt = await fs.readFile(filePath, 'utf8');
      const mUrls = txt.match(/installed_addon_urls_1=(\[.*?\])/);
      if (!mUrls) continue;
      const urls = JSON.parse(unescapePropertiesValue(mUrls[1]));
      let enabledStates = {};
      const mEnabled = txt.match(/addon_enabled_states_1=(\{.*?\})/);
      if (mEnabled) {
        try {
          enabledStates = JSON.parse(unescapePropertiesValue(mEnabled[1]));
        } catch {
          enabledStates = {};
        }
      }
      return urls.filter((u) => enabledStates[u] !== false);
    } catch {
      // Tenta próximo arquivo
    }
  }
  return [];
}

function hasResource(manifest, name) {
  const resources = Array.isArray(manifest?.resources) ? manifest.resources : [];
  return resources.some((r) => (typeof r === 'string' ? r === name : r?.name === name));
}

export async function loadNuvioAddons(extraUrls = [], force = false) {
  if (!force && addonsCache.list.length > 0 && Date.now() - addonsCache.loadedAt < 30 * 60 * 1000) {
    return addonsCache.list;
  }

  const localUrls = await readLocalNuvioAddonUrls();
  const combined = Array.from(
    new Set([
      ...(localUrls.length > 0 ? localUrls : PUBLIC_FALLBACK_ADDONS),
      ...(Array.isArray(extraUrls) ? extraUrls : []),
    ])
  ).filter((u) => /^https?:\/\//i.test(u));

  const results = await Promise.allSettled(
    combined.map(async (manifestUrl) => {
      const manifest = await fetchJsonWithTimeout(manifestUrl, 8000);
      const baseUrl = manifestUrl.replace(/\/manifest\.json(?:\?.*)?$/i, '');
      const uObj = new URL(manifestUrl);
      return {
        id: manifest.id || uObj.hostname,
        name: manifest.name || uObj.hostname,
        version: manifest.version || '1.0.0',
        host: uObj.hostname,
        baseUrl,
        manifestUrl,
        catalogs: Array.isArray(manifest.catalogs) ? manifest.catalogs : [],
        hasCatalog: hasResource(manifest, 'catalog'),
        hasMeta: hasResource(manifest, 'meta'),
        hasStream: hasResource(manifest, 'stream'),
        hasSubtitles: hasResource(manifest, 'subtitles'),
      };
    })
  );

  const loaded = results
    .filter((r) => r.status === 'fulfilled')
    .map((r) => r.value);

  addonsCache = { loadedAt: Date.now(), list: loaded };
  return loaded;
}

export function sanitizeAddonsForUi(addons) {
  return addons.map((a) => ({
    id: a.id,
    name: a.name,
    version: a.version,
    host: a.host,
    catalogsCount: a.catalogs.length,
    resources: [
      a.hasCatalog ? 'catalog' : null,
      a.hasMeta ? 'meta' : null,
      a.hasStream ? 'stream' : null,
      a.hasSubtitles ? 'subtitles' : null,
    ].filter(Boolean),
  }));
}

function normalizeMetaCard(m, fallbackType) {
  const id = String(m.id || '');
  const imdbId = m.imdb_id || (id.startsWith('tt') ? id.split(':')[0] : '');
  const yearRaw = m.releaseInfo || m.year || '';
  const yearMatch = String(yearRaw).match(/\d{4}/);
  return {
    id,
    imdbId,
    type: m.type === 'series' || fallbackType === 'series' ? 'series' : 'movie',
    title: m.name || 'Sem título',
    poster: m.poster || '',
    background: m.background || m.poster || '',
    year: yearMatch ? yearMatch[0] : '',
    imdbRating: m.imdbRating ? String(m.imdbRating) : '',
    description: m.description || '',
    genres: Array.isArray(m.genres) ? m.genres : [],
  };
}

export async function getProviderCatalog(providerId, mediaType = 'all', searchQuery = '', extraUrls = []) {
  const addons = await loadNuvioAddons(extraUrls);
  const q = String(searchQuery || '').trim();

  if (q) {
    const searchKey = `search:${mediaType}:${q.toLowerCase()}`;
    const cached = catalogCache.get(searchKey);
    if (cached && Date.now() - cached.at < 5 * 60 * 1000) return cached.items;

    const types = mediaType === 'all' ? ['movie', 'series'] : [mediaType];
    const items = [];
    const seen = new Set();

    const searchTargets = [
      ...addons
        .filter((a) => a.hasCatalog && /cinemeta|aiometadata|nuvio/i.test(`${a.name} ${a.host}`))
        .map((a) => a.baseUrl),
      'https://v3-cinemeta.strem.io',
    ];
    const uniqueTargets = Array.from(new Set(searchTargets));
    const qWords = q.toLowerCase().split(/\s+/).filter(Boolean);

    await Promise.allSettled(
      types.flatMap((t) =>
        uniqueTargets.slice(0, 3).map(async (baseUrl) => {
          const url = `${baseUrl}/catalog/${encodeURIComponent(t)}/top/search=${encodeURIComponent(q)}.json`;
          const data = await fetchJsonWithTimeout(url, 8000);
          for (const raw of data.metas || []) {
            const card = normalizeMetaCard(raw, t);
            const titleLower = card.title.toLowerCase();
            if (card.id && qWords.some((w) => titleLower.includes(w)) && !seen.has(`${card.type}:${card.id}`)) {
              seen.add(`${card.type}:${card.id}`);
              items.push(card);
            }
          }
        })
      )
    );

    catalogCache.set(searchKey, { at: Date.now(), items });
    return items;
  }

  const provider = STREAMING_PROVIDERS.find((p) => p.id === providerId) || STREAMING_PROVIDERS[0];
  const cacheKey = `${provider.id}:${mediaType}`;
  const cached = catalogCache.get(cacheKey);
  if (cached && Date.now() - cached.at < 10 * 60 * 1000) {
    return cached.items;
  }

  const catalogAddons = addons.filter((a) => a.hasCatalog);
  const targets = provider.catalogs.filter((c) => mediaType === 'all' || c.type === mediaType);
  const results = [];
  const seen = new Set();

  await Promise.allSettled(
    targets.map(async (spec) => {
      const candidates = [];
      for (const a of catalogAddons) {
        if (a.catalogs.some((c) => c.type === spec.type && c.id === spec.id)) {
          candidates.push(`${a.baseUrl}/catalog/${spec.type}/${spec.id}.json`);
        }
        if (spec.fallback && a.catalogs.some((c) => c.type === spec.type && c.id === spec.fallback)) {
          candidates.push(`${a.baseUrl}/catalog/${spec.type}/${spec.fallback}.json`);
        }
      }

      for (const url of candidates) {
        try {
          const data = await fetchJsonWithTimeout(url, 9000);
          const metas = Array.isArray(data.metas) ? data.metas : [];
          if (metas.length > 0) {
            for (const raw of metas) {
              const card = normalizeMetaCard(raw, spec.type);
              const k = `${card.type}:${card.id}`;
              if (card.id && !seen.has(k)) {
                seen.add(k);
                results.push(card);
              }
            }
            break;
          }
        } catch {
          // Tenta fallback
        }
      }
    })
  );

  catalogCache.set(cacheKey, { at: Date.now(), items: results });
  return results;
}

export async function getItemMeta(type, id, extraUrls = []) {
  const key = `${type}:${id}`;
  const cached = metaCache.get(key);
  if (cached && Date.now() - cached.at < 15 * 60 * 1000) {
    return cached.meta;
  }

  const addons = await loadNuvioAddons(extraUrls);
  const metaAddons = addons
    .filter((a) => a.hasMeta)
    .sort((a, b) => {
      const pa = /aiometadata/i.test(a.name) ? 0 : /cinemeta/i.test(a.name) ? 1 : 2;
      const pb = /aiometadata/i.test(b.name) ? 0 : /cinemeta/i.test(b.name) ? 1 : 2;
      return pa - pb;
    });

  for (const addon of metaAddons) {
    try {
      const data = await fetchJsonWithTimeout(`${addon.baseUrl}/meta/${type}/${encodeURIComponent(id)}.json`, 9000);
      const m = data?.meta;
      if (!m || !m.name) continue;

      const imdbId = m.imdb_id || (String(m.id || '').startsWith('tt') ? String(m.id).split(':')[0] : '');
      const videos = Array.isArray(m.videos)
        ? m.videos.map((v, idx) => ({
            id: v.id || `${imdbId || id}:${v.season ?? 1}:${v.episode ?? idx + 1}`,
            title: v.name || v.title || `Episódio ${v.episode ?? idx + 1}`,
            season: Number(v.season ?? 1),
            episode: Number(v.episode ?? v.number ?? idx + 1),
            overview: v.overview || v.description || '',
            thumbnail: v.thumbnail || m.background || m.poster || '',
            released: v.released ? String(v.released).slice(0, 10) : '',
          }))
        : [];

      videos.sort((a, b) => {
        // Temporada 0 (Especiais) vai para o final
        const sa = a.season === 0 ? 9999 : a.season;
        const sb = b.season === 0 ? 9999 : b.season;
        if (sa !== sb) return sa - sb;
        return a.episode - b.episode;
      });

      const normalized = {
        ...normalizeMetaCard(m, type),
        imdbId,
        runtime: m.runtime || '',
        cast: Array.isArray(m.cast) ? m.cast.slice(0, 8) : [],
        videos,
      };
      metaCache.set(key, { at: Date.now(), meta: normalized });
      return normalized;
    } catch {
      // Tenta próximo addon de meta
    }
  }

  throw new Error('Metadados não encontrados nos addons Nuvio.');
}

function summarizeStreamLabel(s, addonName) {
  const name = String(s.name || addonName || 'Stream').replace(/\s+/g, ' ').trim();
  const desc = String(s.description || s.title || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 2)
    .join(' · ');
  return desc ? `${name} — ${desc}` : name;
}

async function verifyDirectStream(stream) {
  try {
    const headers = {
      Range: 'bytes=0-511',
      'User-Agent': stream.userAgent || 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36',
    };
    if (stream.referrer) headers.Referer = stream.referrer;
    const res = await fetch(stream.url, {
      method: 'GET',
      headers,
      redirect: 'follow',
      signal: AbortSignal.timeout(4000),
    });
    const ct = String(res.headers.get('content-type') || '').toLowerCase();
    const buf = Buffer.from(await res.arrayBuffer().catch(() => new ArrayBuffer(0)));
    const preview = buf.toString('utf8', 0, 256).trimStart();
    const isHls = ct.includes('mpegurl') || preview.startsWith('#EXTM3U');
    const isErrorBody = ct.includes('application/json') || /^<!doctype|^<html/i.test(preview);
    const ok = res.status >= 200 && res.status < 400 && !isErrorBody && (isHls || buf.length > 0 || ct.startsWith('video/') || ct.includes('octet-stream'));
    return { ...stream, verified: ok, isHls };
  } catch {
    return { ...stream, verified: false, isHls: stream.url.toLowerCase().includes('.m3u8') };
  }
}

export async function resolveAddonStreams(type, streamId, imdbId = '', extraUrls = []) {
  const addons = await loadNuvioAddons(extraUrls);
  const streamAddons = addons.filter((a) => a.hasStream);
  const subtitleAddons = addons.filter((a) => a.hasSubtitles);

  const idsToTry = Array.from(new Set([streamId, imdbId].filter(Boolean)));
  const primaryId = idsToTry[0];

  const streamPromises = streamAddons.map(async (addon) => {
    for (const candidateId of idsToTry) {
      try {
        const safeId = encodeURIComponent(candidateId).replace(/%3A/gi, ':');
        const data = await fetchJsonWithTimeout(`${addon.baseUrl}/stream/${type}/${safeId}.json`, 9000);
        const list = Array.isArray(data?.streams) ? data.streams : [];
        if (list.length > 0) {
          return { addonName: addon.name, streams: list };
        }
      } catch {
        // Tenta próximo ID ou ignora timeout do addon
      }
    }
    return { addonName: addon.name, streams: [] };
  });

  const subPromises = subtitleAddons.map(async (addon) => {
    try {
      const safeId = encodeURIComponent(primaryId).replace(/%3A/gi, ':');
      const data = await fetchJsonWithTimeout(`${addon.baseUrl}/subtitles/${type}/${safeId}.json`, 6500);
      return Array.isArray(data?.subtitles) ? data.subtitles : [];
    } catch {
      return [];
    }
  });

  const [streamGroups, subGroups] = await Promise.all([
    Promise.all(streamPromises),
    Promise.all(subPromises),
  ]);

  const directStreams = [];
  const seenUrls = new Set();
  let p2pCount = 0;

  for (const grp of streamGroups) {
    for (const s of grp.streams) {
      if (s.url && /^https?:\/\//i.test(s.url)) {
        if (seenUrls.has(s.url)) continue;
        seenUrls.add(s.url);
        const reqHeaders = s.behaviorHints?.proxyHeaders?.request || {};
        directStreams.push({
          label: summarizeStreamLabel(s, grp.addonName),
          url: s.url,
          addon: grp.addonName,
          referrer: reqHeaders.Referer || reqHeaders.referer || undefined,
          userAgent: reqHeaders['User-Agent'] || reqHeaders['user-agent'] || undefined,
          isPortuguese: /portugu[eê]s|dublado|dual|pt-br/i.test(`${s.name || ''} ${s.description || ''} ${s.title || ''}`),
        });
      } else if (s.infoHash) {
        p2pCount++;
      }
    }
  }

  // Priorizar streams em Português e 1080p (máxima compatibilidade Web/Smart TV), mantendo 4K no seletor
  directStreams.sort((a, b) => {
    if (a.isPortuguese !== b.isPortuguese) return a.isPortuguese ? -1 : 1;
    const qa = /1080/i.test(a.label) ? 3 : /720/i.test(a.label) ? 2 : /4k|2160/i.test(a.label) ? 1 : 0;
    const qb = /1080/i.test(b.label) ? 3 : /720/i.test(b.label) ? 2 : /4k|2160/i.test(b.label) ? 1 : 0;
    return qb - qa;
  });

  // Verificar em paralelo quais streams realmente entregam vídeo/HLS válido (elimina 502/403 do topo)
  const headSlice = directStreams.slice(0, 10);
  const tailSlice = directStreams.slice(10);
  const checkedHead = await Promise.all(headSlice.map((s) => verifyDirectStream(s)));
  const workingHead = checkedHead.filter((s) => s.verified);
  const rawFinal = workingHead.length > 0 ? [...workingHead, ...tailSlice] : [...checkedHead, ...tailSlice];

  // Diferenciar rótulos repetidos (ex.: "FrostStream 720p" -> "#1", "#2")
  const labelCounts = new Map();
  for (const s of rawFinal) {
    labelCounts.set(s.label, (labelCounts.get(s.label) || 0) + 1);
  }
  const seenLabels = new Map();
  const finalStreams = rawFinal.map((s) => {
    if ((labelCounts.get(s.label) || 0) <= 1) return s;
    const idx = (seenLabels.get(s.label) || 0) + 1;
    seenLabels.set(s.label, idx);
    return { ...s, label: `${s.label} · #${idx}` };
  });

  const ptSubs = [];
  const seenSubUrls = new Set();
  for (const list of subGroups) {
    for (const sub of list) {
      const lang = String(sub.lang || '').toLowerCase();
      if (!/^(pob|por|pt|pt-br|pb)$/.test(lang)) continue;
      if (!sub.url || !/^https?:\/\//i.test(sub.url) || seenSubUrls.has(sub.url)) continue;
      seenSubUrls.add(sub.url);
      ptSubs.push({
        id: sub.id || `sub_${ptSubs.length}`,
        lang: lang === 'pob' || lang === 'pt-br' ? 'PT-BR' : 'PT',
        label: `Português (${lang.toUpperCase()}) #${ptSubs.length + 1}`,
        url: `/api/nuvio/subtitle.vtt?url=${encodeURIComponent(sub.url)}`,
      });
      if (ptSubs.length >= 8) break;
    }
    if (ptSubs.length >= 8) break;
  }

  return { streams: finalStreams, subtitles: ptSubs, p2pCount };
}

export function convertSrtToVtt(rawText) {
  const clean = String(rawText || '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  if (clean.trimStart().startsWith('WEBVTT')) return clean;
  const converted = clean.replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2');
  return `WEBVTT\n\n${converted}`;
}
