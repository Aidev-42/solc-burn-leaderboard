import { wallets } from './wallets.js';
import { createFire } from './fire.js';
const $ = id => document.getElementById(id),
  PAGE = 50;
/* builds elements. Text from outside only ever becomes text, never HTML */
const el = (tag, props = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat().filter(q => q !== null && q !== undefined && q !== false));
  return e;
};
const num = s => {
  const [a, b] = String(s).split('.');
  return a.replace(/\B(?=(\d{3})+$)/g, ',') + (b ? '.' + b : '');
};
const whole = s => num(String(s).split('.')[0]),
  slot = n => num(n),
  short = a => `${a.slice(0, 6)}…${a.slice(-6)}`,
  utc = t =>
    t
      ? new Date(t).toLocaleString('en-GB', {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          timeZone: 'UTC',
        }) + ' UTC'
      : 'time not known',
  many = (n, one, more = one + 's') => `${num(n)} ${n === 1 ? one : more}`,
  tx = s => `https://solscan.io/tx/${s}`,
  link = (href, text) => el('a', { href, target: '_blank', rel: 'noopener noreferrer' }, text),
  back = n =>
    n < 60
      ? many(Math.max(0, Math.round(n)), 'second') + ' ago'
      : n < 3600
        ? many(Math.round(n / 60), 'minute') + ' ago'
        : n < 172800
          ? many(Math.round(n / 3600), 'hour') + ' ago'
          : many(Math.round(n / 86400), 'day') + ' ago';
const get = async (path, body) => {
  const r = await fetch(path, body && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
    j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || `The server answered with ${r.status}.`), { status: r.status });
  return j;
};

let kind = 'wallet',
  query = '',
  shown = PAGE,
  status = null,
  turn = 0;

function notice(title, text) {
  $('notice').hidden = !title;
  $('notice').replaceChildren(...(title ? [el('b', {}, title), text] : []));
}
function squares(goneText) {
  const gone = Number(goneText) / 1e6,
    full = Math.floor(gone),
    left = 1 - (gone - full);
  return el(
    'div',
    { class: 'supply', role: 'img', 'aria-label': `${gone.toFixed(1)} of 1,000 squares are burned` },
    Array.from({ length: 1000 }, (_, i) => {
      const n = 1000 - i; // the burned ones are at the end
      const e = el('i', { class: n <= full ? 'out' : n === full + 1 && gone > 0 ? 'part' : null });
      if (e.className === 'part') e.style.setProperty('--left', `${left * 100}%`);
      if (e.className) e.style.setProperty('--d', `${-((i * 37) % 50) / 10}s`);
      return e;
    }),
  );
}
/* ---------- the fire: one flame for each of the first wallets ---------- */
const canvas = document.querySelector('#fire canvas'),
  fire = createFire(canvas),
  noFire = () => $('fire').classList.add('plain');
let top = [];
if (!fire) noFire();
canvas.addEventListener('fireout', noFire);
const fits = () => (w => (w < 560 ? 5 : w < 900 ? 7 : w < 1500 ? 9 : 11))($('fire').clientWidth),
  // the fourth place would be invisible next to the first if the height were exact, so it is softened. The amounts are exact
  tall = q => Math.max(0.2, (Number(q.total) / Number(top[0].total)) ** 0.32);
/* the first in the middle, the others left and right of it, like a bonfire */
const seat = (i, n) => (n >> 1) + (i % 2 ? -((i + 1) >> 1) : i >> 1);
function flames() {
  const l = top.slice(0, fits());
  $('flames').style.gridTemplateColumns = l.map((_, c) => (c === seat(0, l.length) ? '1.45fr' : '1fr')).join(' ');
  $('flames').replaceChildren(
    ...l.map((q, i) => {
      const a = el(
        'a',
        { href: `#/wallet/${q.address}`, 'aria-label': `Place ${q.place}: ${q.name || short(q.address)}, ${num(q.total)} SOLC` },
        el('b', {}, String(q.place)),
        el('span', { class: 'n' }, q.name || q.address.slice(0, 4) + '…' + (innerWidth < 560 ? '' : q.address.slice(-4))),
        el('span', { class: 'a' }, whole(q.total) === '0' ? '<1' : whole(q.total)),
      );
      a.style.setProperty('--h', tall(q));
      for (const e of ['pointerenter', 'focus']) a.addEventListener(e, () => fire?.look(i));
      for (const e of ['pointerleave', 'blur']) a.addEventListener(e, () => fire?.look(-1));
      const li = el('li', { class: i ? null : 'first' }, a);
      li.style.gridColumn = seat(i, l.length) + 1;
      return li;
    }),
  );
  light();
}
/* tells the fire where the names are, how far up it may go and where the coals end */
function light() {
  const box = canvas.getBoundingClientRect(),
    ground = Math.min(230, box.height * 0.3),
    room = box.height - ground - ($('say').getBoundingClientRect().bottom - box.top);
  fire?.set(
    top.length
      ? [...$('flames').children].map((li, i) => {
          const r = li.getBoundingClientRect();
          return { h: tall(top[i]), x: r.left - box.left + r.width / 2, w: Math.min(r.width * (i ? 1.35 : 1.15), 300) };
        })
      : [],
    Math.max(130, room + 34),
    ground / box.height,
  );
}
new ResizeObserver(() => {
  if ($('flames').children.length !== Math.min(top.length, fits())) flames();
  else light();
}).observe($('hero'));
let known = null;
function news(rows) {
  const b = known && rows.find(q => !known.has(q.id));
  known = new Set([...(known || []), ...rows.map(q => q.id)]);
  if (!b) return;
  fire?.burst(top.findIndex(q => q.address === b.owner));
  $('news').textContent = `${b.name || short(b.owner)} burned ${num(b.amount)} $SOLC`;
  clearTimeout(news.t);
  news.t = setTimeout(() => ($('news').textContent = ''), 12_000);
}
/* a small picture made from the address, so a wallet is easier to know again */
function mark(address) {
  const NS = 'http://www.w3.org/2000/svg',
    s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', '0 0 5 5');
  s.setAttribute('class', 'mark');
  s.setAttribute('aria-hidden', 'true');
  let x = 2166136261;
  const next = () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return (x >>> 0) / 2 ** 32;
  };
  for (const c of address) x = Math.imul(x ^ c.charCodeAt(0), 16777619);
  const tone = ['#ffd27a', '#ff9a3c', '#ff7a1f', '#d9480f'];
  for (let r = 0; r < 5; r++)
    for (let c = 0; c < 3; c++) {
      if (next() < 0.42) continue;
      const fill = tone[Math.min(3, Math.floor(r * 0.55 + next() * 1.6))];
      for (const col of new Set([c, 4 - c])) {
        const q = document.createElementNS(NS, 'rect');
        for (const [k, v] of Object.entries({ x: col, y: r, width: 1.02, height: 1.02, fill })) q.setAttribute(k, v);
        s.append(q);
      }
    }
  return s;
}
async function side() {
  const [t, l] = await Promise.all([get('/api/board?kind=wallet&limit=12'), get('/api/latest?limit=9')]);
  top = t.rows;
  flames();
  news(l.rows);
  $('latest').hidden = !l.rows.length;
  $('latest').replaceChildren(
    el('h2', {}, 'Latest burns'),
    el(
      'ol',
      {},
      l.rows.map(b =>
        el(
          'li',
          {},
          el('b', {}, num(b.amount)),
          el('a', { href: `#/wallet/${b.owner}` }, b.name || short(b.owner)),
          el('small', {}, b.time ? back((Date.now() - b.time) / 1000) : `slot ${slot(b.slot)}`, ' ', link(tx(b.sig), 'Proof')),
        ),
      ),
    ),
  );
}
const busy = (text, part) => {
  const p = el('progress', { max: 1, 'aria-label': text });
  if (part !== null) p.value = part;
  return el('div', { class: 'busy' }, text, p);
};
function summary(s) {
  if (!s.available)
    notice(
      s.tried ? 'Data unavailable' : 'Waiting for the first answer from the chain',
      s.checked
        ? `The connection to Solana does not answer. Below is what was checked until ${utc(s.checked)}.`
        : s.tried
          ? 'The connection to Solana does not answer, so there is nothing to show. The server keeps trying.'
          : 'This takes a few seconds.',
    );
  else notice();
  if (!s.started) {
    $('say').replaceChildren(el('h1', {}, 'Who burned $SOLC?'), s.available || !s.tried ? busy('Asking Solana', null) : '');
    return $('sum').replaceChildren();
  }
  const T = s.totals,
    miss = Number(s.missing),
    pct = (Number(s.gone) / Number(s.from.supply)) * 100;
  $('say').replaceChildren(
    el('h1', {}, Number(s.gone) ? `${whole(s.gone)} $SOLC burned` : 'No $SOLC has been burned yet'),
    Number(s.gone)
      ? el(
          'p',
          {},
          `${pct.toFixed(pct < 0.1 ? 4 : 1)}% of all there ever was, and nobody can make more. Every flame is a wallet: the taller, the more it burned.`,
        )
      : '',
    s.waiting ? busy(`Reading the burns from the chain: ${num(s.burns)} so far`, s.burns / (s.burns + s.waiting)) : '',
  );
  $('sum').replaceChildren(
    squares(s.gone),
    el(
      'p',
      { class: 'cap' },
      `Every square is 1,000,000 of the ${whole(s.from.supply)} $SOLC that were made.${Number(s.gone) ? ' The glowing ones are gone.' : ''}`,
    ),
    el(
      'dl',
      { class: 'split' },
      [
        ['By wallets', T.wallet, `${many(s.counts.wallet, 'burn')}, ${many(s.wallets, 'wallet')}`],
        ['By pools and programs', T.program, many(s.counts.program, 'burn')],
        [
          s.counts.checking ? 'Owner not checked yet or not certain' : 'Unattributed',
          String(+(Number(T.unattributed) + Number(T.checking)).toFixed(6)),
          many(s.counts.unattributed + s.counts.checking, 'burn'),
        ],
        ['Burned, not found yet', miss > 0 ? s.missing : '0', miss > 0 ? 'not in the ranking' : 'nothing is missing'],
      ].map(([t, v, n]) =>
        el('div', {}, el('dt', {}, t), el('dd', {}, whole(v) === '0' && Number(v) ? num(v) : whole(v), el('small', {}, n))),
      ),
    ),
    el(
      'div',
      { class: 'cover' + (s.complete ? ' sure' : '') },
      el(
        'p',
        {},
        el('b', {}, s.complete ? 'The list is complete. ' : 'The list is not complete yet. '),
        `It covers slot ${slot(s.from.slot)} (${utc(s.from.time)}) to slot ${slot(s.to.slot)} (${utc(s.to.time)}).`,
      ),
      !s.complete &&
        el(
          'p',
          {},
          s.problem
            ? 'The burns found add up to more than the supply says. Something is wrong, and it is being shown on purpose.'
            : miss > 0
              ? `${num(s.missing)} $SOLC were burned in transactions that are still being looked for${s.waiting ? `. ${many(s.waiting, 'transaction')} waiting to be checked` : ''}.`
              : 'The newest burns are being checked.',
        ),
      el('p', { id: 'age' }),
    ),
  );
  age();
}
const age = () => {
  if ($('age') && status?.checked)
    $('age').textContent = `Last update ${back((Date.now() - status.checked) / 1000)}, through ${status.provider}.`;
};
const LISTS = [
  ['wallet', 'Wallets'],
  ['program', 'Pools and programs'],
  ['unattributed', 'Unattributed'],
];
function txRow(b, owner) {
  const notes = [];
  if (b.via) notes.push(`through the program ${short(b.via)}`);
  if (b.by && b.by !== owner) notes.push(`signed by ${short(b.by)}`);
  if (b.payer && b.payer !== owner) notes.push(`fee paid by ${short(b.payer)}`);
  return el(
    'li',
    {},
    el(
      'div',
      { class: 'tx' },
      el('span', {}, utc(b.time)),
      el('span', { class: 'sum' }, el('b', {}, num(b.amount)), el('small', {}, '$SOLC')),
      el(
        'span',
        {},
        el(
          'small',
          {},
          `Slot ${slot(b.slot)}, ${b.type === 'burn' ? 'Burn' : 'BurnChecked'}, instruction ${b.id.split(':')[1]}${notes.length ? '. ' + notes.join(', ').replace(/^./, c => c.toUpperCase()) : ''}`,
        ),
        el(
          'span',
          { class: 'links' },
          link(tx(b.sig), 'Open in Solscan'),
          link(`https://explorer.solana.com/tx/${b.sig}`, 'Open in Solana Explorer'),
        ),
      ),
    ),
  );
}
function empty(r) {
  if (query) return 'No wallet on this list fits. Names, whole addresses and parts of them work.';
  if (!r.status.started)
    return r.status.tried ? 'Data unavailable. Nothing has been read from the chain yet, so nobody is shown here.' : 'Reading the chain…';
  const range = `between slot ${slot(r.status.from.slot)} and slot ${slot(r.status.to.slot)}`;
  if (kind === 'wallet')
    return r.status.complete
      ? `No wallet burned $SOLC ${range}. This was checked against the supply.`
      : `No burn by a wallet has been found yet ${range}.`;
  return kind === 'program' ? `No burn by a pool or a program has been found ${range}.` : 'Every burn found so far has a certain owner.';
}
async function list() {
  const me = ++turn,
    r = await get(`/api/board?kind=${kind}&limit=${shown}&q=${encodeURIComponent(query)}`);
  if (me !== turn) return;
  status = r.status;
  summary(status);
  const rows = r.rows.length
    ? el(
        'ol',
        { class: 'rows' },
        r.rows.map(q => {
          const li =
            kind === 'unattributed'
              ? txRow(q, null)
              : el(
                  'li',
                  {},
                  el(
                    'a',
                    { class: 'row', href: `#/wallet/${q.address}` },
                    el('span', { class: 'place' }, String(q.place)),
                    mark(q.address),
                    el(
                      'span',
                      { class: 'who' },
                      el('b', {}, q.name || el('span', {}, short(q.address))),
                      el(
                        'small',
                        {},
                        q.name && el('span', {}, short(q.address) + ', '),
                        q.name && ' ',
                        el('span', {}, many(q.burns, 'burn')),
                      ),
                    ),
                    el('span', { class: 'sum' }, el('b', {}, num(q.total)), el('small', {}, '$SOLC')),
                  ),
                );
          // the line under a row is exact: half as long means half as much
          if (r.top) li.style.setProperty('--part', `${(Number(q.total) / Number(r.top)) * 100}%`);
          return li;
        }),
      )
    : el('p', { class: 'empty' }, empty(r));
  const more =
    r.total > r.rows.length &&
    el(
      'button',
      { type: 'button', class: 'more', onclick: () => ((shown = Math.min(200, shown + PAGE)), list().catch(broken)) },
      shown >= 200 ? 'Search to find the others' : `Show more (${num(r.total - r.rows.length)} left)`,
    );
  if (more && shown >= 200) more.disabled = true;
  const old = $('found');
  if (old) return old.replaceChildren(rows, ...(more ? [more] : []));
  const search = el('input', {
    type: 'search',
    placeholder: 'Find a name or an address',
    'aria-label': 'Find a name or an address',
    maxlength: 60,
    autocomplete: 'off',
    spellcheck: 'false',
  });
  search.value = query;
  let t;
  search.addEventListener('input', () => {
    clearTimeout(t);
    t = setTimeout(() => {
      query = search.value.trim();
      shown = PAGE;
      list().catch(broken);
    }, 200);
  });
  const tabs = el('div', { class: 'tabs', role: 'group', 'aria-label': 'Lists' });
  for (const [k, n] of LISTS)
    tabs.append(
      el(
        'button',
        {
          type: 'button',
          'aria-pressed': String(k === kind),
          onclick: e => {
            kind = k;
            shown = PAGE;
            for (const b of tabs.children) b.setAttribute('aria-pressed', String(b === e.target));
            search.hidden = k === 'unattributed';
            if (search.hidden) search.value = query = '';
            list().catch(broken);
          },
        },
        n,
      ),
    );
  search.hidden = kind === 'unattributed';
  $('view').replaceChildren(el('div', { class: 'bar' }, tabs, search), el('div', { id: 'found' }, rows, more || ''));
}
async function wallet(address, limit = PAGE) {
  const me = ++turn,
    st = await get('/api/status');
  let w = null,
    err = null;
  try {
    w = await get(`/api/wallet/${encodeURIComponent(address)}?limit=${limit}`);
  } catch (e) {
    if (e.status !== 404 && e.status !== 400) throw e;
    err = e;
  }
  if (me !== turn) return;
  status = st;
  summary(st);
  const home = el('a', { href: '#/' }, 'Back to the leaderboard');
  if (!w)
    return $('view').replaceChildren(
      home,
      el('h2', {}, 'Nothing found'),
      el(
        'p',
        {},
        err.message + (st.complete || err.status === 400 ? '' : ' The list is not complete yet, so a burn can still be missing.'),
      ),
    );
  $('view').replaceChildren(
    home,
    el('h2', {}, w.name || short(w.address)),
    el(
      'p',
      { class: 'addr' },
      w.address,
      el('br'),
      link(`https://solscan.io/account/${w.address}`, 'Open the address in Solscan'),
      w.kind === 'wallet' && [
        ' ',
        link(
          `https://x.com/intent/post?${new URLSearchParams({ text: `${w.name || short(w.address)} burned ${whole(w.total)} $SOLC. Place ${w.place} of ${w.of} on the SOLC Burn Leaderboard.`, url: `${location.origin}/#/wallet/${w.address}` })}`,
          'Share on X',
        ),
      ],
    ),
    el(
      'p',
      { class: 'big' },
      w.kind === 'wallet'
        ? `Place ${num(w.place)} of ${num(w.of)} with `
        : w.kind === 'program'
          ? 'This address belongs to a program, not to a person. '
          : 'It is still being checked what this address is. ',
      el('b', {}, `${num(w.total)} $SOLC`),
      ` in ${many(w.burns, 'burn')}`,
    ),
    el(
      'ol',
      { class: 'rows' },
      w.list.map(b => txRow(b, w.address)),
    ),
    w.burns > w.list.length
      ? limit >= 200
        ? el('p', {}, `The newest ${w.list.length} of ${num(w.burns)} burns are shown.`)
        : el(
            'button',
            { type: 'button', class: 'more', onclick: () => wallet(address, Math.min(200, limit + PAGE)).catch(broken) },
            'Show more',
          )
      : '',
  );
}
const broken = e => notice('Data unavailable', `This page cannot reach its server: ${e.message}`);
const at = () => location.hash.match(/^#\/wallet\/([^/]+)$/)?.[1];
function route(jump) {
  const a = at();
  if (!a) $('found')?.remove();
  (a ? wallet(decodeURIComponent(a)) : list()).then(() => jump && $('view').scrollIntoView({ block: 'start' })).catch(broken);
  side().catch(() => {}); // the list says what is wrong, once is enough
}
addEventListener('hashchange', () => route(true));

/* ---------- a public name ---------- */
const box = (...kids) => $('nameC').replaceChildren(...kids.flat().filter(Boolean));
const shut = (text = 'Close') => el('button', { type: 'button', onclick: () => $('nameD').close() }, text);
$('nameB').addEventListener('click', () => {
  const l = wallets();
  box(
    el(
      'p',
      {},
      'Shown on the leaderboard in place of your address. You sign a short message to prove the address is yours. No transaction, no fee.',
    ),
    l.length
      ? el(
          'div',
          { class: 'act' },
          l.map(w => el('button', { type: 'button', class: 'main', onclick: () => connect(w) }, `Use ${w.name}`)),
          shut(),
        )
      : [
          el(
            'p',
            {},
            'No Solana wallet was found in this browser. Open this page in a browser with your wallet, or in the browser of your wallet app.',
          ),
          el('div', { class: 'act' }, shut()),
        ],
  );
  $('nameD').showModal();
});
const why = e =>
  e?.code === 4001 || /reject|declin|cancel|denied/i.test(e?.message)
    ? 'You closed the request in your wallet. Nothing was changed.'
    : e?.message || 'That did not work.';
async function connect(w) {
  box(el('p', { role: 'status' }, `Open ${w.name} and allow this page to see your address.`), el('div', { class: 'act' }, shut('Cancel')));
  try {
    form(await w.connect());
  } catch (e) {
    box(el('p', { class: 'err', role: 'alert' }, why(e)), el('div', { class: 'act' }, shut()));
  }
}
function form(a, value = '', error = '') {
  const i = el('input', { maxlength: 24, autocomplete: 'off', id: 'nameI' }),
    ask = async name => {
      try {
        confirm(a, name, await get('/api/name/ask', { wallet: a.address, name }));
      } catch (e) {
        form(a, name, e.message);
      }
    };
  i.value = value;
  const go = el(
    'button',
    { type: 'button', class: 'main', onclick: () => (i.value.trim() ? ask(i.value.trim()) : form(a, '', 'Type a name first.')) },
    'Read the message',
  );
  i.addEventListener('keydown', e => e.key === 'Enter' && go.click());
  box(
    el('p', { class: 'addr' }, a.address),
    el('label', {}, 'Public name, 2 to 24 characters', i),
    error && el('p', { class: 'err', role: 'alert' }, error),
    el('div', { class: 'act' }, go, el('button', { type: 'button', onclick: () => ask('') }, 'Remove my name'), shut('Cancel')),
  );
  i.focus();
}
function confirm(a, name, q) {
  const sign = el(
    'button',
    {
      type: 'button',
      class: 'main',
      onclick: async () => {
        sign.disabled = true;
        try {
          const s = await a.sign(new TextEncoder().encode(q.message)),
            r = await get('/api/name/confirm', { wallet: a.address, nonce: q.nonce, signature: btoa(String.fromCharCode(...s)) });
          box(
            el(
              'p',
              { role: 'status' },
              r.name ? `Your public name is ${r.name}.` : 'Your name was removed. The list shows your address again.',
            ),
            el('div', { class: 'act' }, shut()),
          );
          route();
        } catch (e) {
          form(a, name, why(e));
        }
      },
    },
    'Sign the message',
  );
  box(
    el('p', {}, 'Your wallet shows this text. Sign it only if it is the same.'),
    el('pre', {}, q.message),
    el('div', { class: 'act' }, sign, shut('Cancel')),
  );
  sign.focus();
}

$('mint').append(
  'Token: ',
  link('https://solscan.io/token/9Dhqtqn6CbMobNBcEZVDD6MUNJjsxdx4RNrtKWAUSoLC', '9Dhqtqn6CbMobNBcEZVDD6MUNJjsxdx4RNrtKWAUSoLC'),
  ', the official mint named on solanaclassic.io.',
);
route();
setInterval(age, 5000);
/* new numbers every 20 seconds, and faster while the server is still reading */
(function again() {
  setTimeout(
    () => {
      again();
      if (document.hidden || $('nameD').open) return;
      if (at())
        get('/api/status')
          .then(s => summary((status = s)))
          .catch(broken);
      else if (shown <= PAGE) list().catch(broken);
      side().catch(() => {});
    },
    !status?.started || status.waiting ? 4000 : 20_000,
  );
})();
