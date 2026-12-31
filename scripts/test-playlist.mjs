#!/usr/bin/env node
import assert from 'node:assert/strict';
import { normalizePlaylistUrl } from '../server/m3uParser.mjs';

const BASE = `http://127.0.0.1:${process.env.ATLAS_TV_PORT || 47831}`;

async function getJson(path, init) {
  const res = await fetch(`${BASE}${path}`, init);
  const data = await res.json();
  if (!res.ok) throw new Error(`${path} -> HTTP ${res.status}: ${JSON.stringify(data)}`);
  return data;
}

async function verifyHlsSegmentChain(channel) {
  const qs = `url=${encodeURIComponent(channel.url)}${channel.referrer ? `&ref=${encodeURIComponent(channel.referrer)}` : ''}${channel.userAgent ? `&ua=${encodeURIComponent(channel.userAgent)}` : ''}`;
  const res = await fetch(`${BASE}/api/proxy/hls?${qs}`);
  if (!res.ok) return { ok: false, reason: `Master HTTP ${res.status}` };
  let text = await res.text();
  if (!text.includes('#EXTM3U')) return { ok: false, reason: 'Sem #EXTM3U' };

  for (let depth = 0; depth < 2; depth++) {
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
    if (lines.length === 0) return { ok: false, reason: 'Manifesto vazio' };
    const firstUri = lines[0];
    if (firstUri.startsWith('/api/proxy/hls')) {
      const subRes = await fetch(`${BASE}${firstUri}`);
      if (!subRes.ok) return { ok: false, reason: `Sub-playlist HTTP ${subRes.status}` };
      text = await subRes.text();
      continue;
    }
    if (firstUri.startsWith('/api/proxy/stream')) {
      const segRes = await fetch(`${BASE}${firstUri}`);
      if (!segRes.ok) return { ok: false, reason: `Segmento HTTP ${segRes.status}` };
      const buf = await segRes.arrayBuffer();
      return { ok: buf.byteLength > 1024, bytes: buf.byteLength, type: segRes.headers.get('content-type') };
    }
    return { ok: false, reason: `URI inesperada: ${firstUri}` };
  }
  return { ok: false, reason: 'Profundidade HLS excedida' };
}

async function run() {
  console.log('=== 1. NORMALIZAÇÃO & SEGURANÇA SSRF ===');
  assert.equal(
    normalizePlaylistUrl('https://github.com/mariosanthos/IPTV/blob/main/lista%20m3u'),
    'https://raw.githubusercontent.com/mariosanthos/IPTV/main/lista%20m3u'
  );
  assert.equal(
    normalizePlaylistUrl('https://github.com/iptv-org/iptv'),
    'https://iptv-org.github.io/iptv/index.m3u'
  );

  const ssrfFile = await fetch(`${BASE}/api/proxy/transcode?url=${encodeURIComponent('file:///etc/passwd')}`);
  assert.equal(ssrfFile.status, 400, 'file:// deve ser bloqueado com HTTP 400');

  const ssrfLocal = await fetch(`${BASE}/api/proxy/stream?url=${encodeURIComponent(`${BASE}/api/health`)}`);
  assert.equal(ssrfLocal.status, 400, '127.0.0.1 deve ser bloqueado com HTTP 400');
  console.log('  [OK] SSRF e file:// bloqueados (HTTP 400)');

  console.log('\n=== 2. CATÁLOGO & ASSERÇÕES DE CLASSIFICAÇÃO ===');
  const boot = await getJson('/api/bootstrap');
  const cat = boot.catalog;
  const br = cat.channels.filter((c) => c.country === 'BR');
  const brOnline = br.filter((c) => c.health === 'online');

  const badCats = cat.categories.filter((c) => /undefined|public|relax/i.test(c.name));
  assert.equal(badCats.length, 0, 'Zero categorias Undefined/Public/Relax');

  const dirtyTitles = br.filter((c) => /\((1080i|576i)\)|\[Not 24\/7\]/i.test(c.title));
  assert.equal(dirtyTitles.length, 0, `Zero títulos sujos: ${dirtyTitles.map((d) => d.title).join(', ')}`);

  const dreamworks = br.find((c) => c.title.toLowerCase().includes('dreamworks'));
  assert.equal(dreamworks?.category, 'Infantil & Família', 'DreamWorks deve ficar em Infantil & Família');

  const cartoon = br.find((c) => c.title.toLowerCase().includes('cartoon network'));
  assert.equal(cartoon?.category, 'Infantil & Família', 'Cartoon Network deve ficar em Infantil & Família');

  const masterchef = br.find((c) => c.title.toLowerCase().includes('masterchef'));
  assert.equal(masterchef?.category, 'Estilo de Vida & Variedades', 'MasterChef deve ficar em Estilo de Vida & Variedades');

  const globo = br.find((c) => c.title.toLowerCase().includes('tv globo'));
  assert.equal(globo?.category, 'TV Aberta', 'TV Globo deve ficar em TV Aberta');

  const tvAbertaBr = brOnline.filter((c) => c.category === 'TV Aberta');
  assert.ok(tvAbertaBr.length >= 10 && tvAbertaBr.length <= 35, `TV Aberta deve ficar enxuta (atual: ${tvAbertaBr.length})`);

  assert.ok(br.some((c) => c.title === 'SporTV 2'), 'SporTV 2 deve preservar o dígito 2');
  assert.ok(br.some((c) => c.title === 'HBO 2'), 'HBO 2 deve preservar o dígito 2');
  assert.ok(br.some((c) => c.title === 'H2'), 'H2 deve preservar o dígito 2');

  const gnt = br.find((c) => c.title === 'GNT');
  assert.equal(gnt?.category, 'Estilo de Vida & Variedades', 'GNT deve ficar em Estilo de Vida & Variedades');

  const tnt = br.find((c) => c.title === 'TNT');
  assert.equal(tnt?.category, 'Filmes & Séries', 'TNT deve ficar em Filmes & Séries');

  const bis = br.find((c) => c.title === 'BIS');
  assert.equal(bis?.category, 'Música', 'BIS deve ficar em Música');

  assert.equal(cat.movies.filter((m) => m.category === 'Undefined').length, 0, 'Zero filmes Undefined');

  const redbulls = br.filter((c) => c.title.toLowerCase() === 'red bull tv');
  assert.equal(redbulls.length, 1, 'Red Bull TV duplicado deve ser unificado em 1 card');

  const tvCultura = br.find((c) => c.title.toLowerCase() === 'tv cultura');
  assert.ok(tvCultura && tvCultura.signals.length >= 2, `TV Cultura deve mesclar sinais (atual: ${tvCultura?.signals.length})`);

  // Novas fontes Ramys & Free-TV
  const plIds = new Set(boot.state.playlists.map((p) => p.id));
  assert.ok(plIds.has('ramys-canais-br'), 'Fonte ramys-canais-br ativa');
  assert.ok(plIds.has('ramys-filmes-tmdb'), 'Fonte ramys-filmes-tmdb ativa');
  assert.ok(plIds.has('freetv-curated'), 'Fonte freetv-curated ativa');
  assert.ok(cat.movies.length >= 2000, `Filmes TMDB >= 2000 (atual: ${cat.movies.length})`);
  const tmdbMovie = cat.movies.find((m) => m.logo.includes('tmdb.org'));
  assert.ok(tmdbMovie, 'Filmes devem ter capa TMDB');

  const globoSp = br.find((c) => c.title.toLowerCase() === 'globo sp');
  assert.ok(globoSp && globoSp.signals.length >= 2, 'Globo SP consolidada com múltiplos sinais');

  const dorenCh = br.find((c) => c.url.includes('dorencdn.online'));
  assert.ok(dorenCh, 'Canal dorencdn.online presente');
  const dorenRes = await verifyHlsSegmentChain(dorenCh);
  assert.ok(dorenRes.ok && dorenRes.bytes > 30000, `dorencdn HLS falhou: ${JSON.stringify(dorenRes)}`);
  console.log(`  [OK] dorencdn HLS (${dorenCh.title}): ${dorenRes.bytes} bytes`);

  const tmdbMovieRes = await fetch(`${BASE}/api/proxy/stream?url=${encodeURIComponent(tmdbMovie.url)}`, {
    headers: { Range: 'bytes=0-2047' },
  });
  assert.equal(tmdbMovieRes.status, 206, 'Filme TMDB deve responder 206 Byte-Range');
  console.log(`  [OK] Filme TMDB (${tmdbMovie.title}): status=206, categoria=${tmdbMovie.category}`);

  console.log(`  [OK] Catálogo: ${cat.stats.liveChannels} canais | BR Online: ${brOnline.length}/${br.length}`);
  console.log('  [OK] Regras determinísticas de limpeza, mesclagem e classificação aprovadas');

  console.log('\n=== 3. TESTE REAL DE SEGMENTOS HLS (8 CATEGORIAS) + MPEG-TS REMUX ===');
  const keywords = [
    'TV Cultura',
    'SBT Nacional',
    'Band (PA)',
    'DreamWorks',
    'Food Network',
    'Bob Esponja',
    'Red Bull TV',
    'Bem Mais TV',
  ];
  let hlsPassed = 0;
  for (const kw of keywords) {
    const ch = brOnline.find((c) => c.title.toLowerCase().includes(kw.toLowerCase()));
    assert.ok(ch, `Canal online esperado: ${kw}`);
    const r = await verifyHlsSegmentChain(ch);
    assert.ok(r.ok, `Falha no segmento HLS de ${ch.title}: ${r.reason}`);
    hlsPassed++;
    console.log(`  [OK] ${ch.title.padEnd(26)} (${ch.category}) -> ${r.bytes} bytes`);
  }
  assert.equal(hlsPassed, keywords.length);

  const rawTs = brOnline.find((c) => c.format === 'unknown');
  if (rawTs) {
    const tsRes = await fetch(`${BASE}/api/proxy/transcode?url=${encodeURIComponent(rawTs.url)}&mode=remux`);
    assert.equal(tsRes.status, 200, `MPEG-TS remux falhou para ${rawTs.title}`);
    const reader = tsRes.body.getReader();
    let totalBytes = 0;
    for (let i = 0; i < 4 && totalBytes < 1024; i++) {
      const { value, done } = await reader.read();
      if (done) break;
      totalBytes += value?.length || 0;
    }
    await reader.cancel();
    assert.ok(totalBytes >= 1024, `Remux deve retornar bytes de vídeo MP4 (recebido: ${totalBytes})`);
    console.log(`  [OK] MPEG-TS Remux (${rawTs.title}): status=200, bytes=${totalBytes}`);
  }

  console.log('\n=== 4. TESTE VOD (.MKV / .MP4) & RÁDIOS ===');
  const looney = cat.series.find((s) => s.title === 'Looney Tunes')?.episodes[0];
  assert.ok(looney, 'Série Looney Tunes presente');
  const mkvRes = await fetch(`${BASE}/api/proxy/stream?url=${encodeURIComponent(looney.url)}`, {
    headers: { Range: 'bytes=0-2047' },
  });
  assert.equal(mkvRes.status, 206);
  assert.equal((await mkvRes.arrayBuffer()).byteLength, 2048);
  console.log(`  [OK] VOD MKV (${looney.title}): status=206, 2048 bytes`);

  const assim = cat.series.find((s) => s.title.toLowerCase() === 'assim que funciona')?.episodes[0];
  assert.ok(assim, 'Série Assim que Funciona presente');
  const mp4Res = await fetch(`${BASE}/api/proxy/stream?url=${encodeURIComponent(assim.url)}`, {
    headers: { Range: 'bytes=0-2047' },
  });
  assert.equal(mp4Res.status, 206);
  console.log(`  [OK] VOD MP4 (${assim.title}): status=206`);

  for (const rKw of ['Cidade Verde', 'BandNews']) {
    const rad = cat.radios.find((x) => x.title.toLowerCase().includes(rKw.toLowerCase()));
    assert.ok(rad, `Rádio presente: ${rKw}`);
    const res = await fetch(`${BASE}/api/proxy/transcode?url=${encodeURIComponent(rad.url)}&mode=audio`);
    assert.equal(res.status, 200, `Rádio ${rad.title} falhou`);
    const reader = res.body.getReader();
    const { value } = await reader.read();
    await reader.cancel();
    assert.ok((value?.length || 0) > 0);
    console.log(`  [OK] Rádio (${rad.title}): status=200, chunk=${value.length} bytes`);
  }

  console.log('\n=== 5. TESTE ADDONS DO NUVIO & STREAMINGS NA LATERAL ===');
  const provData = await getJson('/api/nuvio/providers');
  assert.ok(provData.providers.length >= 9, 'Deve listar 9+ plataformas de streaming');
  assert.ok(provData.addons.length >= 3, 'Deve carregar addons do Nuvio');
  assert.ok(!JSON.stringify(provData).includes('usr_'), 'Tokens privados nunca devem vazar na UI');

  const nfxCat = await getJson('/api/nuvio/catalog?provider=nfx');
  assert.ok(nfxCat.items.length > 0, 'Catálogo Netflix não pode estar vazio');
  const ampCat = await getJson('/api/nuvio/catalog?provider=amp');
  assert.ok(ampCat.items.length > 0, 'Catálogo Prime Video não pode estar vazio');

  const firstMovie = nfxCat.items.find((i) => i.type === 'movie') || nfxCat.items[0];
  const metaMov = await getJson(`/api/nuvio/meta?type=${firstMovie.type}&id=${encodeURIComponent(firstMovie.id)}`);
  assert.ok(metaMov.meta?.title, 'Meta do título carregado');

  // Testar resolução de stream + legenda em filme popular (Duna Parte 2)
  const duneStreams = await getJson('/api/nuvio/streams?type=movie&id=tt15239678&imdbId=tt15239678');
  assert.ok(duneStreams.streams.length > 0, 'Deve resolver streams HTTP para tt15239678');
  assert.ok(duneStreams.subtitles.length > 0, 'Deve resolver legendas PT-BR para tt15239678');
  const subRes = await fetch(`${BASE}${duneStreams.subtitles[0].url}`);
  assert.equal(subRes.status, 200);
  const subText = await subRes.text();
  assert.ok(subText.startsWith('WEBVTT'), 'Legenda convertida para WEBVTT');
  console.log(
    `  [OK] Nuvio Addons: ${provData.addons.length} addons | Netflix=${nfxCat.items.length} | Prime=${ampCat.items.length} | Duna2 streams=${duneStreams.streams.length}, subs=${duneStreams.subtitles.length} (WEBVTT OK)`
  );
}

run().catch((err) => {
  console.error('FALHA NO TESTE:', err);
  process.exit(1);
});
