import http from 'node:http';
import https from 'node:https';

const httpKeepAliveAgent = new http.Agent({ keepAlive: true, maxSockets: 64, keepAliveMsecs: 15000 });
const insecureAgent = new https.Agent({ rejectUnauthorized: false, keepAlive: true, maxSockets: 64, keepAliveMsecs: 15000 });
const DEFAULT_UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

function needsRangeForProbe(url) {
  const lower = url.toLowerCase().split('?')[0];
  return lower.endsWith('.mp4') || lower.endsWith('.mkv') || lower.endsWith('.webm');
}

function isHlsUrl(url) {
  const lower = url.toLowerCase();
  return lower.includes('.m3u8') || lower.includes('smil:') || lower.includes('/hls/');
}

const hostLocks = new Map();
const hostLastRun = new Map();

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function withHostThrottle(hostname, fn) {
  const limit = hostname.includes('jmp2.uk') ? 1 : 2;
  const minGapMs = hostname.includes('jmp2.uk') ? 220 : 40;

  while ((hostLocks.get(hostname) || 0) >= limit) {
    await sleep(60);
  }

  hostLocks.set(hostname, (hostLocks.get(hostname) || 0) + 1);
  try {
    const last = hostLastRun.get(hostname) || 0;
    const wait = minGapMs - (Date.now() - last);
    if (wait > 0) await sleep(wait);
    hostLastRun.set(hostname, Date.now());
    return await fn();
  } finally {
    hostLocks.set(hostname, Math.max(0, (hostLocks.get(hostname) || 1) - 1));
  }
}

export function probeSingleUrl(targetInput, timeoutMs = 6000, redirectsLeft = 4) {
  const item =
    typeof targetInput === 'string'
      ? { url: targetInput, referrer: '', userAgent: '' }
      : targetInput;

  const targetUrl = item.url;

  return new Promise((resolve) => {
    const started = Date.now();
    let parsed;
    try {
      parsed = new URL(targetUrl);
    } catch {
      resolve({ url: targetUrl, ok: false, status: 0, latencyMs: 0, error: 'URL inválida' });
      return;
    }

    const isHttps = parsed.protocol === 'https:';
    const client = isHttps ? https : http;
    const headers = {
      'User-Agent': item.userAgent || DEFAULT_UA,
      Accept: '*/*',
    };
    if (item.referrer) {
      headers.Referer = item.referrer;
    }
    if (needsRangeForProbe(targetUrl)) {
      headers.Range = 'bytes=0-2047';
    }

    const req = client.request(
      parsed,
      {
        method: 'GET',
        headers,
        agent: isHttps ? insecureAgent : undefined,
        timeout: timeoutMs,
      },
      (res) => {
        const status = res.statusCode || 0;
        const location = res.headers.location;

        if (status >= 300 && status < 400 && location && redirectsLeft > 0) {
          res.resume();
          const nextUrl = new URL(location, targetUrl).toString();
          probeSingleUrl({ ...item, url: nextUrl }, timeoutMs, redirectsLeft - 1).then((r) =>
            resolve({ ...r, url: targetUrl, finalUrl: r.finalUrl || nextUrl })
          );
          return;
        }

        const ctype = String(res.headers['content-type'] || '');
        const chunks = [];
        let bytes = 0;

        res.on('data', (chunk) => {
          if (bytes < 4096) {
            chunks.push(chunk);
            bytes += chunk.length;
          }
          if (bytes >= 1024 || !isHlsUrl(targetUrl)) {
            res.destroy();
          }
        });

        const finish = () => {
          const latencyMs = Date.now() - started;
          const bodyPreview = Buffer.concat(chunks).toString('utf8', 0, 512);
          let ok = status >= 200 && status < 400;

          if (ok && isHlsUrl(targetUrl) && bodyPreview.trim().length > 0) {
            const looksHtml = /<!doctype|<html/i.test(bodyPreview);
            if (looksHtml && !bodyPreview.includes('#EXTM3U')) {
              ok = false;
            }
          }

          resolve({
            url: targetUrl,
            ok,
            status,
            latencyMs,
            contentType: ctype,
            checkedAt: Date.now(),
            error: ok ? undefined : `HTTP ${status}`,
          });
        };

        res.on('close', finish);
        res.on('end', finish);
        res.on('error', () => {
          resolve({
            url: targetUrl,
            ok: status >= 200 && status < 400,
            status,
            latencyMs: Date.now() - started,
            contentType: ctype,
            checkedAt: Date.now(),
          });
        });
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error('Timeout'));
    });

    req.on('error', (err) => {
      const latencyMs = Date.now() - started;
      const msg = String(err?.message || err);
      if (msg.includes('HPE_INVALID_CONSTANT') || msg.includes('Parse Error')) {
        resolve({
          url: targetUrl,
          ok: true,
          status: 200,
          latencyMs,
          contentType: 'audio/icy',
          icy: true,
          checkedAt: Date.now(),
        });
        return;
      }
      resolve({
        url: targetUrl,
        ok: false,
        status: 0,
        latencyMs,
        checkedAt: Date.now(),
        error: msg,
      });
    });

    req.end();
  });
}

async function probeWithThrottle(targetInput, timeoutMs) {
  const urlStr = typeof targetInput === 'string' ? targetInput : targetInput.url;
  let hostname = 'unknown';
  try {
    hostname = new URL(urlStr).hostname;
  } catch {
    return probeSingleUrl(targetInput, timeoutMs);
  }

  let res = await withHostThrottle(hostname, () => probeSingleUrl(targetInput, timeoutMs));
  if (res.status === 429) {
    await sleep(800);
    res = await withHostThrottle(hostname, () => probeSingleUrl(targetInput, timeoutMs));
  }
  return res;
}

export async function probeBatch(inputs, concurrency = 12, timeoutMs = 6000) {
  const byUrl = new Map();
  for (const raw of inputs || []) {
    const obj = typeof raw === 'string' ? { url: raw } : raw;
    if (obj?.url && !byUrl.has(obj.url)) {
      byUrl.set(obj.url, obj);
    }
  }

  const list = Array.from(byUrl.values());
  const results = {};
  let cursor = 0;

  async function worker() {
    while (cursor < list.length) {
      const idx = cursor++;
      const item = list[idx];
      results[item.url] = await probeWithThrottle(item, timeoutMs);
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, list.length || 1) }, () => worker());
  await Promise.all(workers);
  return results;
}
