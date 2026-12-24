import { keccak_256 } from '@noble/hashes/sha3.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';

export const CHAIN = {
  id: 19480, hex: '0x4c18', name: 'QMS Testnet', symbol: 'QMS',
  rpc: 'https://rpc.testnet.qms.finance',
  explorer: 'https://testnet.qmsscan.io',
  faucet: 'https://faucet.testnet.qms.finance',
};
export const NOTE_MAX = 80;
const MAX_WEI = 10n ** 27n; // one billion coins; anything above is a typo

export function checksum(addr) {
  const a = addr.toLowerCase().slice(2);
  const h = bytesToHex(keccak_256(utf8ToBytes(a)));
  return '0x' + [...a].map((c, i) => (parseInt(h[i], 16) > 7 ? c.toUpperCase() : c)).join('');
}
// Returns the checksummed address, or null. Mixed-case input must carry a valid checksum.
export function parseAddress(s) {
  s = String(s ?? '').trim();
  if (!/^0x[0-9a-fA-F]{40}$/.test(s) || /^0x0{40}$/.test(s)) return null;
  const body = s.slice(2), c = checksum(s);
  const mixed = body !== body.toLowerCase() && body !== body.toUpperCase();
  return mixed && c !== s ? null : c;
}
// Decimal string to wei (BigInt), or null.
export function parseAmount(s) {
  s = String(s ?? '').trim().replace(',', '.');
  if (!/^(\d+\.?\d*|\.\d+)$/.test(s)) return null;
  const [i, f = ''] = s.split('.');
  if (f.length > 18) return null;
  const wei = BigInt(i || '0') * 10n ** 18n + BigInt(f.padEnd(18, '0'));
  return wei > 0n && wei <= MAX_WEI ? wei : null;
}
export function formatWei(wei) {
  const s = BigInt(wei).toString().padStart(19, '0');
  const f = s.slice(-18).replace(/0+$/, '');
  return s.slice(0, -18) + (f ? '.' + f : '');
}
const b64 = (s) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s) => new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)));
const cleanNote = (n) => String(n ?? '').replace(/[\p{Cc}\p{Cf}]/gu, ' ').trim().slice(0, NOTE_MAX);

// A request is [1, address, amount, unix seconds, note]. A split bill is [2, …, note, people]
// and its amount is one person's share.
export const MAX_PEOPLE = 50;
export const encodeRequest = (r) => b64(JSON.stringify(r.people > 1
  ? [2, r.to, formatWei(r.wei), r.at, cleanNote(r.note), r.people]
  : [1, r.to, formatWei(r.wei), r.at, cleanNote(r.note)]));
// Shares are rounded up to six decimals, so together they always cover the total.
export function shareOf(total, people) {
  const n = BigInt(people), step = 10n ** 12n, s = (total + n - 1n) / n;
  return total % n === 0n ? s : ((s + step - 1n) / step) * step;
}
export function decodeRequest(code) {
  try {
    if (code.length > 700) return null;
    const [v, a, amt, at, note, n] = JSON.parse(unb64(code));
    const to = parseAddress(a), wei = parseAmount(amt);
    const people = v === 2 ? n : 1;
    if ((v !== 1 && v !== 2) || (v === 2 && !(Number.isInteger(n) && n >= 2 && n <= MAX_PEOPLE)) || !to || wei === null || !Number.isSafeInteger(at) || at < 1.7e9 || at > 1e10) return null;
    return { to, wei, at, note: cleanNote(note), people, code };
  } catch { return null; }
}
export const serial = (code) => bytesToHex(keccak_256(utf8ToBytes(code))).slice(0, 6).toUpperCase();

export async function rpc(method, params = []) {
  const r = await fetch(CHAIN.rpc, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
  const j = await r.json();
  if (j.error) throw new Error(j.error.message || 'The network returned an error');
  return j.result;
}

// Reads a transaction from the chain itself and says whether it settles the request.
export async function checkTx(req, hash) {
  const [tx, rc] = await Promise.all([rpc('eth_getTransactionByHash', [hash]), rpc('eth_getTransactionReceipt', [hash])]);
  if (!tx && !rc) return { state: 'unknown' };
  if (!rc) return { state: 'pending' };
  if (rc.status !== '0x1') return { state: 'failed' };
  const block = await rpc('eth_getBlockByNumber', [rc.blockNumber, false]);
  const time = parseInt(block.timestamp, 16);
  const right = tx.to && tx.to.toLowerCase() === req.to.toLowerCase() && BigInt(tx.value) === req.wei && time >= req.at - 60;
  return right ? { state: 'paid', hash, from: checksum(tx.from), time, block: parseInt(rc.blockNumber, 16) } : { state: 'mismatch' };
}
// Uses the explorer's index to find payments, then checkTx confirms each one against the chain.
const known = new Map();
export async function findPayments(req, max = 1, skip = new Set()) {
  let q = 'filter=to';
  const hits = [];
  for (let page = 0; page < 5; page++) {
    const r = await fetch(`${CHAIN.explorer}/api/v2/addresses/${req.to}/transactions?${q}`);
    if (r.status === 404) return hits;
    if (!r.ok) throw new Error('The explorer did not answer');
    const j = await r.json();
    for (const t of j.items ?? []) {
      if (t.timestamp && Date.parse(t.timestamp) / 1000 < req.at - 60) return hits;
      if (t.value === req.wei.toString() && t.status === 'ok' && !skip.has(t.hash)) {
        const key = req.code + t.hash, c = known.get(key) ?? await checkTx(req, t.hash);
        if (c.state === 'paid') { known.set(key, c); hits.push(c); if (hits.length >= max) return hits; }
      }
    }
    if (!j.next_page_params) return hits;
    q = 'filter=to&' + new URLSearchParams(j.next_page_params);
  }
  return hits;
}
export const findPayment = async (req, skip) => (await findPayments(req, 1, skip))[0] ?? null;
