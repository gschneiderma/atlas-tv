import crypto from 'node:crypto';

export function normalizePlaylistUrl(inputUrl) {
  const raw = String(inputUrl || '').trim();
  if (!raw) return '';

  if (/^https?:\/\/github\.com\/iptv-org\/iptv(?:\/(?:tree\/(?:master|main))?)?(?:\/)?(?:\?.*)?$/i.test(raw)) {
    return 'https://iptv-org.github.io/iptv/index.m3u';
  }

  const ghMatch = raw.match(
    /^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/(?:blob|raw)\/([^/]+)\/(.+)$/i
  );
  if (ghMatch) {
    const [, owner, repo, branch, filePath] = ghMatch;
    return `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${filePath}`;
  }

  const gistMatch = raw.match(/^https?:\/\/gist\.github\.com\/([^/]+)\/([a-f0-9]+)\/?$/i);
  if (gistMatch) {
    return `${raw.replace(/\/$/, '')}/raw`;
  }

  return raw;
}

export function normalizeStreamUrl(rawUrl) {
  const u = String(rawUrl || '').trim();
  const stwMatch = u.match(/^https?:\/\/\d+\.live\.streamtheworld\.com(?::\d+)?\/([^?]+)/i);
  if (stwMatch) {
    return `https://playerservices.streamtheworld.com/api/livestream-redirect/${stwMatch[1]}`;
  }
  if (/^https?:\/\/[^/]+\/live\/[^/]+\/[^/]+\/\d+\.ts$/i.test(u)) {
    return u.replace(/\.ts$/i, '.m3u8');
  }
  return u;
}

export const CATEGORY_META = {
  'TV Aberta': { icon: 'tv', order: 1 },
  'Notícias & Jornalismo': { icon: 'newspaper', order: 2 },
  Esportes: { icon: 'trophy', order: 3 },
  'Filmes & Séries': { icon: 'film', order: 4 },
  'Infantil & Família': { icon: 'sparkles', order: 5 },
  'Animes & Geek': { icon: 'clapperboard', order: 6 },
  'Documentários & Educação': { icon: 'graduation-cap', order: 7 },
  'Estilo de Vida & Variedades': { icon: 'globe', order: 8 },
  Música: { icon: 'radio', order: 9 },
  'Afiliadas & Regionais': { icon: 'tv', order: 10 },
  Religioso: { icon: 'heart', order: 11 },
};

const ACRONYMS = new Set([
  'TV', 'SP', 'RJ', 'MG', 'RS', 'PR', 'BA', 'PE', 'CE', 'GO', 'DF', 'PA', 'MA', 'PB', 'RN', 'PI',
  'MT', 'MS', 'SC', 'ES', 'AM', 'AL', 'SE', 'RO', 'AC', 'AP', 'RR', 'TO',
  'HBO', 'TNT', 'AMC', 'AXN', 'CNN', 'BBC', 'SBT', 'MTV', 'TLC', 'GNT', 'BIS', 'RIT', 'TCM', 'USA',
  'ESPN', 'UFC', 'NBA', 'NFL', 'PPV', 'RBS', 'EPTV', 'RICTV', 'STZ', 'ISTV', 'RBATV', 'AWTV',
  'EUTV', 'NGT', 'HGTV', 'IMPD', 'FDR', 'BM&C', 'UOL', 'DAZN', 'CINDIE', 'TVE', 'HDTV', 'BRICS',
  'H2', 'H&H', 'E!', '24H',
]);

const LOWER_WORDS = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'em', 'na', 'no', 'nas', 'nos', 'para', 'por', 'a', 'o']);

function prettifyChannelCase(title) {
  const letters = title.replace(/[^A-Za-zÀ-ÿ]/g, '');
  const upperCount = (title.match(/[A-ZÀ-Ý]/g) || []).length;
  // Converte apenas títulos gritados em ALL CAPS
  if (letters.length < 4 || upperCount / letters.length < 0.72) {
    return title;
  }

  return title
    .split(/\s+/)
    .map((word, idx) => {
      const cleanUpper = word.toUpperCase();
      if (ACRONYMS.has(cleanUpper)) return cleanUpper;
      if (/^[A-Z0-9]+$/.test(word) && word.length <= 2) return word;
      const lower = word.toLowerCase();
      if (idx > 0 && LOWER_WORDS.has(lower)) return lower;
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(' ');
}

const CANONICAL_ALIASES = [
  [/^globo\s+news$/i, 'GloboNews'],
  [/^band\s*(?:tv\s*)?news$/i, 'BandNews'],
  [/^band\s*(?:tv\s*)?sports$/i, 'BandSports'],
  [/^record\s*(?:tv\s*)?news$/i, 'Record News'],
  [/^jovem\s+pan$/i, 'Jovem Pan News'],
  [/^rede\s+tv!?$/i, 'RedeTV!'],
  [/^futura$/i, 'Canal Futura'],
  [/^discovery\s+h&h$/i, 'Discovery Home & Health'],
  [/^tv\s+canc[aã]o\s+nova$/i, 'Canção Nova'],
  [/^canc[aã]o\s+nova$/i, 'Canção Nova'],
  [/^tv\s+c[aâ]mara$/i, 'TV Câmara'],
  [/^tv\s+camera$/i, 'TV Câmara'],
  [/^canal\s+gov$/i, 'Canal Gov'],
  [/^tooncast\s+brasil$/i, 'Tooncast'],
  [/^universal\s+studio$/i, 'Studio Universal'],
  [/^music\s+box\s+brazil$/i, 'Music Box'],
];

const AFFILIATE_OR_REGIONAL_RE =
  /\b(eptv|rictv|rbs|alterosa|verdes\s+mares|anhanguera|morena|centro\s+america|tribuna|vanguarda|tv\s*tem|aratu|guararapes|tambau|ponta\s+negra|acritica|a\s*critica|pampa|taroba|ndtv|nsctv|liberal|jangadeiro|diario|correio|serra\s+dourada|tropical|arapuan|cidade\s+verde|meio|antena\s+10|assembleia|o\s*dia|gallo|tvl\s*news|capital|araruna|cabo\s*frio|amazon\s*sat|tve\s*bahia|tve\s*rs|rede\s+minas|canal\s*25|jundiai|cariri|catve|rbatv|goytacazes|camara\s+municipal|grande\s+natal|marica|mega\s+brejo|caravelas|tele\s*6|interior|parana|bahia|minas|goias|goiania|ceara|sergipe|campinas|campos|novamutum|nova\s+mutum|oeste)\b/i;

const NATIONAL_OPEN_TV_RE =
  /^(tv\s*globo|globo\s*sp|globo\s*rj|tv\s*globo\s*brasilia|sbt|sbt\s*nacional|sbt\s*rj|record|record\s*tv\s*sp|record\s*rj|band|band\s*sp|band\s*rj|redetv!?|tv\s*cultura|cultura\s*fast|tv\s*brasil|tv\s*gazeta|rede\s*brasil|rftv|rede\s*familia|rede\s*21|rede\s*utv|brsuper\s*tv)$/i;

function classifyChannelCategory(rawGroup, title, isSeriesOrMovie = false) {
  const g = String(rawGroup || '')
    .replace(/[\p{Emoji_Presentation}\p{Extended_Pictographic}\uFE0F\u200D]/gu, '')
    .toLowerCase();
  const t = String(title || '').toLowerCase();

  if (isSeriesOrMovie) {
    const clean = String(rawGroup || 'Lançamentos')
      .replace(/[\p{Emoji_Presentation}\p{Extended_Pictographic}\uFE0F\u200D]/gu, '')
      .replace(/^filmes\s*\|\s*/i, '')
      .trim();
    if (!clean || /^(undefined|italy|outros)$/i.test(clean)) {
      return { label: 'Clássicos & Acervo', icon: 'film', order: 4 };
    }
    return { label: clean, icon: 'film', order: 4 };
  }

  if (/r[aá]dio/i.test(g)) return { label: 'Rádios', icon: 'radio', order: 12 };

  // 1. Infantil & Família (antes de Animes e Variedades)
  if (/(dreamworks|bob\s*esponja|avatar|jetsons|nick|cartoon|disney|infantil|kids|cocoric[oó]|turma|tooncast|kuriakos\s*kids|reino\s*infantil|oggy|pet\s*collective|gloob|zoomoo|r[aá]\s*tim\s*bum)/i.test(t) ||
      /(infantil|kids|family)/i.test(g)) {
    return { label: 'Infantil & Família', ...CATEGORY_META['Infantil & Família'] };
  }

  // 2. Animes & Geek
  if (/(anime|naruto|one\s*piece|yu-gi-oh|death\s*note|dragon\s*ball|tokusatsu|inazuma|bleach|loading|play\s*tv|geekdot|geek)/i.test(t) ||
      (/(anime|animation)/i.test(g) && !/kids/i.test(g))) {
    return { label: 'Animes & Geek', ...CATEGORY_META['Animes & Geek'] };
  }

  // 3. Música (antes de Variedades)
  if (/(\bbis\b|m[uú]sica|music|vevo|stingray|trace\s*brazuca|hits|rock\s*show|mtv\s*(?:biggest|classic|rocks)|musictop)/i.test(t) ||
      /(m[uú]sica|music)/i.test(g)) {
    return { label: 'Música', ...CATEGORY_META['Música'] };
  }

  // 4. Estilo de Vida & Variedades (canais específicos antes de Notícias/Filmes)
  if (/(^\s*gnt\s*$|multishow|hgtv|\btlc\b|^e!$|lifetime|fashion\s*tv|discovery\s*home|masterchef|food\s*network|\bmtv\b|receitas|cooking|reality|com\s*o\s*ex|dating|are\s*you\s*the\s*one|comedy\s*central)/i.test(t)) {
    return { label: 'Estilo de Vida & Variedades', ...CATEGORY_META['Estilo de Vida & Variedades'] };
  }

  // 5. Filmes & Séries (antes de Notícias para TCM/TNT/Viva não caírem errado)
  if (/(\btnt\b(?!\s*sports)|\btcm\b|\bviva\b|canal\s*brasil|film&arts|prime\s*box|filme|movie|cine|adrenalina|axn|a&e|sony|warner|paramount|runtime|filmelier|\+maisum|channel\s*\d+|novela|drama|action|thriller|hbo(?!\s*max\s*\d)|telecine|megapix|universal|space|studio\s*universal|\bamc\b|cinemax)/i.test(t) ||
      /(filmes|movies|series|classic|hbo|telecine|cine\s*sky|novelas)/i.test(g)) {
    return { label: 'Filmes & Séries', ...CATEGORY_META['Filmes & Séries'] };
  }

  // 6. Esportes (com word boundary em \bcaz[eé] para não pegar Goytacazes)
  if (/(\boff\b|esporte|sport|red\s*bull|band\s*sports|bandsports|sportv|premiere|espn|tnt\s*sports|combate|fifa|fuel\s*tv|motor|surf|fight|auto\s*racing|\bcaz[eé]\b|dazn|nba|nfl|ufc|goat|hbo\s*max\s*\d)/i.test(t) ||
      /(esporte|sports|auto|premiere|sportv|espn|ppv|dazn|nba|nfl|ufc|goat|caz[eé]|max\s*&\s*disney|paramount)/i.test(g)) {
    return { label: 'Esportes', ...CATEGORY_META.Esportes };
  }

  // 7. Notícias & Jornalismo
  if (/(news|not[ií]cias|cnn|jovem\s*pan|record\s*news|bandnews|band\s*news|bm&c|agromais|canal\s*gov|tv\s*c[aâ]mara|tv\s*senado|tv\s*justi[cç]a|bbc|euronews|dw\b|france\s*24|al\s*jazeera|bloomberg|weather|legislative)/i.test(t) ||
      /(not[ií]cias|noticias|news|weather|legislative)/i.test(g)) {
    return { label: 'Notícias & Jornalismo', ...CATEGORY_META['Notícias & Jornalismo'] };
  }

  // 8. Documentários & Educação
  if (/(futura|fdr|educa[cç][aã]o|sesctv|arte\s*1|agrobrasil|agrocanal|canal\s*rural|canal\s*do\s*boi|canal\s*do\s*criador|terra\s*viva|universidade|libras|viagem\s*na\s*eletricidade|document|discovery|history|\bh2\b|animal\s*planet|national\s*geographic|natgeo|science|nature|smithsonian|fish\s*tv|travel\s*box|love\s*nature)/i.test(t) ||
      /(educativ|document|education|science|history|outdoor|discovery)/i.test(g)) {
    return { label: 'Documentários & Educação', ...CATEGORY_META['Documentários & Educação'] };
  }

  // 9. Religioso
  if (/(religios|evangeliz|aparecida|can[cç][aã]o\s*nova|rede\s*vida|novo\s*tempo|boas\s*novas|gospel|angel\s*tv|igreja|padre|deus|boa\s*vontade|plenitude|pai\s*eterno|terceiro\s*anjo|fonte\s*tv|rede\s*super)/i.test(t) ||
      /(religios|religious)/i.test(g)) {
    return { label: 'Religioso', ...CATEGORY_META.Religioso };
  }

  // 10. TV Aberta Nacional vs Afiliadas & Regionais
  if (NATIONAL_OPEN_TV_RE.test(title.trim())) {
    return { label: 'TV Aberta', ...CATEGORY_META['TV Aberta'] };
  }

  if (AFFILIATE_OR_REGIONAL_RE.test(t) ||
      /canais\s*locais|globo\s*(sudeste|nordeste|sul|norte|centro)|rede\s*(record|band|sbt)|abertos/i.test(g)) {
    return { label: 'Afiliadas & Regionais', ...CATEGORY_META['Afiliadas & Regionais'] };
  }

  return { label: 'Estilo de Vida & Variedades', ...CATEGORY_META['Estilo de Vida & Variedades'] };
}

function cleanChannelTitle(rawTitle, url) {
  let t = String(rawTitle || 'Canal sem título').trim();
  let quality = '';
  let regionTag = '';
  const isHevc = /\[?h\.?265\]?|\[?hevc\]?/i.test(t);
  const providerTag = /jmp2\.uk\/plu-|pluto\.tv|pluto/i.test(`${url} ${t}`) ? 'Pluto TV' : '';

  const qParen = t.match(/\((\d{3,4}[pi]|4k|uhd|fhd|hd|sd)\)/i);
  const qBare = t.match(/\b(4k|uhd|fhd|hd|sd)\b/i);
  const qRaw = (qParen?.[1] || qBare?.[1] || '').toUpperCase();
  if (qRaw) {
    if (qRaw === '2160P' || qRaw === '4K' || qRaw === 'UHD') quality = '4K';
    else if (qRaw.startsWith('1080') || qRaw === 'FHD') quality = '1080p';
    else if (qRaw.startsWith('720') || qRaw === 'HD') quality = '720p';
    else quality = 'SD';
  }

  const ufMatch = t.match(/\((AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)\)/i);
  if (ufMatch) {
    regionTag = ufMatch[1].toUpperCase();
  }

  t = t
    .replace(/\[(?:Not\s*24\/7|Geo-blocked|Geo-Blocked|H\.?265|HEVC)\]/gi, '')
    .replace(/\b(?:H\.?265|HEVC)\b/gi, '')
    .replace(/[²³¹]/g, '')
    .replace(/\(\s*BR\d+\s*\)|\[\s*BR\d+\s*\]/gi, '')
    .replace(/\((\d{3,4}[pi]|4k|uhd|fhd|hd|sd|Brazil|Latin America|United States)\)/gi, '')
    .replace(/(?<=\))\s*2$/g, '')
    .replace(/\bLatin\s+America\s+Brazil\b/gi, '')
    .replace(/\s+Brazil\b/gi, '')
    .replace(/\s+Pluto\s+TV\s+BR$/i, '')
    .replace(/\s+BR$/i, '')
    .replace(/\s+(?:4K|UHD|FHD|HD|SD)(?=\s*$)/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  t = prettifyChannelCase(t);

  for (const [pattern, replacement] of CANONICAL_ALIASES) {
    if (pattern.test(t)) {
      t = replacement;
      break;
    }
  }

  if (!t) t = String(rawTitle || 'Canal').trim();
  return { displayTitle: t, quality, regionTag, providerTag, isHevc };
}

function computeFeaturedScore(title, quality, category) {
  let score = 0;
  if (
    /^(tv\s*globo|globo\s*sp|globo\s*rj|sbt|sbt\s*nacional|record|band|redetv!?|tv\s*cultura|tv\s*brasil|globonews|cnn\s*brasil|bandnews|record\s*news|jovem\s*pan\s*news|sportv|sportv\s*2|premiere\s*clubes|espn|hbo|telecine\s*premium|cartoon\s*network|discovery\s*kids|discovery\s*channel)$/i.test(
      title
    )
  ) {
    score += 90;
  } else if (
    /\b(red\s*bull|dreamworks|food\s*network|bob\s*esponja|avatar|futura|arte\s*1|sesctv|adrenalina\s*pura|naruto|mtv|masterchef|multishow|gnt|tnt|megapix|axn|warner|history)\b/i.test(
      title
    )
  ) {
    score += 50;
  } else if (!/pluto/i.test(title)) {
    score += 15;
  }

  if (category === 'TV Aberta' || category === 'Notícias & Jornalismo' || category === 'Esportes') {
    score += 15;
  }
  if (quality === '1080p') score += 12;
  else if (quality === '4K') score += 10;
  else if (quality === '720p') score += 8;
  return score;
}

function detectCountry(playlistId, tvgId, title) {
  if (/brasil|mariosanthos|ramys|brazuka|-br$/i.test(playlistId)) return 'BR';
  if (/\.br(?:@|$)|@Brazil/i.test(tvgId)) return 'BR';
  if (/\b(?:Brazil|Brasil)\b|\((?:BR|SP|RJ|MG|BA|PR|RS|PE|CE|PA|MA|PB|RN|PI|GO|DF|MT|MS|SC|ES|AM)\)/i.test(title)) {
    return 'BR';
  }
  const m = tvgId.match(/\.([a-z]{2})(?:@|$)/i);
  if (m) return m[1].toUpperCase();
  return 'INTL';
}

function stableId(prefix, value) {
  const hash = crypto.createHash('sha1').update(value).digest('hex').slice(0, 12);
  return `${prefix}_${hash}`;
}

function parseExtinfLine(line) {
  const attrs = {};
  const attrRegex = /([a-zA-Z0-9_-]+)="([^"]*)"/g;
  let m;
  while ((m = attrRegex.exec(line)) !== null) {
    attrs[m[1].toLowerCase()] = m[2].trim();
  }

  let inQuotes = false;
  let lastComma = -1;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (ch === ',' && !inQuotes) lastComma = i;
  }

  const rawTitle = lastComma >= 0 ? line.slice(lastComma + 1).trim() : '';
  return {
    tvgId: attrs['tvg-id'] || '',
    tvgName: attrs['tvg-name'] || '',
    logo: attrs['tvg-logo'] || '',
    rawGroup: attrs['group-title'] || 'Outros',
    title: rawTitle || attrs['tvg-name'] || 'Canal sem título',
  };
}

function getStreamFormat(url) {
  const lower = url.toLowerCase();
  const cleanPath = lower.split('?')[0];
  if (cleanPath.endsWith('.m3u8') || lower.includes('.m3u8') || lower.includes('smil:') || lower.includes('/hls/')) {
    return 'hls';
  }
  if (cleanPath.endsWith('.mkv')) return 'mkv';
  if (cleanPath.endsWith('.mp4')) return 'mp4';
  if (cleanPath.endsWith('.aac') || cleanPath.endsWith('.mp3') || cleanPath.endsWith('/;')) return 'audio';
  return 'unknown';
}

function extractEpisodeNumber(title, index) {
  const patterns = [
    /s\d+e(\d+)/i,
    /(?:ep|epis[oó]dio|semana|cap[ií]tulo|parte)[\s._-]*(\d+)/i,
    /^(\d{1,4})[_\s.-]/,
    /(\d{1,4})$/,
  ];
  for (const p of patterns) {
    const m = title.match(p);
    if (m) return Number.parseInt(m[1], 10);
  }
  return index + 1;
}

function cleanEpisodeTitle(title) {
  return title
    .replace(/^\d{3}_/, '')
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function canonicalChannelKey(country, displayTitle) {
  const base = displayTitle
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\((?:ac|al|ap|am|ba|ce|df|es|go|ma|mt|ms|mg|pa|pb|pr|pe|pi|rj|rn|rs|ro|rr|sc|sp|se|to)\)/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  return `${country}::${base}`;
}

export function signalPriorityScore(sig) {
  const qRank = { '1080p': 40, '720p': 30, '4K': 25, SD: 10 };
  return (sig.isHevc ? 0 : 100) + (qRank[sig.quality] || 15);
}

export function parseM3U(content, playlistId = 'default', maxMovies = 2400) {
  const lines = String(content || '').split(/\r?\n/);
  const rawEntries = [];
  let pendingMeta = null;
  let pendingOpts = {};

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith('#EXTINF')) {
      pendingMeta = parseExtinfLine(line);
      pendingOpts = {};
      continue;
    }

    if (line.startsWith('#EXTVLCOPT:')) {
      const opt = line.slice('#EXTVLCOPT:'.length);
      const eq = opt.indexOf('=');
      if (eq > 0) {
        pendingOpts[opt.slice(0, eq).trim().toLowerCase()] = opt.slice(eq + 1).trim();
      }
      continue;
    }

    if (line.startsWith('#')) continue;

    if (/^https?:\/\//i.test(line)) {
      if (/youtube\.com\/watch|youtu\.be\//i.test(line)) {
        pendingMeta = null;
        pendingOpts = {};
        continue;
      }

      const meta = pendingMeta || {
        tvgId: '',
        tvgName: '',
        logo: '',
        rawGroup: 'Outros',
        title: line.split('/').pop() || 'Stream',
      };

      if (/\b(adultos?|xxx|\+18|onlyfans|privacy|porn)\b/i.test(meta.rawGroup)) {
        pendingMeta = null;
        pendingOpts = {};
        continue;
      }

      const normalizedUrl = normalizeStreamUrl(line);
      const format = getStreamFormat(normalizedUrl);
      const country = detectCountry(playlistId, meta.tvgId, meta.title);
      rawEntries.push({
        ...meta,
        url: normalizedUrl,
        format,
        country,
        referrer: pendingOpts['http-referrer'] || '',
        userAgent: pendingOpts['http-user-agent'] || '',
      });
      pendingMeta = null;
      pendingOpts = {};
    }
  }

  const vodCountByGroup = new Map();
  for (const entry of rawEntries) {
    if (entry.format === 'mkv' || entry.format === 'mp4') {
      vodCountByGroup.set(entry.rawGroup, (vodCountByGroup.get(entry.rawGroup) || 0) + 1);
    }
  }

  const liveMap = new Map();
  const seriesMap = new Map();
  const movies = [];
  const radios = [];

  for (const entry of rawEntries) {
    const isRadio = entry.format === 'audio' || /r[aá]dio/i.test(entry.rawGroup);
    if (isRadio) {
      radios.push({
        id: stableId('rad', `${playlistId}:${entry.title}:${entry.url}`),
        kind: 'radio',
        title: entry.title,
        logo: entry.logo,
        category: 'Rádios',
        categoryIcon: 'radio',
        categoryOrder: 12,
        format: entry.format === 'unknown' ? 'audio' : entry.format,
        country: entry.country,
        url: entry.url,
        referrer: entry.referrer,
        userAgent: entry.userAgent,
        signals: [{ label: 'Sinal 1', url: entry.url, referrer: entry.referrer, userAgent: entry.userAgent }],
        playlistId,
      });
      continue;
    }

    const isVodFile = entry.format === 'mkv' || entry.format === 'mp4';
    const isMovieGroup = /^filmes\s*\|/i.test(entry.rawGroup) || /\/movie\//i.test(entry.url);
    const isSeriesCandidate =
      isVodFile &&
      !isMovieGroup &&
      ((vodCountByGroup.get(entry.rawGroup) || 0) >= 3 ||
        /s\d+e\d+|ep\s*\d+|semana\s*\d+|^\d{3}_/i.test(entry.title));

    if (isSeriesCandidate) {
      const cat = classifyChannelCategory(entry.rawGroup, entry.title, true);
      const seriesKey = cat.label;
      if (!seriesMap.has(seriesKey)) {
        seriesMap.set(seriesKey, {
          id: stableId('ser', `${playlistId}:${seriesKey}`),
          title: seriesKey,
          category: seriesKey,
          categoryIcon: cat.icon,
          poster: entry.logo,
          episodes: [],
          playlistId,
        });
      }
      const series = seriesMap.get(seriesKey);
      if (!series.poster && entry.logo) series.poster = entry.logo;
      const epNum = extractEpisodeNumber(entry.title, series.episodes.length);
      series.episodes.push({
        id: stableId('ep', `${playlistId}:${seriesKey}:${entry.url}`),
        kind: 'episode',
        seriesId: series.id,
        seriesTitle: series.title,
        episodeNumber: epNum,
        title: cleanEpisodeTitle(entry.title),
        rawTitle: entry.title,
        logo: entry.logo || series.poster,
        category: seriesKey,
        categoryIcon: cat.icon,
        format: entry.format,
        country: entry.country,
        url: entry.url,
        signals: [{ label: 'Fonte 1', url: entry.url }],
        playlistId,
      });
      continue;
    }

    if (isVodFile) {
      if (movies.length >= maxMovies) continue;
      const cat = classifyChannelCategory(entry.rawGroup, entry.title, true);
      movies.push({
        id: stableId('mov', `${playlistId}:${entry.title}:${entry.url}`),
        kind: 'movie',
        title: entry.title,
        logo: entry.logo,
        category: cat.label,
        categoryIcon: cat.icon,
        format: entry.format,
        country: entry.country,
        url: entry.url,
        signals: [{ label: 'Fonte 1', url: entry.url }],
        playlistId,
      });
      continue;
    }

    const { displayTitle, quality, regionTag, providerTag, isHevc } = cleanChannelTitle(entry.title, entry.url);
    const cat = classifyChannelCategory(entry.rawGroup, displayTitle, false);
    const key = canonicalChannelKey(entry.country, displayTitle);
    const sigObj = {
      label: quality ? `Sinal 1 (${quality})` : 'Sinal 1',
      url: entry.url,
      quality: quality || undefined,
      isHevc: isHevc || undefined,
      referrer: entry.referrer || undefined,
      userAgent: entry.userAgent || undefined,
    };

    if (!liveMap.has(key)) {
      liveMap.set(key, {
        id: stableId('live', key),
        kind: 'live',
        title: displayTitle,
        rawTitle: entry.title,
        logo: entry.logo,
        category: cat.label,
        categoryIcon: cat.icon,
        categoryOrder: cat.order,
        format: entry.format,
        country: entry.country,
        quality: quality || undefined,
        regionTag: regionTag || undefined,
        providerTag: providerTag || undefined,
        featuredScore: computeFeaturedScore(displayTitle, quality, cat.label),
        url: entry.url,
        referrer: entry.referrer || undefined,
        userAgent: entry.userAgent || undefined,
        signals: [sigObj],
        playlistId,
      });
    } else {
      const existing = liveMap.get(key);
      if (!existing.signals.some((s) => s.url === entry.url)) {
        existing.signals.push(sigObj);
        existing.signals.sort((a, b) => signalPriorityScore(b) - signalPriorityScore(a));
        existing.signals.forEach((s, idx) => {
          s.label = s.quality ? `Sinal ${idx + 1} (${s.quality}${s.isHevc ? ' H.265' : ''})` : `Sinal ${idx + 1}`;
        });
        existing.url = existing.signals[0].url;
        existing.quality = existing.signals[0].quality || existing.quality;
      }
      if (!existing.logo && entry.logo) existing.logo = entry.logo;
      if (!existing.regionTag && regionTag) existing.regionTag = regionTag;
    }
  }

  const channels = Array.from(liveMap.values());
  const series = Array.from(seriesMap.values()).map((s) => {
    s.episodes.sort((a, b) => a.episodeNumber - b.episodeNumber);
    return {
      ...s,
      episodeCount: s.episodes.length,
    };
  });

  const catCounts = new Map();
  const catMeta = new Map();
  for (const ch of channels) {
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

  return {
    channels,
    series,
    movies,
    radios,
    categories,
    stats: {
      rawItems: rawEntries.length,
      liveChannels: channels.length,
      totalSignals: channels.reduce((acc, c) => acc + c.signals.length, 0),
      seriesCount: series.length,
      episodesCount: series.reduce((acc, s) => acc + s.episodeCount, 0),
      moviesCount: movies.length,
      radiosCount: radios.length,
      groupsCount: categories.length,
    },
  };
}
