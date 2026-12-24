import qrcode from 'qrcode-generator';
import * as L from './lib.js';
import * as W from './wallet.js';

const app = document.getElementById('app');
const T = 'tQMS';
let timer = 0, view = 0;

// Text always goes in as text nodes, so nothing in a link can become markup.
function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat().filter((k) => k != null && k !== false));
  return el;
}
const store = {
  all() { try { return JSON.parse(localStorage.getItem('chit') || '[]').filter((x) => x && typeof x.code === 'string'); } catch { return []; } },
  put(code, extra) {
    try {
      const l = store.all(), i = l.findIndex((x) => x.code === code);
      const item = { ...(i >= 0 ? l.splice(i, 1)[0] : {}), code, ...extra };
      localStorage.setItem('chit', JSON.stringify([item, ...l].slice(0, 30)));
    } catch { /* private mode: the page still works, it just forgets */ }
  },
  get: (code) => store.all().find((x) => x.code === code),
};
const link = (code, tx) => `${location.origin}/p/${code}${tx ? '/' + tx : ''}`;
const go = (path) => { history.pushState(null, '', path); render(); scrollTo(0, 0); };
const when = (s) => new Date(s * 1000).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const ext = (href, text) => h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, text);
const row = (k, ...v) => h('div', { class: 'row' }, h('dt', null, k), h('dd', null, ...v));
const addr = (a) => h('span', { class: 'addr' }, a.match(/.{1,6}/g).map((p) => h('span', null, p)));

function copyBtn(text, label) {
  const b = h('button', { class: 'btn', type: 'button', onclick: async () => {
    try { await navigator.clipboard.writeText(text); b.textContent = 'Copied'; } catch { b.textContent = 'Copy failed: select the link instead'; }
    setTimeout(() => (b.textContent = label), 1800);
  } }, label);
  return b;
}
function qr(text) {
  const q = qrcode(0, 'M'); q.addData(text); q.make();
  const n = q.getModuleCount(); let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x + 4} ${y + 4}h1v1h-1z`;
  const box = h('div', { class: 'qr', role: 'img', 'aria-label': 'QR code of the payment link' });
  box.innerHTML = `<svg viewBox="0 0 ${n + 8} ${n + 8}" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${n + 8}v${n + 8}H0z"/><path fill="#141b4d" d="${d}"/></svg>`;
  return box;
}
function slip(copy, title, no, ...kids) {
  return h('section', { class: `slip ${copy}` }, h('header', null, h('h1', null, title), no && h('span', { class: 'no' }, 'No. ' + no)), ...kids);
}
const amount = (wei) => h('p', { class: 'amount' }, h('b', null, L.formatWei(wei)), ' ', h('span', null, T));

function pickWallet(use) {
  const box = h('div', { class: 'wallets' });
  const l = W.wallets();
  if (l.length === 1) use(l[0].provider);
  else l.forEach((w) => box.append(h('button', { class: 'btn', type: 'button', onclick: () => { box.replaceChildren(); use(w.provider); } }, w.name)));
  return box;
}

// 1. Write a request
function writeView() {
  const field = (id, label, props, hint) => h('div', { class: 'field' }, h('label', { for: id }, label), h('input', { id, name: id, autocomplete: 'off', ...props }), hint, h('p', { class: 'err', id: id + '-e', role: 'alert' }));
  const fillSlot = h('div');
  const say = (id, m) => { f.querySelector(`#${id}-e`).textContent = m; f.elements[id].setAttribute('aria-invalid', m ? 'true' : 'false'); };
  const f = h('form', { novalidate: true, onsubmit: (e) => {
    e.preventDefault();
    const to = L.parseAddress(f.elements.to.value), wei = L.parseAmount(f.elements.amount.value);
    say('amount', wei === null ? 'Enter an amount above zero, such as 2.5.' : '');
    say('to', to ? '' : 'This is not a valid address. Copy it again from your wallet.');
    if (wei === null) return f.elements.amount.focus();
    if (!to) return f.elements.to.focus();
    const code = L.encodeRequest({ to, wei, at: Math.floor(Date.now() / 1000), note: f.elements.note.value });
    store.put(code, { mine: true });
    go('/r/' + code);
  } },
    field('amount', 'Amount in ' + T, { inputmode: 'decimal', placeholder: '0.00', class: 'big' }),
    field('note', 'What is it for?', { maxlength: L.NOTE_MAX, placeholder: 'Dinner on Friday' }, h('p', { class: 'hint' }, 'Optional. Anyone with the link can read it.')),
    field('to', 'Pay to', { placeholder: '0x…', spellcheck: 'false', class: 'mono' }, h('button', { class: 'textbtn', type: 'button', onclick: () => {
      say('to', '');
      if (!W.wallets().length) return say('to', 'No wallet found in this browser. Paste your address instead.');
      fillSlot.replaceChildren(pickWallet(async (p) => { try { f.elements.to.value = L.checksum(await W.connect(p)); } catch (e) { say('to', W.explain(e)); } }));
    } }, 'Use my wallet address')),
    fillSlot,
    h('button', { class: 'btn main', type: 'submit' }, 'Write the chit'));
  const mine = store.all().filter((x) => x.mine).map((x) => ({ ...x, r: L.decodeRequest(x.code) })).filter((x) => x.r);
  app.replaceChildren(
    h('div', { class: 'intro' }, h('p', { class: 'lead' }, 'Ask for ', T, ' with a link.'), h('p', null, 'Write the amount, send the link or show the QR code. The payer confirms in their own wallet, and the slip turns into a receipt you can check on-chain.')),
    slip('white', 'Payment request', null, f),
    mine.length > 0 && h('section', { class: 'book' }, h('h2', null, 'Your chits on this device'), h('ul', null, mine.map((x) => h('li', null, h('a', { href: '/r/' + x.code, 'data-nav': true }, h('b', null, L.formatWei(x.r.wei) + ' ' + T), h('span', null, x.r.note || 'No note'), h('em', { class: x.tx ? 'ok' : '' }, x.tx ? 'Paid' : 'Open')))))) || '');
}

// 2. The requester's copy: share it and wait for the money
function requestView(r) {
  const url = link(r.code), my = view;
  const status = h('p', { class: 'status', role: 'status' }, 'Looking for a payment…');
  app.replaceChildren(slip('white', 'Payment request', L.serial(r.code), amount(r.wei), r.note && h('p', { class: 'note' }, r.note), qr(url),
    h('p', { class: 'url' }, url),
    h('div', { class: 'actions' }, copyBtn(url, 'Copy link'), navigator.share && h('button', { class: 'btn', type: 'button', onclick: () => navigator.share({ title: `Payment request for ${L.formatWei(r.wei)} ${T}`, url }).catch(() => {}) }, 'Share')),
    h('dl', null, row('Pay to', addr(r.to)), row('Written', when(r.at))), status),
    h('p', { class: 'after' }, h('a', { href: '/', 'data-nav': true }, 'Write another chit')));
  const saved = store.get(r.code)?.tx;
  if (saved) return void history.replaceState(null, '', `/p/${r.code}/${saved}`) || render();
  const look = async () => {
    let wait = 12000;
    try {
      const used = new Set(store.all().filter((x) => x.tx && x.code !== r.code).map((x) => x.tx));
      const hit = document.hidden ? null : await L.findPayment(r, used);
      if (my !== view) return;
      if (hit) { store.put(r.code, { tx: hit.hash }); history.replaceState(null, '', `/p/${r.code}/${hit.hash}`); return render(true); }
      status.textContent = 'Not paid yet. This page checks every few seconds.';
    } catch { if (my !== view) return; wait = 30000; status.textContent = 'Could not reach the explorer. Trying again shortly.'; }
    timer = setTimeout(look, wait);
  };
  look();
}

// 3. The payer's copy
function payView(r) {
  const my = view, done = store.get(r.code)?.tx;
  if (done) { history.replaceState(null, '', `/p/${r.code}/${done}`); return render(); }
  const msg = h('p', { class: 'status', role: 'status' }), slot = h('div');
  const pay = async (p) => {
    btn.disabled = true;
    try {
      msg.textContent = 'Checking whether this was already paid…';
      const paid = await L.findPayment(r).catch(() => null);
      if (my !== view) return;
      if (paid && !confirmTwice) { confirmTwice = true; btn.disabled = false; btn.textContent = 'Pay anyway'; msg.replaceChildren('A payment of this exact amount already reached this address. ', h('a', { href: `/p/${r.code}/${paid.hash}`, 'data-nav': true }, 'See the receipt')); return; }
      msg.textContent = 'Open your wallet to connect.';
      const from = await W.connect(p);
      await W.useChain(p);
      msg.textContent = 'Check the amount and address in your wallet, then confirm.';
      const tx = await W.send(p, from, r);
      if (!/^0x[0-9a-f]{64}$/i.test(tx)) throw new Error('The wallet did not return a transaction. Check its activity list before paying again.');
      store.put(r.code, { tx });
      if (my === view) { history.replaceState(null, '', `/p/${r.code}/${tx}`); render(true); }
    } catch (e) { if (my === view) { msg.textContent = W.explain(e); btn.disabled = false; } }
  };
  let confirmTwice = false;
  const btn = h('button', { class: 'btn main', type: 'button', onclick: () => {
    if (!W.wallets().length) {
      slot.replaceChildren(h('div', { class: 'help' }, h('p', null, 'No wallet in this browser. On a phone, open this link in the browser inside your wallet app. On a computer, install a wallet extension and reload.'),
        h('div', { class: 'actions' }, h('a', { class: 'btn', href: `https://metamask.app.link/dapp/${location.host}${location.pathname}` }, 'Open in MetaMask'), copyBtn(link(r.code), 'Copy link'))));
      return;
    }
    slot.replaceChildren(pickWallet(pay));
  } }, `Pay ${L.formatWei(r.wei)} ${T}`);
  app.replaceChildren(slip('yellow', 'Please pay', L.serial(r.code), amount(r.wei), r.note && h('p', { class: 'note' }, r.note),
    h('dl', null, row('Pay to', addr(r.to)), row('Written', when(r.at)), row('Network', L.CHAIN.name)), btn, slot, msg),
    h('p', { class: 'after' }, 'Only pay people you know. Payments cannot be reversed. Need test coins? ', ext(L.CHAIN.faucet, 'Use the faucet'), '.'));
}

// 4. The receipt, checked against the chain every time it is opened
function receiptView(r, hash, fresh) {
  const my = view, url = link(r.code, hash);
  const box = h('div', { class: 'result', role: 'status' }, h('p', { class: 'status' }, 'Checking the payment on-chain…'));
  const el = slip('pink', 'Receipt', L.serial(r.code), amount(r.wei), r.note && h('p', { class: 'note' }, r.note), box);
  app.replaceChildren(el, h('p', { class: 'after' }, h('a', { href: '/', 'data-nav': true }, 'Write a chit')));
  const txLink = () => ext(`${L.CHAIN.explorer}/tx/${hash}`, hash.slice(0, 10) + '…' + hash.slice(-8));
  let tries = 0;
  const look = async () => {
    let c; try { c = await L.checkTx(r, hash); } catch { c = { state: 'offline' }; }
    if (my !== view) return;
    tries++;
    if (c.state === 'paid') {
      el.querySelector('h1').textContent = 'Receipt';
      const long = L.formatWei(r.wei).length > 5;
      el.querySelector('.amount').after(h('div', { class: 'stamp' + (fresh ? ' hit' : '') + (long ? ' below' : ''), 'aria-hidden': 'true' }, 'Paid'));
      box.replaceChildren(h('dl', null, row('Paid', when(c.time)), row('From', addr(c.from)), row('To', addr(r.to)), row('Block', c.block.toLocaleString('en-GB')), row('Transaction', txLink())),
        h('p', { class: 'hint' }, 'Checked just now: the address, amount and time on-chain match this request.'), h('div', { class: 'actions' }, copyBtn(url, 'Copy receipt link')));
      return;
    }
    const bad = { failed: 'This transaction failed, so the request is not paid.', mismatch: 'This transaction does not match the request. Do not treat it as a receipt.' }[c.state];
    if (bad) {
      el.classList.replace('pink', 'white'); el.querySelector('h1').textContent = 'Not paid';
      if (store.get(r.code)?.tx === hash) store.put(r.code, { tx: null });
      return box.replaceChildren(h('p', { class: 'status' }, bad), h('dl', null, row('Transaction', txLink())), h('div', { class: 'actions' }, h('a', { class: 'btn', href: '/p/' + r.code, 'data-nav': true }, 'Open the request')));
    }
    el.querySelector('h1').textContent = 'Payment sent';
    box.replaceChildren(h('p', { class: 'status' }, c.state === 'offline' ? 'Could not reach the network. Trying again shortly.' : c.state === 'unknown' && tries > 6 ? 'The network has no record of this transaction yet. Check your wallet.' : 'Waiting for the next block. This usually takes about 10 seconds.'), h('dl', null, row('Transaction', txLink())));
    timer = setTimeout(look, tries > 20 ? 15000 : 4000);
  };
  look();
}

function render(fresh) {
  view++; clearTimeout(timer);
  const [, kind, code, tx] = location.pathname.split('/');
  if (!kind) { document.title = 'Chit: payment links for QMS Testnet'; return writeView(); }
  const r = (kind === 'p' || kind === 'r') && code ? L.decodeRequest(code) : null;
  if (!r || (tx && !/^0x[0-9a-fA-F]{64}$/.test(tx))) {
    document.title = 'Chit: link not readable';
    return app.replaceChildren(slip('white', 'This link is not readable', null, h('p', null, 'Part of it may be missing. Ask for the link again, and copy all of it.'), h('div', { class: 'actions' }, h('a', { class: 'btn', href: '/', 'data-nav': true }, 'Write a chit'))));
  }
  document.title = `${L.formatWei(r.wei)} ${T}: Chit`;
  if (kind === 'r') requestView(r); else if (tx) receiptView(r, tx.toLowerCase(), fresh === true); else payView(r);
}
addEventListener('popstate', () => render());
document.addEventListener('click', (e) => {
  const a = e.target.closest?.('a[data-nav]');
  if (a && !e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) { e.preventDefault(); go(a.getAttribute('href')); }
});
render();
