// Dry-runs every trade against the live testnet with eth_call. Nothing is sent.
import { keccak_256 } from '@noble/hashes/sha3.js';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';
import { execFileSync } from 'node:child_process';
globalThis.fetch = async (u, o) => { const b = execFileSync('curl', ['-sS', '-m', '20', u, ...(o?.body ? ['-H', 'content-type: application/json', '--data-raw', o.body] : [])]).toString(); return { ok: true, status: 200, json: async () => JSON.parse(b) }; };
const L = await import('../src/lib.js'), D = await import('../src/dex.js');
const who = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed', T = D.token;
const w = (x) => x.replace('0x', '').toLowerCase().padStart(64, '0');
const k = (a, slot) => bytesToHex(keccak_256(hexToBytes(w(a) + (slot.length === 64 ? slot : w(slot)))));
const big = '0x' + 'f'.repeat(30).padStart(64, '0');
// Find each token's balance and allowance storage slots, then pretend this account is funded and approved.
const over = { [who]: { balance: '0x' + (10n ** 23n).toString(16) } };
const call = (to, data, ov) => L.rpc('eth_call', [{ to, data }, 'latest', ov]);
async function fund(addr) {
  const sd = {};
  for (const [kind, data] of [['b', D.encode('0x70a08231', who)], ['a', D.encode('0xdd62ed3e', who, D.ROUTER)]]) {
    let hit = null;
    for (let s = 0; s < 12 && !hit; s++) {
      const slot = '0x' + (kind === 'b' ? k(who, s.toString(16)) : k(D.ROUTER, k(who, s.toString(16))));
      if ((await call(addr, data, { [addr]: { stateDiff: { [slot]: big } } })) === big) hit = slot;
    }
    if (!hit) throw new Error(kind + ' slot not found ' + addr);
    sd[hit] = big;
  }
  over[addr] = { stateDiff: sd };
}
for (const t of D.TOKENS.filter((t) => !t.native)) { await fund(t.addr); await fund((await D.poolOf(t)).lp); }
const run = async (tx) => (await L.rpc('eth_call', [{ from: who, to: tx.to, data: tx.data, value: '0x' + tx.value.toString(16) }, 'latest', over])).slice(2).match(/.{64}/g).map((x) => BigInt('0x' + x));
const amt = { tQMS: '1', USDC: '1', USDT: '1', WETH: '0.0005', WBTC: '0.00002' };
for (const a of D.TOKENS) for (const b of D.TOKENS) if (a !== b) {
  const x = D.parseUnits(amt[a.sym], a.dec), q = await D.quote(a, b, x);
  try { const o = await run(await D.swapTx(a, b, x, D.less(q.out, 100), q.path, who)); console.log('swap', a.sym, b.sym, D.short(q.out, b.dec), D.short(o.at(-1), b.dec), q.path.length - 1 + ' hop', (q.cost * 100).toFixed(2) + '%'); }
  catch (e) { console.log('FAIL', a.sym, b.sym, e.message); process.exitCode = 1; }
}
for (const t of D.TOKENS.filter((t) => !t.native)) {
  const p = await D.poolOf(t), qms = 10n ** 18n, tok = (qms * p.ra) / p.rb;
  try { const o = await run(await D.addTx(t, tok, qms, 100, who)); console.log('add', t.sym, D.short(o[0], t.dec), D.short(o[1], 18)); } catch (e) { console.log('FAIL add', t.sym, e.message); process.exitCode = 1; }
  const pos = await D.position(t, who); console.log('  real position', D.short(pos.qms, 18), D.short(pos.tok, t.dec));
  const liq = 10n ** 12n, f = (v) => (v * liq) / pos.supply;
  try { const o = await run(await D.removeTx(t, liq, f(p.ra), f(p.rb), 100, who)); console.log('remove', t.sym, f(p.ra), f(p.rb), '->', o[0], o[1]); } catch (e) { console.log('FAIL rem', t.sym, e.message); process.exitCode = 1; }
}
