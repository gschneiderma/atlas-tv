#!/usr/bin/env node
/**
 * Auditoria exaustiva de uso real:
 * 1. Testa TODOS os canais brasileiros (manifesto HLS + 1o segmento real ou remux)
 * 2. Testa todas as rádios e amostras VOD (séries + filmes)
 * 3. Testa todos os 9 provedores de streaming Nuvio (catálogo + meta + resolução de stream)
 */
import fs from 'node:fs/promises';

const BASE = `http://127.0.0.1:${process.env.ATLAS_TV_PORT || 47831}`;
const REPORT_FILE = '/home/gustavo/atlas-tv/audit-report.json';

async function getJson(path, timeoutMs = 15000) {
  const res = await fetch(`${BASE}${path}`, { signal: AbortSignal.timeout(timeoutMs) });
  const data = await res.json();
  if (!res.ok) throw new Error(`${path} -> HTTP ${res.status}`);
  return data;
}

async function testChannelReal(ch) {
  const signals = ch.signals || [{ url: ch.url, referrer: ch.referrer, userAgent: ch.userAgent }];
  for (let i = 0; i < signals.length; i++) {
    const s = signals[i];
    const u = s.url;
    const refQ = s.referrer ? `&ref=${encodeURIComponent(s.referrer)}` : '';
    const uaQ = s.userAgent ? `&ua=${encodeURIComponent(s.userAgent)}` : '';
    const isHls = u.toLowerCase().includes('.m3u8') || u.toLowerCase().includes('smil:') || u.toLowerCase().includes('/hls/');

    const t0 = Date.now();
    try {
      if (isHls) {
        const res = await fetch(`${BASE}/api/proxy/hls?url=${encodeURIComponent(u)}${refQ}${uaQ}`, {
          signal: AbortSignal.timeout(8500),
        });
        if (!res.ok) continue;
        let text = await res.text();
        if (!text.includes('#EXTM3U')) continue;

        let okSeg = false;
        for (let depth = 0; depth < 2; depth++) {
          const lines = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
          if (lines.length === 0) break;
          const first = lines[0];
          if (first.startsWith('/api/proxy/hls')) {
            const sub = await fetch(`${BASE}${first}`, { signal: AbortSignal.timeout(7000) });
            if (!sub.ok) break;
            text = await sub.text();
            continue;
          }
          if (first.startsWith('/api/proxy/stream')) {
            const seg = await fetch(`${BASE}${first}`, { signal: AbortSignal.timeout(7000) });
            if (!seg.ok) break;
            const reader = seg.body.getReader();
            const { value } = await reader.read();
            await reader.cancel();
            if ((value?.length || 0) > 256) {
              okSeg = true;
            }
            break;
          }
          break;
        }
        if (okSeg) {
          return { id: ch.id, title: ch.title, category: ch.category, ok: true, signalUsed: i + 1, latencyMs: Date.now() - t0 };
        }
      } else {
        // MPEG-TS / stream direto: validar via remux ou stream
        const res = await fetch(`${BASE}/api/proxy/stream?url=${encodeURIComponent(u)}${refQ}${uaQ}`, {
          signal: AbortSignal.timeout(7000),
        });
        if (!res.ok) continue;
        const reader = res.body.getReader();
        const { value } = await reader.read();
        await reader.cancel();
        if ((value?.length || 0) > 256) {
          return { id: ch.id, title: ch.title, category: ch.category, ok: true, signalUsed: i + 1, latencyMs: Date.now() - t0 };
        }
      }
    } catch {
      // Tentar próximo sinal
    }
  }
  return { id: ch.id, title: ch.title, category: ch.category, ok: false, signalsCount: signals.length };
}

async function runPool(items, concurrency, fn) {
  const out = new Array(items.length);
  let idx = 0;
  async function worker() {
    while (idx < items.length) {
      const i = idx++;
      out[i] = await fn(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length || 1) }, worker));
  return out;
}

async function main() {
  console.log('=== 1. CARREGANDO CATÁLOGO COMPLETO ===');
  const boot = await getJson('/api/bootstrap');
  const cat = boot.catalog;
  const brChannels = cat.channels.filter((c) => c.country === 'BR');

  // Separar canais Xtream (dorencdn.online) para não fazer flood no mesmo servidor: testar 6 amostra + propagar; testar TODOS os não-Xtream!
  const isXtream = (ch) => ch.signals.some((s) => /dorencdn\.online/i.test(s.url));
  const nonXtreamBr = brChannels.filter((c) => !isXtream(c));
  const xtreamBr = brChannels.filter((c) => isXtream(c));
  const xtreamSample = xtreamBr.slice(0, 8);

  console.log(`Total BR: ${brChannels.length} | Não-Xtream (teste 1x1): ${nonXtreamBr.length} | Xtream dorencdn (amostra segura): ${xtreamSample.length}/${xtreamBr.length}`);

  console.log('\n=== 2. TESTANDO CANAIS BRASILEIROS (MANIFEST + SEGMENTO REAL) ===');
  const nonXtreamResults = await runPool(nonXtreamBr, 10, testChannelReal);
  const xtreamResults = await runPool(xtreamSample, 2, testChannelReal);

  const okNonXtream = nonXtreamResults.filter((r) => r.ok);
  const failNonXtream = nonXtreamResults.filter((r) => !r.ok);
  const okXtream = xtreamResults.filter((r) => r.ok);

  console.log(`Não-Xtream: ${okNonXtream.length}/${nonXtreamResults.length} pegando de verdade!`);
  console.log(`Xtream amostra: ${okXtream.length}/${xtreamResults.length} pegando de verdade!`);

  console.log('\nCanais que falharam no teste real (amostra de até 30):');
  for (const f of failNonXtream.slice(0, 30)) {
    console.log(`  [FAIL] [${f.category}] ${f.title} (sinais=${f.signalsCount})`);
  }

  console.log('\n=== 3. TESTANDO TODAS AS RÁDIOS ===');
  const radioResults = await runPool(cat.radios, 5, async (r) => {
    try {
      const res = await fetch(`${BASE}/api/proxy/transcode?url=${encodeURIComponent(r.url)}&mode=audio`, {
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) return { title: r.title, ok: false, status: res.status };
      const reader = res.body.getReader();
      const { value } = await reader.read();
      await reader.cancel();
      return { title: r.title, ok: (value?.length || 0) > 0, bytes: value?.length || 0 };
    } catch {
      return { title: r.title, ok: false };
    }
  });
  for (const rr of radioResults) {
    console.log(`  [${rr.ok ? 'OK' : 'FAIL'}] ${rr.title} (${rr.bytes || 0} bytes)`);
  }

  console.log('\n=== 4. TESTANDO TODOS OS 9 STREAMINGS NUVIO ===');
  const provData = await getJson('/api/nuvio/providers');
  const streamingAudit = [];
  for (const p of provData.providers) {
    try {
      const catRes = await getJson(`/api/nuvio/catalog?provider=${p.id}`, 15000);
      const items = catRes.items || [];
      let testedTitle = null;
      let streamsFound = 0;
      let subsFound = 0;
      let streamPlaybackOk = false;

      // Testar até 3 títulos do streaming até achar 1 com stream HTTP para validar
      for (const item of items.slice(0, 3)) {
        try {
          const metaRes = await getJson(`/api/nuvio/meta?type=${item.type}&id=${encodeURIComponent(item.id)}`, 12000);
          const meta = metaRes.meta;
          const targetId = item.type === 'series' && meta.videos?.length ? meta.videos[0].id : (meta.imdbId || item.id);
          const stRes = await getJson(`/api/nuvio/streams?type=${item.type}&id=${encodeURIComponent(targetId)}&imdbId=${encodeURIComponent(meta.imdbId || '')}`, 15000);
          if (stRes.streams.length > 0) {
            testedTitle = item.title;
            streamsFound = stRes.streams.length;
            subsFound = stRes.subtitles.length;
            const probe = await fetch(`${BASE}/api/proxy/stream?url=${encodeURIComponent(stRes.streams[0].url)}`, {
              headers: { Range: 'bytes=0-1023' },
              signal: AbortSignal.timeout(8000),
            });
            streamPlaybackOk = probe.status === 200 || probe.status === 206;
            break;
          }
        } catch {
          // Tentar próximo item
        }
      }
      streamingAudit.push({
        id: p.id,
        name: p.name,
        catalogCount: items.length,
        movies: items.filter((i) => i.type === 'movie').length,
        series: items.filter((i) => i.type === 'series').length,
        testedTitle,
        streamsFound,
        subsFound,
        streamPlaybackOk,
      });
      console.log(
        `  [${p.name.padEnd(13)}] catálogo=${items.length} | testado="${testedTitle || 'nenhum HTTP'}" | streams=${streamsFound} subs=${subsFound} playOk=${streamPlaybackOk}`
      );
    } catch (err) {
      streamingAudit.push({ id: p.id, name: p.name, error: err.message });
      console.log(`  [${p.name.padEnd(13)}] ERR: ${err.message}`);
    }
  }

  const report = {
    generatedAt: new Date().toISOString(),
    nonXtream: { ok: okNonXtream.length, fail: failNonXtream.length, failedItems: failNonXtream },
    xtreamSample: { ok: okXtream.length, total: xtreamResults.length },
    radios: radioResults,
    streamings: streamingAudit,
  };
  await fs.writeFile(REPORT_FILE, JSON.stringify(report, null, 2));
  console.log(`\nRelatório salvo em ${REPORT_FILE}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
