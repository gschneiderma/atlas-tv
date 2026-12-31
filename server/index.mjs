import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { canonicalChannelKey, normalizePlaylistUrl, parseM3U, signalPriorityScore } from './m3uParser.mjs';
import { probeBatch } from './prober.mjs';
import {
  convertSrtToVtt,
  getItemMeta,
  getProviderCatalog,
  loadNuvioAddons,
  resolveAddonStreams,
  sanitizeAddonsForUi,
  STREAMING_PROVIDERS,
} from './nuvioAddons.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(APP_ROOT, 'dist');
const PUBLIC_DIR = path.join(APP_ROOT, 'public');

const CONFIG_DIR = path.join(process.env.HOME || '/tmp', '.config', 'atlas-tv');
const CACHE_DIR = path.join(CONFIG_DIR, 'cache');
const STATE_FILE = path.join(CONFIG_DIR, 'state.json');
const PROBE_CACHE_FILE = path.join(CONFIG_DIR, 'probe-cache.json');

const PORT = Number(process.env.ATLAS_TV_PORT || 47831);
const LAN_ENABLED = process.argv.includes('--lan') || process.env.ATLAS_TV_LAN === '1';
const HOST = LAN_ENABLED ? '0.0.0.0' : (process.env.ATLAS_TV_HOST || '127.0.0.1');
const USER_AGENT =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

const httpKeepAliveAgent = new http.Agent({ keepAlive: true, maxSockets: 64, keepAliveMsecs: 15000 });
const insecureAgent = new https.Agent({ rejectUnauthorized: false, keepAlive: true, maxSockets: 64, keepAliveMsecs: 15000 });

const ALLOWED_CORS_ORIGINS = new Set([
  `http://127.0.0.1:${PORT}`,
  `http://localhost:${PORT}`,
  'http://127.0.0.1:5173',
  'http://localhost:5173',
]);

function getCorsOrigin(req) {
  const origin = req?.headers?.origin;
  if (!origin) return '*';
  if (LAN_ENABLED || origin === 'null' || origin.startsWith('file://') || origin.startsWith('app://')) {
    return '*';
  }
  return ALLOWED_CORS_ORIGINS.has(origin) ? origin : `http://127.0.0.1:${PORT}`;
}

function isPrivateOrLocalHost(hostname) {
  const h = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (!h || h === 'localhost' || h === '::1' || h === '0.0.0.0') return true;
  if (h.startsWith('127.') || h.startsWith('10.') || h.startsWith('169.254.') || h.startsWith('192.168.')) return true;
  return /^172\.(1[6-9]|2\d|3[01])\./.test(h);
}

function assertSafeExternalUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    throw new Error('URL inválida.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('URL bloqueada por política de segurança (apenas HTTP/HTTPS).');
  }
  if (isPrivateOrLocalHost(parsed.hostname)) {
    throw new Error('URL bloqueada por política de segurança (host local/privado).');
  }
  return parsed.toString();
}

async function atomicWriteJson(filePath, data) {
  await ensureDirs();
  const tmp = `${filePath}.${process.pid}.tmp`;
  await fs.writeFile(tmp, typeof data === 'string' ? data : JSON.stringify(data, null, 2));
  await fs.rename(tmp, filePath);
}

const DEFAULT_PLAYLISTS = [
  {
    id: 'ramys-canais-br',
    name: 'Ramys — TV Brasil Completa (FHD/HD)',
    sourceUrl: 'https://raw.githubusercontent.com/Ramys/Iptv-Brasil-2027/HEAD/S%C3%B3-Canais%20(2).m3u8',
    resolvedUrl: 'https://raw.githubusercontent.com/Ramys/Iptv-Brasil-2027/HEAD/S%C3%B3-Canais%20(2).m3u8',
    enabled: true,
    addedAt: 1,
    lastUpdatedAt: 0,
  },
  {
    id: 'ramys-filmes-tmdb',
    name: 'Ramys & Brazuka — Filmes Dublados (TMDB)',
    sourceUrl: 'https://raw.githubusercontent.com/Ramys/Iptv-Brasil-2027/HEAD/Filmes-Series.m3u8',
    resolvedUrl: 'https://raw.githubusercontent.com/Ramys/Iptv-Brasil-2027/HEAD/Filmes-Series.m3u8',
    maxBytes: 4194304,
    enabled: true,
    addedAt: 2,
    lastUpdatedAt: 0,
  },
  {
    id: 'freetv-curated',
    name: 'Free-TV — Canais Abertos HD (CobraTV/Reddit)',
    sourceUrl: 'https://raw.githubusercontent.com/Free-TV/IPTV/master/playlist.m3u8',
    resolvedUrl: 'https://raw.githubusercontent.com/Free-TV/IPTV/master/playlist.m3u8',
    enabled: true,
    addedAt: 3,
    lastUpdatedAt: 0,
  },
  {
    id: 'mariosanthos-brasil',
    name: 'Mario Santos — TV Aberta & Acervo Brasil',
    sourceUrl: 'https://github.com/mariosanthos/IPTV/blob/main/lista%20m3u',
    resolvedUrl: normalizePlaylistUrl('https://github.com/mariosanthos/IPTV/blob/main/lista%20m3u'),
    enabled: true,
    addedAt: 4,
    lastUpdatedAt: 0,
  },
  {
    id: 'iptv-org-brasil',
    name: 'IPTV-Org — Brasil (Canais Brasileiros)',
    sourceUrl: 'https://iptv-org.github.io/iptv/countries/br.m3u',
    resolvedUrl: 'https://iptv-org.github.io/iptv/countries/br.m3u',
    enabled: true,
    addedAt: 5,
    lastUpdatedAt: 0,
  },
  {
    id: 'iptv-org-global',
    name: 'IPTV-Org — Global (Repositório Oficial)',
    sourceUrl: 'https://github.com/iptv-org/iptv',
    resolvedUrl: normalizePlaylistUrl('https://github.com/iptv-org/iptv'),
    enabled: true,
    addedAt: 3,
    lastUpdatedAt: 0,
  },
];

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

let catalogCache = { key: '', data: null };
let probeCache = {};
let scanStatus = { running: false, checked: 0, total: 0, updatedAt: 0 };

function defaultState() {
  return {
    playlists: DEFAULT_PLAYLISTS.map((p) => ({ ...p, addedAt: Date.now() })),
    favorites: [],
    recentIds: [],
    customAddonUrls: [],
    watchProgress: {},
    settings: {
      accent: 'emerald',
      backgroundMode: 'dominant_color',
      autoFallback: true,
      autoPlayNext: true,
    },
  };
}

async function ensureDirs() {
  await fs.mkdir(CONFIG_DIR, { recursive: true });
  await fs.mkdir(CACHE_DIR, { recursive: true });
}

async function loadProbeCache() {
  await ensureDirs();
  try {
    const raw = await fs.readFile(PROBE_CACHE_FILE, 'utf8');
    probeCache = JSON.parse(raw);
  } catch {
    probeCache = {};
  }
}

async function saveProbeCache() {
  await atomicWriteJson(PROBE_CACHE_FILE, JSON.stringify(probeCache));
}

async function readState() {
  await ensureDirs();
  try {
    const raw = await fs.readFile(STATE_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    const mergedPlaylists = Array.isArray(parsed.playlists) ? [...parsed.playlists] : [];
    for (const def of DEFAULT_PLAYLISTS) {
      if (!mergedPlaylists.some((p) => p.id === def.id)) {
        mergedPlaylists.push({ ...def, addedAt: Date.now() });
      }
    }
    return {
      ...defaultState(),
      ...parsed,
      playlists: mergedPlaylists,
      settings: {
        ...defaultState().settings,
        ...(parsed.settings || {}),
      },
    };
  } catch {
    const init = defaultState();
    await fs.writeFile(STATE_FILE, JSON.stringify(init, null, 2));
    return init;
  }
}

async function writeState(nextState) {
  await atomicWriteJson(STATE_FILE, nextState);
}

function fetchBufferWithRedirects(targetUrl, extraHeaders = {}, redirectsLeft = 5, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    let parsed;
    try {
      parsed = new URL(targetUrl);
    } catch (err) {
      reject(err);
      return;
    }

    const isHttps = parsed.protocol === 'https:';
    const client = isHttps ? https : http;
    const req = client.request(
      parsed,
      {
        method: 'GET',
        headers: {
          'User-Agent': USER_AGENT,
          Accept: '*/*',
          ...extraHeaders,
        },
        agent: isHttps ? insecureAgent : httpKeepAliveAgent,
        timeout: timeoutMs,
      },
      (res) => {
        const status = res.statusCode || 0;
        const location = res.headers.location;
        if (status >= 300 && status < 400 && location && redirectsLeft > 0) {
          res.resume();
          const nextUrl = new URL(location, targetUrl).toString();
          fetchBufferWithRedirects(nextUrl, extraHeaders, redirectsLeft - 1, timeoutMs)
            .then(resolve)
            .catch(reject);
          return;
        }
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          resolve({
            status,
            headers: res.headers,
            finalUrl: targetUrl,
            buffer: Buffer.concat(chunks),
          });
        });
      }
    );
    req.on('timeout', () => req.destroy(new Error('Request timeout')));
    req.on('error', reject);
    req.end();
  });
}

async function loadPlaylistContent(playlist, forceRefresh = false) {
  const cacheFile = path.join(CACHE_DIR, `${playlist.id}.m3u`);
  if (!forceRefresh) {
    try {
      const cached = await fs.readFile(cacheFile, 'utf8');
      if (cached.includes('#EXTINF')) return cached;
    } catch {
      // Sem cache ainda
    }
  }

  if (!playlist.resolvedUrl) {
    throw new Error('Playlist sem URL nem conteúdo em cache.');
  }

  const extraHeaders = playlist.maxBytes ? { Range: `bytes=0-${playlist.maxBytes - 1}` } : {};
  const res = await fetchBufferWithRedirects(playlist.resolvedUrl, extraHeaders, 5, 25000);
  if (res.status < 200 || res.status >= 400) {
    throw new Error(`Falha ao baixar playlist (HTTP ${res.status})`);
  }
  let text = res.buffer.toString('utf8');
  if (playlist.maxBytes) {
    const lastExtinf = text.lastIndexOf('\n#EXTINF');
    if (lastExtinf > 0) text = text.slice(0, lastExtinf);
  }
  if (!text.includes('#EXTINF') && !text.includes('#EXTM3U')) {
    throw new Error('O conteúdo retornado não parece ser uma lista M3U válida.');
  }
  await fs.writeFile(cacheFile, text, 'utf8');
  return text;
}

function applyProbeHealthToChannel(ch) {
  if (ch.signals.length > 1) {
    ch.signals.sort((a, b) => {
      const pa = probeCache[a.url];
      const pb = probeCache[b.url];
      const scoreA = pa ? (pa.ok ? 2 : 0) : 1;
      const scoreB = pb ? (pb.ok ? 2 : 0) : 1;
      if (scoreA !== scoreB) return scoreB - scoreA;
      const prioDiff = signalPriorityScore(b) - signalPriorityScore(a);
      if (prioDiff !== 0) return prioDiff;
      if (pa?.ok && pb?.ok) return (pa.latencyMs || 9999) - (pb.latencyMs || 9999);
      return 0;
    });
    ch.url = ch.signals[0].url;
    ch.referrer = ch.signals[0].referrer;
    ch.userAgent = ch.signals[0].userAgent;
  }

  const probeEntries = ch.signals.map((s) => probeCache[s.url]).filter(Boolean);
  const bestOk = probeEntries.find((p) => p.ok);
  if (bestOk) {
    ch.health = 'online';
    ch.latencyMs = bestOk.latencyMs;
  } else if (probeEntries.length === ch.signals.length && probeEntries.length > 0) {
    ch.health = 'offline';
    ch.latencyMs = undefined;
  } else {
    ch.health = 'unknown';
    ch.latencyMs = undefined;
  }
  return ch;
}

async function buildCatalog(state, forceRefresh = false) {
  const probeStamp = scanStatus.updatedAt || Object.keys(probeCache).length;
  const cacheKey = JSON.stringify([
    state.playlists.map((p) => [p.id, p.enabled, p.lastUpdatedAt]),
    probeStamp,
  ]);
  if (!forceRefresh && catalogCache.key === cacheKey && catalogCache.data) {
    return catalogCache.data;
  }

  const mergedChannelsMap = new Map();
  const seenUrls = new Set();
  const allSeries = [];
  const allMovies = [];
  const allRadios = [];
  let updatedState = false;

  for (const pl of state.playlists) {
    if (!pl.enabled) continue;
    try {
      const content = await loadPlaylistContent(pl, forceRefresh);
      if (!pl.lastUpdatedAt || forceRefresh) {
        pl.lastUpdatedAt = Date.now();
        updatedState = true;
      }
      const parsed = parseM3U(content, pl.id);

      for (const ch of parsed.channels) {
        const key = canonicalChannelKey(ch.country || 'INTL', ch.title);
        const existing = mergedChannelsMap.get(key);
        if (!existing) {
          const freshSignals = [];
          for (const s of ch.signals) {
            if (!seenUrls.has(s.url)) {
              seenUrls.add(s.url);
              freshSignals.push(s);
            }
          }
          if (freshSignals.length > 0) {
            mergedChannelsMap.set(key, { ...ch, signals: freshSignals, url: freshSignals[0].url });
          }
        } else {
          for (const s of ch.signals) {
            if (!seenUrls.has(s.url)) {
              seenUrls.add(s.url);
              const idx = existing.signals.length + 1;
              existing.signals.push({
                ...s,
                label: s.quality ? `Sinal ${idx} (${s.quality})` : `Sinal ${idx}`,
              });
            }
          }
          if (!existing.logo && ch.logo) existing.logo = ch.logo;
          if (!existing.quality && ch.quality) existing.quality = ch.quality;
          if ((ch.featuredScore || 0) > (existing.featuredScore || 0)) {
            existing.featuredScore = ch.featuredScore;
          }
        }
      }

      allSeries.push(...parsed.series);
      allMovies.push(...parsed.movies);
      allRadios.push(...parsed.radios);
    } catch (err) {
      console.error(`[ATLAS TV] Erro na playlist ${pl.name}:`, err.message);
    }
  }

  if (updatedState) {
    await writeState(state);
  }

  const allChannels = Array.from(mergedChannelsMap.values()).map(applyProbeHealthToChannel);
  const healthRank = { online: 0, unknown: 1, offline: 2 };

  for (const r of allRadios) {
    applyProbeHealthToChannel(r);
  }
  allRadios.sort((a, b) => {
    const ha = healthRank[a.health || 'unknown'];
    const hb = healthRank[b.health || 'unknown'];
    if (ha !== hb) return ha - hb;
    return a.title.localeCompare(b.title, 'pt-BR', { numeric: true, sensitivity: 'base' });
  });

  // Agrupar por família/franquia e ordenar variantes (ex.: SporTV, SporTV 2, SporTV 3; Globo Nacional, SP, RJ...)
  const REGION_ORDER = new Map([
    ['nacional', 0],
    ['sp', 1], ['sao paulo', 1],
    ['rj', 2], ['rio', 2], ['rio de janeiro', 2],
    ['mg', 3], ['minas', 3], ['belo horizonte', 3],
    ['df', 4], ['brasilia', 4],
    ['rs', 5], ['porto alegre', 5],
    ['pr', 6], ['parana', 6], ['curitiba', 6],
    ['ba', 7], ['bahia', 7], ['salvador', 7],
    ['pe', 8], ['recife', 8],
    ['ce', 9], ['ceara', 9], ['fortaleza', 9],
    ['go', 10], ['goias', 10], ['goiania', 10],
    ['sc', 11], ['pa', 12], ['am', 13], ['es', 14],
  ]);

  const SPECIAL_VARIANT_ORDER = new Map([
    ['premium', 0], ['action', 1], ['touch', 2], ['pipoca', 3], ['fun', 4], ['cult', 5],
    ['plus', 3], ['family', 4], ['signature', 5], ['mundi', 6], ['pop', 7], ['xtreme', 8],
  ]);

  function getChannelFamilyMeta(rawTitle) {
    const clean = String(rawTitle || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[()]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    // Redes abertas brasileiras (normalizar "tv globo ..." -> "globo", "record tv ..." -> "record", etc.)
    const networkMatch = clean.match(/^(?:tv\s+)?(globo|sbt|record|band|rede\s*tv!?|cultura)(?:\s+tv)?(?:\s+(.*))?$/);
    if (networkMatch && !clean.startsWith('globonews') && !clean.startsWith('bandnews') && !clean.startsWith('bandsports') && !clean.startsWith('record news')) {
      const fam = networkMatch[1].replace(/\s+/g, '');
      const rest = (networkMatch[2] || '').trim();
      if (!rest || rest === 'nacional') return { family: fam, rank: 0 };
      for (const [key, r] of REGION_ORDER.entries()) {
        if (rest === key || rest.endsWith(` ${key}`) || rest.startsWith(`${key} `)) {
          return { family: fam, rank: r };
        }
      }
      return { family: fam, rank: 50 };
    }

    // Canais numerados (ex.: SporTV 2, Premiere 3, HBO Max 04, Disney+ 02, Conmebol Paramount+ 1)
    const numMatch = clean.match(/^(.+?)\s+(\d{1,2})$/);
    if (numMatch) {
      return { family: numMatch[1].trim(), rank: Number(numMatch[2]) };
    }

    // Premiere Clubes -> rank 1 da família "premiere"
    if (clean === 'premiere clubes' || clean === 'premiere') {
      return { family: 'premiere', rank: 1 };
    }

    // Telecine / HBO temáticos
    const telecineMatch = clean.match(/^telecine\s+(\w+)$/);
    if (telecineMatch) {
      return { family: 'telecine', rank: SPECIAL_VARIANT_ORDER.get(telecineMatch[1]) ?? 20 };
    }
    const hboMatch = clean.match(/^hbo(?:\s+(\w+))?$/);
    if (hboMatch) {
      const sub = hboMatch[1];
      if (!sub) return { family: 'hbo', rank: 1 };
      return { family: 'hbo', rank: SPECIAL_VARIANT_ORDER.get(sub) ?? 20 };
    }

    return { family: clean, rank: 1 };
  }

  const familyBestScore = new Map();
  const channelFamilyCache = new Map();
  for (const ch of allChannels) {
    const meta = getChannelFamilyMeta(ch.title);
    channelFamilyCache.set(ch.id, meta);
    const key = `${ch.country || ''}:${healthRank[ch.health || 'unknown']}:${meta.family}`;
    const prev = familyBestScore.get(key) ?? -1;
    if ((ch.featuredScore || 0) > prev) {
      familyBestScore.set(key, ch.featuredScore || 0);
    }
  }

  // Ordenação inteligente: BR primeiro -> online -> unknown -> offline -> melhor score da família -> família -> variante em ordem -> A-Z
  allChannels.sort((a, b) => {
    const aBr = a.country === 'BR' ? 0 : 1;
    const bBr = b.country === 'BR' ? 0 : 1;
    if (aBr !== bBr) return aBr - bBr;

    const ha = healthRank[a.health || 'unknown'];
    const hb = healthRank[b.health || 'unknown'];
    if (ha !== hb) return ha - hb;

    const ma = channelFamilyCache.get(a.id);
    const mb = channelFamilyCache.get(b.id);
    const ka = `${a.country || ''}:${ha}:${ma.family}`;
    const kb = `${b.country || ''}:${hb}:${mb.family}`;
    const fa = familyBestScore.get(ka) ?? (a.featuredScore || 0);
    const fb = familyBestScore.get(kb) ?? (b.featuredScore || 0);
    if (fa !== fb) return fb - fa;

    if (ma.family !== mb.family) {
      return ma.family.localeCompare(mb.family, 'pt-BR', { numeric: true, sensitivity: 'base' });
    }
    if (ma.rank !== mb.rank) return ma.rank - mb.rank;

    return a.title.localeCompare(b.title, 'pt-BR', { numeric: true, sensitivity: 'base' });
  });

  const catCounts = new Map();
  const catMeta = new Map();
  for (const ch of allChannels) {
    catCounts.set(ch.category, (catCounts.get(ch.category) || 0) + 1);
    catMeta.set(ch.category, { icon: ch.categoryIcon, order: ch.categoryOrder || 99 });
  }
  const categories = Array.from(catCounts.entries())
    .sort((a, b) => (catMeta.get(a[0])?.order || 99) - (catMeta.get(b[0])?.order || 99))
    .map(([name, count]) => ({
      name,
      count,
      icon: catMeta.get(name)?.icon || 'tv',
      order: catMeta.get(name)?.order || 99,
    }));

  const data = {
    channels: allChannels,
    series: allSeries,
    movies: allMovies,
    radios: allRadios,
    categories,
    stats: {
      liveChannels: allChannels.length,
      onlineBrChannels: allChannels.filter((c) => c.country === 'BR' && c.health === 'online').length,
      totalSignals: allChannels.reduce((acc, c) => acc + c.signals.length, 0),
      seriesCount: allSeries.length,
      episodesCount: allSeries.reduce((acc, s) => acc + s.episodeCount, 0),
      moviesCount: allMovies.length,
      radiosCount: allRadios.length,
      categoriesCount: categories.length + allSeries.length + (allRadios.length > 0 ? 1 : 0),
    },
  };

  catalogCache = {
    key: JSON.stringify([
      state.playlists.map((p) => [p.id, p.enabled, p.lastUpdatedAt]),
      scanStatus.updatedAt || Object.keys(probeCache).length,
    ]),
    data,
  };
  return data;
}

async function runBackgroundScan(catalog) {
  if (scanStatus.running) return;
  const targets = [];
  const seen = new Set();
  const xtreamByHost = new Map();
  const xtreamRe = /^https?:\/\/([^/]+)\/live\/[^/]+\/[^/]+\/\d+/i;

  for (const ch of catalog.channels) {
    if (ch.country !== 'BR') continue;
    for (const s of ch.signals) {
      if (seen.has(s.url)) continue;
      seen.add(s.url);
      const xm = s.url.match(xtreamRe);
      if (xm) {
        const host = xm[1];
        if (!xtreamByHost.has(host)) xtreamByHost.set(host, []);
        xtreamByHost.get(host).push(s.url);
        if (xtreamByHost.get(host).length <= 2) {
          targets.push({ url: s.url, referrer: s.referrer, userAgent: s.userAgent });
        }
      } else {
        targets.push({ url: s.url, referrer: s.referrer, userAgent: s.userAgent });
      }
    }
  }
  for (const r of catalog.radios) {
    if (!seen.has(r.url)) {
      seen.add(r.url);
      targets.push({ url: r.url, referrer: r.referrer, userAgent: r.userAgent });
    }
  }

  if (targets.length === 0) return;

  scanStatus = { running: true, checked: 0, total: targets.length, updatedAt: scanStatus.updatedAt };
  try {
    const chunkSize = 40;
    for (let i = 0; i < targets.length; i += chunkSize) {
      const slice = targets.slice(i, i + chunkSize);
      const res = await probeBatch(slice, 10, 5500);
      Object.assign(probeCache, res);
      scanStatus.checked = Math.min(targets.length, i + slice.length);
      scanStatus.updatedAt = Date.now();
      catalogCache = { key: '', data: null };
    }
    // Propagar saúde das amostras Xtream para os demais canais do mesmo servidor sem causar flood/ban
    for (const urls of xtreamByHost.values()) {
      const sampleRes = urls.slice(0, 2).map((u) => probeCache[u]).find((p) => p?.ok) || probeCache[urls[0]];
      if (sampleRes) {
        for (const u of urls) {
          if (!probeCache[u]) probeCache[u] = { ...sampleRes, url: u };
        }
      }
    }
    await saveProbeCache();
  } finally {
    scanStatus = {
      running: false,
      checked: targets.length,
      total: targets.length,
      updatedAt: Date.now(),
    };
    catalogCache = { key: '', data: null };
  }
}

function maybeTriggerInitialScan(catalog) {
  const brSignals = catalog.channels
    .filter((c) => c.country === 'BR')
    .flatMap((c) => c.signals.map((s) => s.url));
  const cachedFresh = brSignals.filter((u) => {
    const p = probeCache[u];
    return p && Date.now() - (p.checkedAt || 0) < 30 * 60 * 1000;
  }).length;

  if (cachedFresh < brSignals.length * 0.6 && !scanStatus.running) {
    runBackgroundScan(catalog).catch((err) =>
      console.error('[ATLAS TV] Erro no scan automático:', err.message)
    );
  }
}

function buildProxyParams(url, ref, ua) {
  let qs = `url=${encodeURIComponent(url)}`;
  if (ref) qs += `&ref=${encodeURIComponent(ref)}`;
  if (ua) qs += `&ua=${encodeURIComponent(ua)}`;
  return qs;
}

function isM3uPath(absUrl) {
  try {
    const p = new URL(absUrl).pathname.toLowerCase();
    return p.endsWith('.m3u8') || p.endsWith('.m3u');
  } catch {
    return absUrl.toLowerCase().includes('.m3u8');
  }
}

function rewriteHlsManifest(manifestText, baseUrl, ref, ua) {
  const lines = manifestText.split(/\r?\n/);
  let expectVariantPlaylist = false;

  const rewritten = lines.map((raw) => {
    const line = raw.trim();
    if (!line) return raw;

    if (line.startsWith('#')) {
      if (line.startsWith('#EXT-X-STREAM-INF')) {
        expectVariantPlaylist = true;
      }
      return raw.replace(/URI="([^"]+)"/g, (_, uri) => {
        try {
          const abs = new URL(uri, baseUrl).toString();
          const ep = isM3uPath(abs) ? '/api/proxy/hls' : '/api/proxy/stream';
          return `URI="${ep}?${buildProxyParams(abs, ref, ua)}"`;
        } catch {
          return `URI="${uri}"`;
        }
      });
    }

    try {
      const abs = new URL(line, baseUrl).toString();
      const useHls = expectVariantPlaylist || isM3uPath(abs);
      expectVariantPlaylist = false;
      const ep = useHls ? '/api/proxy/hls' : '/api/proxy/stream';
      return `${ep}?${buildProxyParams(abs, ref, ua)}`;
    } catch {
      expectVariantPlaylist = false;
      return raw;
    }
  });

  return rewritten.join('\n');
}

function sendJson(res, status, data, req = null) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': getCorsOrigin(req),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > 15 * 1024 * 1024) {
        reject(new Error('Payload excedeu o limite de 15MB'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(text ? JSON.parse(text) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function inferVideoContentType(targetUrl, upstreamType) {
  const clean = targetUrl.toLowerCase().split('?')[0];
  if (clean.endsWith('.mp4')) return 'video/mp4';
  if (clean.endsWith('.mkv')) return 'video/x-matroska';
  if (clean.endsWith('.webm')) return 'video/webm';
  if (clean.endsWith('.ts')) return 'video/mp2t';
  if (clean.endsWith('.m4s')) return 'video/iso.segment';
  if (clean.endsWith('.aac')) return 'audio/aac';
  if (clean.endsWith('.mp3')) return 'audio/mpeg';
  if (upstreamType && upstreamType !== 'application/octet-stream' && !upstreamType.startsWith('text/plain')) {
    return upstreamType;
  }
  return upstreamType || 'application/octet-stream';
}

function streamFfmpegTranscode(req, res, targetUrl, mode = 'remux', startSec = 0, ref = '', ua = '') {
  const cleanUa = String(ua || USER_AGENT).replace(/[\r\n]+/g, '').trim() || USER_AGENT;
  const cleanRef = String(ref || '').replace(/[\r\n]+/g, '').trim();

  const args = [
    '-hide_banner',
    '-loglevel',
    'error',
    '-user_agent',
    cleanUa,
    '-reconnect',
    '1',
    '-reconnect_streamed',
    '1',
    '-reconnect_delay_max',
    '5',
  ];

  if (cleanRef) args.push('-headers', `Referer: ${cleanRef}\r\n`);
  if (Number.isFinite(startSec) && startSec > 0 && mode !== 'audio') args.push('-ss', String(startSec));

  args.push('-i', targetUrl);

  let contentType = 'video/mp4';
  if (mode === 'audio') {
    args.push('-vn', '-c:a', 'libmp3lame', '-b:a', '192k', '-f', 'mp3', 'pipe:1');
    contentType = 'audio/mpeg';
  } else if (mode === 'transcode') {
    args.push(
      '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '23', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', '192k',
      '-movflags', 'frag_keyframe+empty_moov+default_base_moof',
      '-f', 'mp4', 'pipe:1'
    );
  } else {
    args.push(
      '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k',
      '-movflags', 'frag_keyframe+empty_moov+default_base_moof',
      '-f', 'mp4', 'pipe:1'
    );
  }

  const ff = spawn('/usr/bin/ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe'] });
  let headersSent = false;
  let stderrTail = '';

  const killChild = () => {
    if (!ff.killed) {
      ff.kill('SIGTERM');
      setTimeout(() => {
        if (!ff.killed) ff.kill('SIGKILL');
      }, 800);
    }
  };

  req.on('close', killChild);

  ff.stdout.on('data', (chunk) => {
    if (!headersSent) {
      headersSent = true;
      res.writeHead(200, {
        'Content-Type': contentType,
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-store',
      });
    }
    if (!res.writableEnded) res.write(chunk);
  });

  ff.stderr.on('data', (d) => {
    stderrTail = (stderrTail + d.toString()).slice(-800);
  });

  ff.on('close', (code) => {
    if (!headersSent) {
      sendJson(res, 502, { error: 'FFmpeg falhou ao processar stream', code, detail: stderrTail });
      return;
    }
    if (!res.writableEnded) res.end();
  });

  ff.on('error', (err) => {
    if (!headersSent) sendJson(res, 500, { error: 'Erro ao iniciar FFmpeg', detail: err.message });
    else if (!res.writableEnded) res.end();
  });
}

function proxyBinaryStream(req, res, targetUrl, ref = '', ua = '', redirectsLeft = 5) {
  let parsed;
  try {
    parsed = new URL(targetUrl);
  } catch {
    sendJson(res, 400, { error: 'URL inválida' });
    return;
  }

  const isHttps = parsed.protocol === 'https:';
  const client = isHttps ? https : http;
  const headers = {
    'User-Agent': ua || USER_AGENT,
    Accept: '*/*',
  };
  if (ref) headers.Referer = ref;
  if (req.headers.range) headers.Range = req.headers.range;

  const upstream = client.request(
    parsed,
    {
      method: 'GET',
      headers,
      agent: isHttps ? insecureAgent : httpKeepAliveAgent,
      timeout: 15000,
    },
    (upRes) => {
      const status = upRes.statusCode || 200;
      const location = upRes.headers.location;
      if (status >= 300 && status < 400 && location && redirectsLeft > 0) {
        upRes.resume();
        const nextUrl = new URL(location, targetUrl).toString();
        proxyBinaryStream(req, res, nextUrl, ref, ua, redirectsLeft - 1);
        return;
      }

      const outHeaders = {
        'Content-Type': inferVideoContentType(targetUrl, upRes.headers['content-type']),
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-store',
      };
      if (upRes.headers['content-length']) outHeaders['Content-Length'] = upRes.headers['content-length'];
      if (upRes.headers['content-range']) outHeaders['Content-Range'] = upRes.headers['content-range'];
      if (upRes.headers['accept-ranges']) outHeaders['Accept-Ranges'] = upRes.headers['accept-ranges'];

      res.writeHead(status, outHeaders);
      upRes.pipe(res);
    }
  );

  req.on('close', () => upstream.destroy());
  upstream.on('timeout', () => upstream.destroy(new Error('Upstream timeout')));
  upstream.on('error', (err) => {
    const msg = String(err?.message || err);
    if (!res.headersSent && (msg.includes('HPE_INVALID_CONSTANT') || msg.includes('Parse Error'))) {
      streamFfmpegTranscode(req, res, targetUrl, 'audio', 0, ref, ua);
      return;
    }
    if (!res.headersSent) sendJson(res, 502, { error: 'Falha ao conectar ao stream', detail: msg });
    else if (!res.writableEnded) res.end();
  });
  upstream.end();
}

async function handleImageProxy(res, targetUrl) {
  await ensureDirs();
  const hash = crypto.createHash('sha1').update(targetUrl).digest('hex');
  const cachedPath = path.join(CACHE_DIR, `img_${hash}`);

  try {
    const buf = await fs.readFile(cachedPath);
    res.writeHead(200, {
      'Content-Type': 'image/png',
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'public, max-age=86400',
    });
    res.end(buf);
    return;
  } catch {
    // Segue para download
  }

  try {
    const result = await fetchBufferWithRedirects(targetUrl, {}, 4, 8000);
    if (result.status >= 200 && result.status < 400 && result.buffer.length > 0) {
      await fs.writeFile(cachedPath, result.buffer);
      res.writeHead(200, {
        'Content-Type': result.headers['content-type'] || 'image/png',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'public, max-age=86400',
      });
      res.end(result.buffer);
      return;
    }
  } catch {
    // Ignorar falha de logo
  }
  res.writeHead(404);
  res.end();
}

async function serveStatic(res, reqPath) {
  const clean = decodeURIComponent(reqPath.split('?')[0]);
  const rel = clean === '/' ? '/index.html' : clean;

  const candidates = [
    path.join(DIST_DIR, rel),
    path.join(PUBLIC_DIR, rel),
    path.join(DIST_DIR, 'index.html'),
  ];

  for (const filePath of candidates) {
    if (!filePath.startsWith(DIST_DIR) && !filePath.startsWith(PUBLIC_DIR)) continue;
    try {
      const stat = await fs.stat(filePath);
      if (!stat.isFile()) continue;
      const ext = path.extname(filePath).toLowerCase();
      const buf = await fs.readFile(filePath);
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'Cache-Control': ext === '.html' ? 'no-store' : 'public, max-age=3600',
      });
      res.end(buf);
      return;
    } catch {
      // Próximo candidato
    }
  }

  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('ATLAS TV: execute "npm run build" para gerar o frontend.');
}

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url || '/', `http://${HOST}:${PORT}`);
  const pathname = urlObj.pathname;

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': getCorsOrigin(req),
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Range',
    });
    res.end();
    return;
  }

  try {
    if (pathname === '/api/health' && req.method === 'GET') {
      const state = await readState();
      const catalog = await buildCatalog(state, false);
      sendJson(res, 200, {
        ok: true,
        app: 'ATLAS TV',
        port: PORT,
        ffmpeg: fsSync.existsSync('/usr/bin/ffmpeg'),
        stats: catalog.stats,
        scanStatus,
      });
      return;
    }

    if (pathname === '/api/bootstrap' && req.method === 'GET') {
      const state = await readState();
      const force = urlObj.searchParams.get('refresh') === '1';
      const catalog = await buildCatalog(state, force);
      maybeTriggerInitialScan(catalog);
      sendJson(res, 200, { state, catalog, probeMap: probeCache, scanStatus });
      return;
    }

    if (pathname === '/api/probe/scan' && req.method === 'POST') {
      const state = await readState();
      const catalog = await buildCatalog(state, false);
      const wait = urlObj.searchParams.get('wait') === '1';
      if (wait) {
        await runBackgroundScan(catalog);
        const updatedCatalog = await buildCatalog(state, false);
        sendJson(res, 200, { catalog: updatedCatalog, probeMap: probeCache, scanStatus });
      } else {
        runBackgroundScan(catalog).catch(() => {});
        sendJson(res, 200, { started: true, scanStatus });
      }
      return;
    }

    if (pathname === '/api/nuvio/providers' && req.method === 'GET') {
      const state = await readState();
      const addons = await loadNuvioAddons(state.customAddonUrls);
      sendJson(res, 200, { providers: STREAMING_PROVIDERS, addons: sanitizeAddonsForUi(addons) }, req);
      return;
    }

    if (pathname === '/api/nuvio/catalog' && req.method === 'GET') {
      const state = await readState();
      const provider = urlObj.searchParams.get('provider') || 'nfx';
      const type = urlObj.searchParams.get('type') || 'all';
      const search = urlObj.searchParams.get('search') || '';
      const items = await getProviderCatalog(provider, type, search, state.customAddonUrls);
      sendJson(res, 200, { items }, req);
      return;
    }

    if (pathname === '/api/nuvio/meta' && req.method === 'GET') {
      const state = await readState();
      const type = urlObj.searchParams.get('type') || 'movie';
      const id = urlObj.searchParams.get('id') || '';
      if (!id) {
        sendJson(res, 400, { error: 'Parâmetro id obrigatório' }, req);
        return;
      }
      const meta = await getItemMeta(type, id, state.customAddonUrls);
      sendJson(res, 200, { meta }, req);
      return;
    }

    if (pathname === '/api/nuvio/streams' && req.method === 'GET') {
      const state = await readState();
      const type = urlObj.searchParams.get('type') || 'movie';
      const id = urlObj.searchParams.get('id') || '';
      const imdbId = urlObj.searchParams.get('imdbId') || '';
      if (!id) {
        sendJson(res, 400, { error: 'Parâmetro id obrigatório' }, req);
        return;
      }
      const data = await resolveAddonStreams(type, id, imdbId, state.customAddonUrls);
      sendJson(res, 200, data, req);
      return;
    }

    if (pathname === '/api/nuvio/subtitle.vtt' && req.method === 'GET') {
      let target;
      try {
        target = assertSafeExternalUrl(urlObj.searchParams.get('url'));
      } catch (err) {
        sendJson(res, 400, { error: err.message }, req);
        return;
      }
      const fetched = await fetchBufferWithRedirects(target, {}, 4, 8000);
      if (fetched.status >= 400) {
        sendJson(res, fetched.status, { error: 'Falha ao baixar legenda' }, req);
        return;
      }
      const vtt = convertSrtToVtt(fetched.buffer.toString('utf8'));
      res.writeHead(200, {
        'Content-Type': 'text/vtt; charset=utf-8',
        'Access-Control-Allow-Origin': getCorsOrigin(req),
        'Cache-Control': 'public, max-age=3600',
      });
      res.end(vtt);
      return;
    }

    if (pathname === '/api/nuvio/addons' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const state = await readState();
      let nextUrls = Array.isArray(state.customAddonUrls) ? [...state.customAddonUrls] : [];
      if (body.url) {
        const safeUrl = assertSafeExternalUrl(body.url);
        if (!nextUrls.includes(safeUrl)) nextUrls.push(safeUrl);
        state.customAddonUrls = nextUrls;
        await writeState(state);
      }
      const addons = await loadNuvioAddons(nextUrls, true);
      sendJson(res, 200, { addons: sanitizeAddonsForUi(addons), state }, req);
      return;
    }

    if (pathname === '/api/playlists' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const state = await readState();
      const name = String(body.name || 'Nova Lista M3U').trim();
      const sourceUrl = String(body.url || '').trim();
      const rawContent = typeof body.rawContent === 'string' ? body.rawContent : '';
      const id = `pl_${Date.now().toString(36)}`;

      let content = rawContent;
      const resolvedUrl = sourceUrl ? assertSafeExternalUrl(normalizePlaylistUrl(sourceUrl)) : '';

      if (!content && resolvedUrl) {
        const fetched = await fetchBufferWithRedirects(resolvedUrl, {}, 5, 25000);
        if (fetched.status < 200 || fetched.status >= 400) {
          sendJson(res, 400, { error: `Falha ao baixar URL (HTTP ${fetched.status})` });
          return;
        }
        content = fetched.buffer.toString('utf8');
      }

      if (!content || (!content.includes('#EXTINF') && !content.includes('#EXTM3U'))) {
        sendJson(res, 400, { error: 'Conteúdo M3U inválido ou vazio.' });
        return;
      }

      await ensureDirs();
      await fs.writeFile(path.join(CACHE_DIR, `${id}.m3u`), content, 'utf8');

      state.playlists.push({
        id,
        name,
        sourceUrl: sourceUrl || 'Arquivo local',
        resolvedUrl,
        enabled: true,
        addedAt: Date.now(),
        lastUpdatedAt: Date.now(),
      });
      await writeState(state);
      catalogCache = { key: '', data: null };
      const catalog = await buildCatalog(state, false);
      sendJson(res, 200, { state, catalog, probeMap: probeCache, scanStatus });
      return;
    }

    const plRefreshMatch = pathname.match(/^\/api\/playlists\/([^/]+)\/refresh$/);
    if (plRefreshMatch && req.method === 'POST') {
      const id = decodeURIComponent(plRefreshMatch[1]);
      const state = await readState();
      const pl = state.playlists.find((p) => p.id === id);
      if (!pl) {
        sendJson(res, 404, { error: 'Playlist não encontrada' });
        return;
      }
      await loadPlaylistContent(pl, true);
      pl.lastUpdatedAt = Date.now();
      await writeState(state);
      catalogCache = { key: '', data: null };
      const catalog = await buildCatalog(state, false);
      sendJson(res, 200, { state, catalog, probeMap: probeCache, scanStatus });
      return;
    }

    const plDeleteMatch = pathname.match(/^\/api\/playlists\/([^/]+)$/);
    if (plDeleteMatch && req.method === 'DELETE') {
      const id = decodeURIComponent(plDeleteMatch[1]);
      const state = await readState();
      state.playlists = state.playlists.filter((p) => p.id !== id);
      await writeState(state);
      await fs.rm(path.join(CACHE_DIR, `${id}.m3u`), { force: true });
      catalogCache = { key: '', data: null };
      const catalog = await buildCatalog(state, false);
      sendJson(res, 200, { state, catalog, probeMap: probeCache, scanStatus });
      return;
    }

    if (pathname === '/api/state' && req.method === 'PUT') {
      const patch = await readJsonBody(req);
      const state = await readState();
      const next = {
        ...state,
        ...patch,
        settings: {
          ...state.settings,
          ...(patch.settings || {}),
        },
      };
      await writeState(next);
      if (patch.playlists) {
        catalogCache = { key: '', data: null };
        const catalog = await buildCatalog(next, false);
        sendJson(res, 200, { state: next, catalog });
        return;
      }
      sendJson(res, 200, { state: next });
      return;
    }

    if (pathname === '/api/probe' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const rawInputs = Array.isArray(body.items) ? body.items : Array.isArray(body.urls) ? body.urls : [];
      const inputs = rawInputs.filter((item) => {
        try {
          assertSafeExternalUrl(typeof item === 'string' ? item : item?.url);
          return true;
        } catch {
          return false;
        }
      });
      const results = await probeBatch(inputs, 12, Number(body.timeoutMs || 6000));
      Object.assign(probeCache, results);
      await saveProbeCache();
      catalogCache = { key: '', data: null };
      sendJson(res, 200, { results }, req);
      return;
    }

    if (pathname === '/api/proxy/hls' && req.method === 'GET') {
      let target;
      try {
        target = assertSafeExternalUrl(urlObj.searchParams.get('url'));
      } catch (err) {
        sendJson(res, 400, { error: err.message }, req);
        return;
      }
      const ref = urlObj.searchParams.get('ref') || '';
      const ua = urlObj.searchParams.get('ua') || '';
      const extraHeaders = {};
      if (ref) extraHeaders.Referer = ref;
      if (ua) extraHeaders['User-Agent'] = ua;

      let fetched = await fetchBufferWithRedirects(target, extraHeaders, 5, 12000);
      if (fetched.status === 429) {
        await new Promise((r) => setTimeout(r, 550));
        fetched = await fetchBufferWithRedirects(target, extraHeaders, 5, 12000);
      }
      if (fetched.status >= 400) {
        sendJson(res, fetched.status, { error: `Upstream retornou HTTP ${fetched.status}` }, req);
        return;
      }
      const text = fetched.buffer.toString('utf8');
      if (!text.includes('#EXTM3U')) {
        res.writeHead(200, {
          'Content-Type': fetched.headers['content-type'] || 'application/octet-stream',
          'Access-Control-Allow-Origin': '*',
          'Cache-Control': 'no-store',
        });
        res.end(fetched.buffer);
        return;
      }
      const rewritten = rewriteHlsManifest(text, fetched.finalUrl, ref, ua);
      res.writeHead(200, {
        'Content-Type': 'application/vnd.apple.mpegurl; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-store',
      });
      res.end(rewritten);
      return;
    }

    if (pathname === '/api/proxy/stream' && req.method === 'GET') {
      let target;
      try {
        target = assertSafeExternalUrl(urlObj.searchParams.get('url'));
      } catch (err) {
        sendJson(res, 400, { error: err.message }, req);
        return;
      }
      const ref = urlObj.searchParams.get('ref') || '';
      const ua = urlObj.searchParams.get('ua') || '';
      proxyBinaryStream(req, res, target, ref, ua);
      return;
    }

    if (pathname === '/api/proxy/transcode' && req.method === 'GET') {
      let target;
      try {
        target = assertSafeExternalUrl(urlObj.searchParams.get('url'));
      } catch (err) {
        sendJson(res, 400, { error: err.message }, req);
        return;
      }
      const mode = urlObj.searchParams.get('mode') || 'remux';
      const start = Number(urlObj.searchParams.get('start') || 0);
      const ref = urlObj.searchParams.get('ref') || '';
      const ua = urlObj.searchParams.get('ua') || '';
      streamFfmpegTranscode(req, res, target, mode, start, ref, ua);
      return;
    }

    if (pathname === '/api/proxy/image' && req.method === 'GET') {
      let target;
      try {
        target = assertSafeExternalUrl(urlObj.searchParams.get('url'));
      } catch {
        res.writeHead(400);
        res.end();
        return;
      }
      await handleImageProxy(res, target);
      return;
    }

    if (pathname === '/api/lan-info' && req.method === 'GET') {
      const ifaces = os.networkInterfaces();
      const ips = [];
      for (const list of Object.values(ifaces)) {
        for (const info of list || []) {
          if (info.family === 'IPv4' && !info.internal) ips.push(info.address);
        }
      }
      sendJson(res, 200, { host: HOST, port: PORT, lanEnabled: LAN_ENABLED, urls: ips.map((ip) => `http://${ip}:${PORT}`) }, req);
      return;
    }

    await serveStatic(res, pathname);
  } catch (err) {
    console.error('[ATLAS TV] Erro na requisição:', err);
    if (!res.headersSent) {
      sendJson(res, 500, { error: err?.message || 'Erro interno no servidor' });
    }
  }
});

await loadProbeCache();
server.listen(PORT, HOST, () => {
  console.log(`[ATLAS TV] Motor local ativo em http://${HOST}:${PORT}`);
});
