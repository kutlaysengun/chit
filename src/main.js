import qrcode from 'qrcode-generator';
import * as L from './lib.js';
import * as W from './wallet.js';
import { ui } from './ui.js';
import { swapView, poolView } from './trade.js';

const app = document.getElementById('app');
const T = 'tQMS';
let timer = 0, view = 0;

const { h, ext, row, addr, slip, pickWallet } = ui;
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
const amount = (wei) => h('p', { class: 'amount' }, h('b', null, L.formatWei(wei)), ' ', h('span', null, T));


// 1. Write a request
function writeView() {
  const field = (id, label, props, hint) => h('div', { class: 'field' }, h('label', { for: id }, label), h('input', { id, name: id, autocomplete: 'off', ...props }), hint, h('p', { class: 'err', id: id + '-e', role: 'alert' }));
  const fillSlot = h('div'), shareLine = h('p', { class: 'hint', role: 'status' });
  const share = () => {
    const n = Number(f.elements.people.value), wei = L.parseAmount(f.elements.amount.value);
    shareLine.textContent = n > 1 && wei ? `Each person pays ${L.formatWei(L.shareOf(wei, n))} ${T}.` : '';
  };
  const say = (id, m) => { f.querySelector(`#${id}-e`).textContent = m; f.elements[id].setAttribute('aria-invalid', m ? 'true' : 'false'); };
  const f = h('form', { novalidate: true, onsubmit: (e) => {
    e.preventDefault();
    const to = L.parseAddress(f.elements.to.value), wei = L.parseAmount(f.elements.amount.value);
    say('amount', wei === null ? 'Enter an amount above zero, such as 2.5.' : '');
    say('to', to ? '' : 'This is not a valid address. Copy it again from your wallet.');
    if (wei === null) return f.elements.amount.focus();
    if (!to) return f.elements.to.focus();
    const people = Number(f.elements.people.value) || 1;
    const code = L.encodeRequest({ to, wei: L.shareOf(wei, people), at: Math.floor(Date.now() / 1000), note: f.elements.note.value, people });
    store.put(code, { mine: true });
    go('/r/' + code);
  } },
    field('amount', 'Amount in ' + T, { inputmode: 'decimal', placeholder: '0.00', class: 'big', oninput: () => share() }),
    h('div', { class: 'field' }, h('label', { for: 'people' }, 'Who pays?'), h('select', { id: 'people', name: 'people', onchange: () => share() },
      h('option', { value: 1 }, 'One person'), Array.from({ length: L.MAX_PEOPLE - 1 }, (_, i) => h('option', { value: i + 2 }, `Split between ${i + 2} people`))), shareLine),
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
    mine.length > 0 && h('section', { class: 'book' }, h('h2', null, 'Your chits on this device'), h('ul', null, mine.map((x) => h('li', null, h('a', { href: '/r/' + x.code, 'data-nav': true }, h('b', null, L.formatWei(x.r.wei) + ' ' + T + (x.r.people > 1 ? ' × ' + x.r.people : '')), h('span', null, x.r.note || 'No note'), h('em', { class: x.tx ? 'ok' : '' }, x.tx ? 'Paid' : 'Open')))))) || '');
}

// 2. The requester's copy: share it and wait for the money
function requestView(r) {
  const url = link(r.code), my = view;
  const status = h('p', { class: 'status', role: 'status' }, 'Looking for a payment…'), tally = h('div');
  app.replaceChildren(slip('white', r.people > 1 ? 'Split bill' : 'Payment request', L.serial(r.code), amount(r.wei), r.people > 1 && h('p', { class: 'each' }, `each, from ${r.people} people`), r.note && h('p', { class: 'note' }, r.note), qr(url),
    h('p', { class: 'url' }, url),
    h('div', { class: 'actions' }, copyBtn(url, 'Copy link'), navigator.share && h('button', { class: 'btn', type: 'button', onclick: () => navigator.share({ title: `Payment request for ${L.formatWei(r.wei)} ${T}`, url }).catch(() => {}) }, 'Share')),
    h('dl', null, row('Pay to', addr(r.to)), row('Written', when(r.at))), status, tally),
    h('p', { class: 'after' }, h('a', { href: '/', 'data-nav': true }, 'Write another chit')));
  const saved = store.get(r.code)?.tx;
  if (saved && r.people === 1) return void history.replaceState(null, '', `/p/${r.code}/${saved}`) || render();
  const look = async () => {
    let wait = 12000;
    try {
      const used = new Set(store.all().filter((x) => x.tx && x.code !== r.code).map((x) => x.tx));
      if (r.people > 1) {
        if (!document.hidden) {
          const paid = await L.findPayments(r, r.people);
          if (my !== view) return;
          showTally(tally, r, paid);
          status.textContent = paid.length >= r.people ? 'Everyone has paid.' : `${paid.length} of ${r.people} paid. This page checks every few seconds.`;
          if (paid.length >= r.people) { store.put(r.code, { tx: 'all' }); return; }
        }
        timer = setTimeout(look, wait);
        return;
      }
      const hit = document.hidden ? null : await L.findPayment(r, used);
      if (my !== view) return;
      if (hit) { store.put(r.code, { tx: hit.hash }); history.replaceState(null, '', `/p/${r.code}/${hit.hash}`); return render(true); }
      status.textContent = 'Not paid yet. This page checks every few seconds.';
    } catch { if (my !== view) return; wait = 30000; status.textContent = 'Could not reach the explorer. Trying again shortly.'; }
    timer = setTimeout(look, wait);
  };
  look();
}

function showTally(box, r, paid) {
  box.replaceChildren(h('ol', { class: 'tally', 'aria-label': 'Payments received' }, Array.from({ length: r.people }, (_, i) => {
    const p = paid[paid.length - 1 - i]; // oldest first
    return h('li', { class: p ? 'in' : '' }, h('span', null, p ? p.from.slice(0, 6) + '…' + p.from.slice(-4) : 'Not paid yet'), p && h('a', { href: `/p/${r.code}/${p.hash}`, 'data-nav': true }, 'Receipt'));
  })));
}

// 3. The payer's copy
function payView(r) {
  const my = view, done = store.get(r.code)?.tx;
  if (done) { history.replaceState(null, '', `/p/${r.code}/${done}`); return render(); }
  const msg = h('p', { class: 'status', role: 'status' }), slot = h('div'), tally = h('div');
  if (r.people > 1) L.findPayments(r, r.people).then((p) => { if (my === view) showTally(tally, r, p); }).catch(() => {});
  const group = r.people > 1;
  const pay = async (p) => {
    btn.disabled = true;
    try {
      msg.textContent = 'Open your wallet to connect.';
      const from = await W.connect(p);
      msg.textContent = 'Checking whether this was already paid…';
      const all = await L.findPayments(r, r.people).catch(() => []);
      const paid = group ? (all.length >= r.people ? all[0] : all.find((x) => x.from.toLowerCase() === from.toLowerCase())) : all[0];
      const share = await L.freeShare(r);
      if (my !== view) return;
      if (share < 0) { btn.remove(); msg.replaceChildren(group ? 'All shares of this bill are already paid. ' : 'This request is already paid, and it cannot be paid twice. ', paid ? h('a', { href: `/p/${r.code}/${paid.hash}`, 'data-nav': true }, 'See the receipt') : ''); return; }
      if (paid && !confirmTwice) { confirmTwice = true; btn.disabled = false; btn.textContent = 'Pay anyway'; msg.replaceChildren(!group ? 'A payment of this exact amount already reached this address. ' : all.length >= r.people ? 'All shares of this bill are already paid. ' : 'You already paid your share from this account. ', h('a', { href: `/p/${r.code}/${paid.hash}`, 'data-nav': true }, 'See the receipt')); return; }
      await W.useChain(p);
      const t = L.payTx(r, share);
      await L.dryRun(from, t);
      msg.textContent = `Your wallet shows the ChitPay contract, ${L.checksum(L.PAY).slice(0, 6)}…${L.checksum(L.PAY).slice(-4)}. Check that and the amount, then confirm.`;
      const tx = await W.sendTx(p, from, t);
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
  app.replaceChildren(slip('yellow', group ? 'Pay your share' : 'Please pay', L.serial(r.code), amount(r.wei), group && h('p', { class: 'each' }, `your share of a bill split between ${r.people} people`), r.note && h('p', { class: 'note' }, r.note),
    h('dl', null, row('Pay to', addr(r.to)), row('Written', when(r.at)), row('Network', L.CHAIN.name), row('Paid through', ext(`${L.CHAIN.explorer}/address/${L.PAY}`, 'ChitPay contract'))), btn, slot, msg, tally),
    h('p', { class: 'after' }, 'Only pay people you know. Payments cannot be reversed. Need test coins? ', ext(L.CHAIN.faucet, 'Use the faucet'), '.'));
}

// 4. The receipt, checked against the chain every time it is opened
function receiptView(r, hash, fresh) {
  const my = view, url = link(r.code, hash);
  const box = h('div', { class: 'result', role: 'status' }, h('p', { class: 'status' }, 'Checking the payment on-chain…'));
  const el = slip('pink', 'Receipt', L.serial(r.code), amount(r.wei), r.people > 1 && h('p', { class: 'each' }, `one share of a bill split between ${r.people} people`), r.note && h('p', { class: 'note' }, r.note), box);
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
        h('p', { class: 'hint' }, c.byContract ? 'Checked just now: the request number, address and amount on-chain match this request.' : 'Checked just now: the address, amount and time on-chain match this request.'), h('div', { class: 'actions' }, copyBtn(url, 'Copy receipt link'), r.people > 1 && h('a', { class: 'btn', href: '/r/' + r.code, 'data-nav': true }, 'See who paid')));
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
  const mark = (path) => document.querySelectorAll('.tabs a').forEach((a) => (a.getAttribute('href') === path ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  mark(kind ? '' : '/');
  if (!kind) { document.title = 'Chit: payment links for QMS Testnet'; return writeView(); }
  if (kind === 'swap' || kind === 'pool') {
    document.title = kind === 'swap' ? 'Swap: Chit' : 'Pool: Chit';
    const my = view, alive = () => my === view;
    mark('/' + kind);
    return app.replaceChildren(kind === 'swap' ? swapView(alive) : poolView(alive));
  }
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
