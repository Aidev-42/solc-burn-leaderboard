import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { config, hostOf } from './config.js';
import { createRpc } from './rpc.js';
import { openStore } from './store.js';
import { createSync } from './sync.js';
import { createBoard } from './board.js';
import { createNames } from './names.js';
import { isAddress } from './base58.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url))),
  FILES = {
    '/': 'index.html',
    '/app.js': 'app.js',
    '/wallets.js': 'wallets.js',
    '/style.css': 'style.css',
    '/icon.svg': 'icon.svg',
    '/saira.woff2': 'saira.woff2',
    '/mono.woff2': 'mono.woff2',
    '/fire.js': 'fire.js',
    '/card.jpg': 'card.jpg',
  },
  TYPES = {
    html: 'text/html; charset=utf-8',
    js: 'text/javascript; charset=utf-8',
    css: 'text/css; charset=utf-8',
    svg: 'image/svg+xml',
    woff2: 'font/woff2',
    jpg: 'image/jpeg',
  },
  SAFE = {
    'content-security-policy':
      "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
  };

export function createApp(
  c,
  {
    rpc = createRpc({ url: c.rpc, perSecond: c.perSecond }),
    log = console.log,
    folder = path.join(ROOT, 'candidates'),
    now = Date.now,
  } = {},
) {
  const store = openStore(path.resolve(ROOT, c.data)),
    sync = createSync({ rpc, store, history: c.history, folder, log, now }),
    board = createBoard(store),
    names = createNames({ store, board, domain: c.domain, now }),
    hits = new Map();
  /* 30 name requests per address and minute are plenty */
  const tooMany = ip => {
    const t = Math.floor(now() / 60_000);
    if (hits.size > 10_000 || hits.get('t') !== t) {
      hits.clear();
      hits.set('t', t);
    }
    hits.set(ip, (hits.get(ip) || 0) + 1);
    return hits.get(ip) > 30;
  };
  const status = () => {
    const s = sync.status,
      age = store.state.checked ? now() - store.state.checked : null;
    return {
      ...board.summary(),
      provider: hostOf(c.rpc),
      // "available" needs an answer from the chain, and a recent one
      available: s.ok && age !== null && age < Math.max(3 * c.poll, 180_000),
      checked: store.state.checked || null,
      error: s.ok ? null : s.error,
      tried: s.tried || null,
      waiting: s.waiting,
      unknownSignatures: s.odd,
      history: c.history,
    };
  };
  const server = http.createServer(async (req, res) => {
    const send = (code, body, more = {}) => {
      res.writeHead(code, { ...SAFE, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...more });
      res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
    };
    try {
      const url = new URL(req.url, 'http://x'),
        p = url.pathname,
        num = (k, d, max) => Math.min(max, Math.max(0, parseInt(url.searchParams.get(k), 10) || d));
      if (req.method === 'POST' && (p === '/api/name/ask' || p === '/api/name/confirm')) {
        const ip =
          (c.proxy &&
            String(req.headers[c.proxy] || '')
              .split(',')
              .at(-1)
              .trim()) ||
          req.socket.remoteAddress;
        if (tooMany(ip)) return send(429, { error: 'Too many requests. Wait a minute.' });
        if (!/^application\/json/.test(req.headers['content-type'] || '')) return send(415, { error: 'JSON only.' });
        let text = '';
        for await (const part of req) if ((text += part).length > 4096) return send(413, { error: 'Too long.' });
        let b;
        try {
          b = JSON.parse(text);
        } catch {}
        if (!b || typeof b !== 'object') return send(400, { error: 'Not readable.' });
        const r = p.endsWith('ask') ? names.ask(b) : names.confirm(b);
        return send(r.code, r.body);
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, { error: 'Not allowed.' });
      if (p === '/health') return send(200, { ok: true });
      if (p === '/api/status') return send(200, status());
      if (p === '/api/board') {
        const kind = url.searchParams.get('kind') || 'wallet';
        if (!['wallet', 'program', 'unattributed', 'checking'].includes(kind)) return send(400, { error: 'Unknown list.' });
        return send(200, {
          status: status(),
          kind,
          ...board.list(kind, {
            offset: num('offset', 0, 1e6),
            limit: num('limit', 50, 200),
            q: (url.searchParams.get('q') || '').slice(0, 60),
          }),
        });
      }
      if (p === '/api/latest') return send(200, { rows: board.latest(num('limit', 12, 50)) });
      const w = p.match(/^\/api\/wallet\/([^/]+)$/)?.[1];
      if (w) {
        if (!isAddress(w)) return send(400, { error: 'This is not a Solana address.' });
        const r = board.wallet(w, { offset: num('offset', 0, 1e6), limit: num('limit', 50, 200) });
        return r ? send(200, r) : send(404, { error: 'No burn of this address has been found.' });
      }
      const f = Object.hasOwn(FILES, p) && FILES[p];
      if (!f) return send(404, { error: 'Not found.' });
      let body = fs.readFileSync(path.join(ROOT, 'public', f));
      if (f === 'index.html')
        body = body.toString().replaceAll('__ORIGIN__', `${/^(localhost|127\.)/.test(c.domain) ? 'http' : 'https'}://${c.domain}`);
      send(200, body, { 'content-type': TYPES[f.split('.').pop()], 'cache-control': 'no-cache' });
    } catch (e) {
      log('Request failed: ' + e.message);
      if (!res.headersSent) send(500, { error: 'Something went wrong.' });
      else res.end();
    }
  });
  let on = true,
    timer;
  return {
    server,
    store,
    sync,
    board,
    status,
    async run() {
      while (on) {
        const t = Date.now();
        await sync.round(t + c.poll - 2000);
        if (!on) break;
        // something is still waiting: go on at once. Nothing to do: rest until the next look
        const busy =
          sync.status.ok && (sync.status.waiting || (c.history && store.state.gaps.some(g => g.kind === 'history' && !g.done && !g.stuck)));
        await new Promise(r => (timer = setTimeout(r, busy ? 200 : Math.max(1000, c.poll - (Date.now() - t)))));
      }
    },
    stop() {
      on = false;
      clearTimeout(timer);
      server.close();
      server.closeAllConnections();
    },
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const c = config(),
    app = createApp(c);
  app.server.on('error', e => {
    console.error(e.code === 'EADDRINUSE' ? `Port ${c.port} is in use. Set another PORT.` : e.message);
    process.exit(1);
  });
  app.server.listen(c.port, () =>
    console.log(
      `SOLC Burn Leaderboard: http://localhost:${c.port}\nReading Solana mainnet through ${hostOf(c.rpc)}, ${c.perSecond} requests per second`,
    ),
  );
  let last = '';
  const tell = () => {
    const s = app.status(),
      line = s.started
        ? `${s.burns} burns, ${s.wallets} wallets, ${s.located} of ${s.gone} SOLC found, ${s.waiting} signatures to check`
        : '';
    if (line && line !== last) console.log((last = line));
  };
  setInterval(tell, 15_000).unref();
  for (const q of ['SIGINT', 'SIGTERM'])
    process.on(q, () => {
      app.stop();
      process.exit(0);
    });
  app.run();
}
