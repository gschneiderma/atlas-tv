/**
 * Cloudflare Worker — Proxy HTTPS/CORS para ATLAS TV (Smart TV LG / Web)
 * Permite reproduzir streams HTTP e hosts sem CORS em páginas HTTPS.
 */
const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

function isBlockedHost(hostname) {
  const h = (hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  return (
    !h ||
    h === 'localhost' ||
    h === '::1' ||
    h === '0.0.0.0' ||
    h.startsWith('127.') ||
    h.startsWith('10.') ||
    h.startsWith('169.254.') ||
    h.startsWith('192.168.')
  );
}

export default {
  async fetch(request) {
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, OPTIONS',
          'Access-Control-Allow-Headers': 'Range, Content-Type',
        },
      });
    }

    const reqUrl = new URL(request.url);
    const target = reqUrl.searchParams.get('url');
    if (!target) {
      return new Response(JSON.stringify({ error: 'Parâmetro ?url= obrigatório' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
      });
    }

    let parsed;
    try {
      parsed = new URL(target);
      if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || isBlockedHost(parsed.hostname)) {
        throw new Error('Blocked');
      }
    } catch {
      return new Response(JSON.stringify({ error: 'URL inválida ou bloqueada' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
      });
    }

    const headers = { 'User-Agent': reqUrl.searchParams.get('ua') || DEFAULT_UA };
    const ref = reqUrl.searchParams.get('ref');
    if (ref) headers.Referer = ref;
    const range = request.headers.get('Range');
    if (range) headers.Range = range;

    const upstream = await fetch(parsed.toString(), { headers, redirect: 'follow' });
    const ctype = upstream.headers.get('content-type') || '';

    if (ctype.includes('mpegurl') || parsed.pathname.toLowerCase().endsWith('.m3u8')) {
      const text = await upstream.text();
      if (text.includes('#EXTM3U')) {
        const base = upstream.url || parsed.toString();
        const origin = reqUrl.origin;
        const rewritten = text
          .split(/\r?\n/)
          .map((raw) => {
            const l = raw.trim();
            if (!l || l.startsWith('#')) return raw;
            try {
              const abs = new URL(l, base).toString();
              return `${origin}/?url=${encodeURIComponent(abs)}`;
            } catch {
              return raw;
            }
          })
          .join('\n');
        return new Response(rewritten, {
          status: upstream.status,
          headers: {
            'Content-Type': 'application/vnd.apple.mpegurl; charset=utf-8',
            'Access-Control-Allow-Origin': '*',
            'Cache-Control': 'no-store',
          },
        });
      }
    }

    const outHeaders = new Headers({
      'Content-Type': ctype || 'application/octet-stream',
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'no-store',
    });
    for (const h of ['content-length', 'content-range', 'accept-ranges']) {
      if (upstream.headers.has(h)) outHeaders.set(h, upstream.headers.get(h));
    }

    return new Response(upstream.body, { status: upstream.status, headers: outHeaders });
  },
};
