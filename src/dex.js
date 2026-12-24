import { rpc, checksum } from './lib.js';

// Qwap on QMS Testnet: addresses from testnet.qwap.xyz, checked on-chain. Standard Uniswap V2 interface.
export const ROUTER = '0x59Ca63b6C1e0B42377edB27d93AA9c1a211f1cb1';
const FACTORY = '0x2654735749D263ae355565a448d75c7D4184646b';
const WQMS = '0x9AA510295aC664A3d5A3182a3eFe959DE2B12c34';
export const TOKENS = [
  { sym: 'tQMS', native: true, addr: WQMS, dec: 18 },
  { sym: 'USDC', addr: '0xDd4D61DF875cc613E1372c78827a5F4C2741bf11', dec: 6 },
  { sym: 'USDT', addr: '0x5D1386fC130143F92511bC2D18124D3E414ed429', dec: 6 },
  { sym: 'WETH', addr: '0x43D7c8434A5290a32C8725224870ad6f85132a31', dec: 18 },
  { sym: 'WBTC', addr: '0x5eBfE302200a5b22E182a5C0D10444Fe44b2A678', dec: 8 },
];
export const token = (s) => TOKENS.find((t) => t.sym === s);

const word = (x) => (typeof x === 'bigint' ? x.toString(16) : x.slice(2).toLowerCase()).padStart(64, '0');
export const encode = (sel, ...args) => {
  let head = '', tail = '';
  for (const a of args) {
    if (Array.isArray(a)) { head += word(BigInt(args.length * 32 + tail.length / 2)); tail += word(BigInt(a.length)) + a.map(word).join(''); } else head += word(a);
  }
  return sel + head + tail;
};
const words = (hex) => (hex.slice(2).match(/.{64}/g) ?? []).map((w) => BigInt('0x' + w));
const call = async (to, data, extra) => words(await rpc('eth_call', [{ to, data, ...extra }, 'latest']));

export function parseUnits(s, dec) {
  s = String(s ?? '').trim().replace(',', '.');
  if (!/^(\d+\.?\d*|\.\d+)$/.test(s)) return null;
  const [i, f = ''] = s.split('.');
  if (f.length > dec || i.length > 27) return null;
  const v = BigInt((i || '0') + f.padEnd(dec, '0'));
  return v > 0n ? v : null;
}
export function formatUnits(v, dec) {
  const s = v.toString().padStart(dec + 1, '0'), f = s.slice(-dec).replace(/0+$/, '');
  return s.slice(0, -dec) + (f ? '.' + f : '');
}
// Six significant digits, always rounded down so a balance is never overstated.
export function short(v, dec) {
  const s = formatUnits(v, dec), [i, f] = s.split('.');
  if (!f || i.length >= 6) return i;
  const lead = i === '0' ? f.match(/^0*/)[0].length : 0, keep = i === '0' ? lead + 6 : 6 - i.length;
  const cut = f.slice(0, keep).replace(/0+$/, '');
  return i + (cut ? '.' + cut : '');
}

export async function balance(t, who) {
  return t.native ? BigInt(await rpc('eth_getBalance', [who, 'latest'])) : (await call(t.addr, encode('0x70a08231', who)))[0];
}
export const allowance = async (addr, who) => (await call(addr, encode('0xdd62ed3e', who, ROUTER)))[0];
export const approveTx = (addr, amount) => ({ to: addr, data: encode('0x095ea7b3', ROUTER, amount), value: 0n });
const deadline = async () => BigInt((await rpc('eth_getBlockByNumber', ['latest', false])).timestamp) + 1200n;
export const less = (v, bps) => (v * BigInt(10000 - bps)) / 10000n;

const pairs = new Map();
async function pool(a, b) {
  const key = [a, b].sort().join();
  if (!pairs.has(key)) {
    const [p] = await call(FACTORY, encode('0xe6a43905', a, b));
    pairs.set(key, p ? checksum('0x' + p.toString(16).padStart(40, '0')) : null);
  }
  const lp = pairs.get(key);
  if (!lp) return null;
  const [r0, r1] = await call(lp, '0x0902f1ac');
  return a.toLowerCase() < b.toLowerCase() ? { lp, ra: r0, rb: r1 } : { lp, ra: r1, rb: r0 };
}

// Best of the direct pool and the route through wrapped QMS.
export async function quote(from, to, amount) {
  const routes = [[from.addr, to.addr]];
  if (!from.native && !to.native) routes.push([from.addr, WQMS, to.addr]);
  const found = await Promise.all(routes.map(async (path) => {
    const hops = await Promise.all(path.slice(1).map((b, i) => pool(path[i], b)));
    if (hops.some((h) => !h || !h.ra || !h.rb)) return null;
    let out = amount, mid = Number(amount);
    for (const h of hops) { const x = out * 997n; out = (x * h.rb) / (h.ra * 1000n + x); mid *= Number(h.rb) / Number(h.ra); }
    return out > 0n ? { path, out, cost: Math.max(0, 1 - Number(out) / mid) } : null;
  }));
  return found.filter(Boolean).sort((a, b) => (a.out < b.out ? 1 : -1))[0] ?? null;
}
export async function swapTx(from, to, amount, min, path, who) {
  const dl = await deadline();
  if (from.native) return { to: ROUTER, value: amount, data: encode('0x7ff36ab5', min, path, who, dl) };
  return { to: ROUTER, value: 0n, data: encode(to.native ? '0x18cbafe5' : '0x38ed1739', amount, min, path, who, dl) };
}

export const poolOf = (t) => pool(t.addr, WQMS); // ra is the token, rb is QMS
export async function position(t, who) {
  const p = await poolOf(t);
  const [[bal], [supply]] = await Promise.all([call(p.lp, encode('0x70a08231', who)), call(p.lp, '0x18160ddd')]);
  return { ...p, bal, supply, tok: (p.ra * bal) / supply, qms: (p.rb * bal) / supply };
}
export async function addTx(t, tok, qms, bps, who) {
  return { to: ROUTER, value: qms, data: encode('0xf305d719', t.addr, tok, less(tok, bps), less(qms, bps), who, await deadline()) };
}
export async function removeTx(t, liq, tok, qms, bps, who) {
  return { to: ROUTER, value: 0n, data: encode('0x02751cec', t.addr, liq, less(tok, bps), less(qms, bps), who, await deadline()) };
}
// Dry run against the live chain. Throws if the transaction would fail.
export const simulate = (tx, from) => rpc('eth_call', [{ from, to: tx.to, data: tx.data, value: '0x' + tx.value.toString(16) }, 'latest']);
export async function mined(hash, alive = () => true) {
  for (let i = 0; i < 90 && alive(); i++) {
    const r = await rpc('eth_getTransactionReceipt', [hash]).catch(() => null);
    if (r) { if (r.status !== '0x1') throw new Error('The transaction failed on-chain. Only the network fee was spent.'); return r; }
    await new Promise((ok) => setTimeout(ok, 3000));
  }
  throw new Error('Still waiting for the network. Check the transaction in your wallet before trying again.');
}
