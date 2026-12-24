import * as D from './dex.js';
import * as W from './wallet.js';
import * as L from './lib.js';
import { ui } from './ui.js';
const { h, ext, row, slip, pickWallet } = ui;

const BPS = 100; // 1% below the quoted amount at most, otherwise the transaction reverts
const GAS_KEEP = 10n ** 16n; // keep 0.01 tQMS for fees when using the whole balance
const me = { p: null, who: null }; // the connected wallet, for this visit only
const txLink = (hash) => ext(`${L.CHAIN.explorer}/tx/${hash}`, hash.slice(0, 10) + '…' + hash.slice(-8));
const show = (v, t) => `${D.short(v, t.dec)} ${t.sym}`;

function connectRow(after) {
  const box = h('div', { class: 'who' }), err = h('p', { class: 'err', role: 'alert' });
  const draw = () => {
    if (me.who) return box.replaceChildren(h('p', { class: 'hint' }, `Connected: ${me.who.slice(0, 6)}…${me.who.slice(-4)}`));
    box.replaceChildren(h('button', { class: 'textbtn', type: 'button', onclick: () => {
      if (!W.wallets().length) { err.textContent = 'No wallet in this browser. Open this page in your wallet app, or install a wallet extension.'; return; }
      const slot = pickWallet(async (p) => {
        err.textContent = '';
        try { me.who = L.checksum(await W.connect(p)); me.p = p; draw(); after(); } catch (e) { err.textContent = W.explain(e); }
      });
      if (!me.who) box.append(slot);
    } }, 'Connect wallet'), err);
  };
  draw();
  return box;
}

// Shared path for every trade: right account, right network, enough funds, exact approval, dry run, send.
async function run({ say, alive, needs, build }) {
  const [now] = await me.p.request({ method: 'eth_requestAccounts' });
  if (now?.toLowerCase() !== me.who.toLowerCase()) { me.p = me.who = null; throw new Error('The account in your wallet changed. Reload the page and connect again.'); }
  await W.useChain(me.p);
  for (const n of needs) {
    const bal = n.lp ? n.bal : await D.balance(n.t, me.who);
    if (bal < n.amount) throw new Error(`You need ${show(n.amount, n.t)} but this account has ${show(bal, n.t)}.`);
    if (n.t.native) continue;
    if ((await D.allowance(n.addr ?? n.t.addr, me.who)) < n.amount) {
      say(`First, allow Qwap to use exactly ${show(n.amount, n.t)}. Confirm in your wallet.`);
      const a = await W.sendTx(me.p, me.who, D.approveTx(n.addr ?? n.t.addr, n.amount));
      say('Waiting for the approval to be confirmed…');
      await D.mined(a, alive);
    }
  }
  const tx = await build();
  try { await D.simulate(tx, me.who); } catch { throw new Error('This would fail right now, so nothing was sent. The price may have moved: check the new amounts and try again.'); }
  if (!alive()) return null;
  say('Check the details in your wallet, then confirm.');
  const hash = await W.sendTx(me.p, me.who, tx);
  say('Sent. Waiting for the next block…');
  await D.mined(hash, alive);
  return hash;
}
const done = (root, title, lines, hash, again) => {
  root.replaceChildren(slip('pink', title, null, h('div', { class: 'stamp', 'aria-hidden': 'true' }, 'Done'), h('dl', { class: 'roomy' }, lines, row('Transaction', txLink(hash))), h('div', { class: 'actions' }, h('button', { class: 'btn', type: 'button', onclick: again }, 'Do another'))));
  scrollTo(0, 0);
};
const amountField = (id, label, onInput, extra) => {
  const input = h('input', { id, inputmode: 'decimal', autocomplete: 'off', placeholder: '0.0', class: 'big', oninput: onInput });
  const bal = h('p', { class: 'hint bal' });
  return { input, bal, el: h('div', { class: 'field' }, h('label', { for: id }, label), h('div', { class: 'pair' }, input, extra), bal) };
};
const pick = (id, label, list, value, on) => {
  const s = h('select', { id, 'aria-label': label, onchange: on }, list.map((t) => h('option', { value: t.sym }, t.sym)));
  s.value = value;
  return s;
};

export function swapView(alive) {
  const root = h('div');
  const start = () => {
    let q = null, seq = 0, timer = 0, busy = false;
    const from = pick('from', 'Token you pay', D.TOKENS, 'tQMS', () => { if (from.value === to.value) to.value = D.TOKENS.find((t) => t.sym !== from.value).sym; refresh(); });
    const to = pick('to', 'Token you get', D.TOKENS, 'USDC', () => { if (from.value === to.value) from.value = D.TOKENS.find((t) => t.sym !== to.value).sym; refresh(); });
    const F = amountField('pay', 'You pay', () => { clearTimeout(timer); timer = setTimeout(update, 250); }, from);
    const out = h('output', { class: 'big', for: 'pay' }, '0.0');
    const info = h('dl', { class: 'quote' }), msg = h('p', { class: 'status', role: 'status' });
    const btn = h('button', { class: 'btn main', type: 'button', disabled: true, onclick: go }, 'Swap');
    const say = (m) => (msg.textContent = m);

    async function update() {
      const mine = ++seq, a = D.token(from.value), b = D.token(to.value);
      q = null; btn.disabled = true; info.replaceChildren(); out.textContent = '0.0'; say('');
      if (!F.input.value.trim()) return;
      const amount = D.parseUnits(F.input.value, a.dec);
      if (!amount) return say(`Enter an amount above zero with at most ${a.dec} decimals.`);
      try {
        const r = await D.quote(a, b, amount);
        if (mine !== seq || !alive()) return;
        if (!r) return say('There is no Qwap pool for this amount and pair.');
        q = { ...r, a, b, amount, min: D.less(r.out, BPS) };
        out.textContent = D.short(r.out, b.dec);
        info.replaceChildren(row('At least', show(q.min, b)), row('Fee and price impact', h('span', { class: r.cost > 0.05 ? 'warn' : '' }, (r.cost * 100).toFixed(2) + '%')), row('Route', r.path.length > 2 ? `${a.sym} → tQMS → ${b.sym}` : `${a.sym} → ${b.sym}`));
        if (r.cost > 0.05) say('This trade is large for the pool, so you lose more than 5% of its value.');
        btn.disabled = busy || !me.who;
        if (!me.who) say('Connect your wallet to swap.');
      } catch { if (mine === seq && alive()) say('Could not read the pools. Check your connection and change the amount to retry.'); }
    }
    async function refresh() {
      F.bal.replaceChildren();
      update();
      if (!me.who) return;
      const a = D.token(from.value), bal = await D.balance(a, me.who).catch(() => null);
      if (bal === null || !alive() || a.sym !== from.value) return;
      const all = a.native ? (bal > GAS_KEEP ? bal - GAS_KEEP : 0n) : bal;
      F.bal.replaceChildren(`Balance ${show(bal, a)} `, all > 0n ? h('button', { class: 'textbtn', type: 'button', onclick: () => { F.input.value = D.formatUnits(all, a.dec); update(); } }, 'Use all') : '');
    }
    async function go() {
      const t = q; if (!t || !me.who || busy) return;
      busy = true; btn.disabled = F.input.disabled = from.disabled = to.disabled = true;
      try {
        const hash = await run({ say, alive, needs: [{ t: t.a, amount: t.amount }], build: () => D.swapTx(t.a, t.b, t.amount, t.min, t.path, me.who) });
        if (hash && alive()) done(root, 'Swapped', [row('Paid', show(t.amount, t.a)), row('Received', `at least ${show(t.min, t.b)}`)], hash, start);
      } catch (e) {
        if (!alive()) return;
        busy = false; F.input.disabled = from.disabled = to.disabled = false; await update(); say(W.explain(e));
      }
    }
    root.replaceChildren(slip('green', 'Swap', null, connectRow(refresh), F.el,
      h('div', { class: 'field' }, h('span', { class: 'lab' }, 'You get about'), h('div', { class: 'pair' }, out, to)), info, btn, msg),
    h('p', { class: 'after' }, 'Swaps run on Qwap’s testnet contracts. Chit adds no fee. Prices are test prices.'));
    refresh();
  };
  start();
  return root;
}

export function poolView(alive) {
  const root = h('div');
  const pools = D.TOKENS.filter((t) => !t.native), Q = D.token('tQMS'), LP = { sym: 'pool shares', dec: 18 };
  const start = () => {
    let p = null, busy = false, bals = null;
    const tok = pick('tok', 'Token to pair with tQMS', pools, 'USDC', refresh);
    const A = amountField('qms', 'tQMS to add', () => sync('q'), h('span', { class: 'unit' }, 'tQMS'));
    const B = amountField('tokamt', 'Token to add', () => sync('t'), tok);
    const msg = h('p', { class: 'status', role: 'status' }), mine = h('div'), info = h('dl', { class: 'quote' });
    const say = (m) => (msg.textContent = m);
    const btn = h('button', { class: 'btn main', type: 'button', disabled: true, onclick: add }, 'Add liquidity');
    const amounts = () => ({ qms: D.parseUnits(A.input.value, 18), tok: D.parseUnits(B.input.value, D.token(tok.value).dec) });

    function sync(side) {
      const t = D.token(tok.value); say('');
      if (p && side === 'q') { const v = D.parseUnits(A.input.value, 18); B.input.value = v ? D.formatUnits((v * p.ra) / p.rb, t.dec) : ''; }
      if (p && side === 't') { const v = D.parseUnits(B.input.value, t.dec); A.input.value = v ? D.formatUnits((v * p.rb) / p.ra, 18) : ''; }
      const a = amounts();
      btn.disabled = busy || !me.who || !a.qms || !a.tok;
      if (!me.who && A.input.value) say('Connect your wallet to add liquidity.');
      else if (A.input.value && a.qms && !a.tok) say('That is too little for this pool. Try a larger amount.');
      info.replaceChildren(...(p ? [row('Pool price', `1 tQMS = ${D.short((10n ** 18n * p.ra) / p.rb, t.dec)} ${t.sym}`)] : []), ...(p && a.qms ? [row('Your share', ((Number(a.qms) / Number(p.rb + a.qms)) * 100).toPrecision(3) + '% of the pool')] : []));
    }
    async function refresh() {
      const t = D.token(tok.value);
      A.bal.replaceChildren(); B.bal.replaceChildren(); mine.replaceChildren(); p = null; btn.disabled = true;
      try {
        const got = me.who ? await D.position(t, me.who) : await D.poolOf(t);
        if (!alive() || t.sym !== tok.value) return;
        p = got; sync('q');
        if (!me.who) return;
        bals = await Promise.all([D.balance(Q, me.who), D.balance(t, me.who)]);
        if (!alive() || t.sym !== tok.value) return;
        A.bal.textContent = `Balance ${show(bals[0], Q)}`; B.bal.textContent = `Balance ${show(bals[1], t)}`;
        if (p.bal > 0n) mine.replaceChildren(position(t, p));
      } catch { if (alive()) say('Could not read the pool. Check your connection and reload.'); }
    }
    const lock = (on) => { busy = on; [A.input, B.input, tok, btn].forEach((e) => (e.disabled = on)); mine.querySelectorAll('button').forEach((b) => (b.disabled = on)); };
    async function act(job, title, lines) {
      if (busy || !me.who) return;
      lock(true);
      try { const hash = await run({ say, alive, ...job }); if (hash && alive()) done(root, title, lines, hash, start); }
      catch (e) { if (alive()) { lock(false); await refresh(); say(W.explain(e)); } }
    }
    function add() {
      const t = D.token(tok.value), a = amounts(); if (!a.qms || !a.tok) return;
      act({ needs: [{ t: Q, amount: a.qms + GAS_KEEP / 10n }, { t, amount: a.tok }], build: () => D.addTx(t, a.tok, a.qms, BPS, me.who) }, 'Liquidity added', [row('Added', 'about ' + show(a.qms, Q)), row('And', 'about ' + show(a.tok, t))]);
    }
    function position(t, pos) {
      const out = (pct) => () => {
        const f = (v) => (v * BigInt(pct)) / 100n, liq = f(pos.bal);
        act({ needs: [{ t: LP, lp: true, addr: pos.lp, bal: pos.bal, amount: liq }], build: () => D.removeTx(t, liq, f(pos.tok), f(pos.qms), BPS, me.who) }, 'Liquidity removed', [row('Returned', 'about ' + show(f(pos.qms), Q)), row('And', 'about ' + show(f(pos.tok), t))]);
      };
      return h('section', { class: 'mine' }, h('h2', null, `Your ${t.sym} pool`), h('p', null, `${show(pos.qms, Q)} and ${show(pos.tok, t)}`),
        h('div', { class: 'actions' }, h('button', { class: 'btn', type: 'button', onclick: out(50) }, 'Remove half'), h('button', { class: 'btn', type: 'button', onclick: out(100) }, 'Remove all')));
    }
    root.replaceChildren(slip('green', 'Add liquidity', null, connectRow(refresh), A.el, B.el, info, btn, msg, mine),
      h('p', { class: 'after' }, 'You add both tokens to a Qwap pool and earn a part of its swap fees. If prices move, you can get back less of one token and more of the other.'));
    refresh();
  };
  start();
  return root;
}
