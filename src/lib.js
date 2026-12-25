import { keccak_256 } from '@noble/hashes/sha3.js';
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js';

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

// ChitPay forwards a payment and records its request number. Source: contracts/ChitPay.sol
export const PAY = '0xF8a77E4994391F0dB5EA97e9dDcb25FF2530F2bA'.toLowerCase();
const PAID = '0x37db9851b6c9a32f8ddcf4734e6526de7c85268ef735f7883ea70dc8a39c9c85';
const pad = (hex) => hex.toLowerCase().replace('0x', '').padStart(64, '0');
const hash = (bytes) => bytesToHex(keccak_256(bytes));
// One number per share, derived from the whole link, so any change to the link changes it.
export const requestId = (req, i = 0) => '0x' + hash(utf8ToBytes(`chit:${req.code}:${i}`));
export const payKey = (req, i) => '0x' + hash(hexToBytes(pad(requestId(req, i)) + pad(req.to) + pad(req.wei.toString(16))));
export const payTx = (req, i) => ({ to: PAY, value: req.wei, data: '0x62ee873b' + pad(requestId(req, i)) + pad(req.to) });
// The first share nobody has paid yet, or -1. Read from the contract, so it is never behind.
export async function freeShare(req) {
  for (let i = 0; i < req.people; i += 10) {
    const part = await Promise.all(Array.from({ length: Math.min(10, req.people - i) }, (_, j) => rpc('eth_call', [{ to: PAY, data: '0x24108273' + pad(payKey(req, i + j)) }, 'latest'])));
    const j = part.findIndex((x) => BigInt(x) === 0n);
    if (j >= 0) return i + j;
  }
  return -1;
}
export const dryRun = (from, t) => rpc('eth_call', [{ from, to: t.to, data: t.data, value: '0x' + t.value.toString(16) }, 'latest']);
const ids = (req) => Array.from({ length: req.people }, (_, i) => requestId(req, i));

// Reads a transaction from the chain itself and says whether it settles the request.
export async function checkTx(req, tx_) {
  const [tx, rc] = await Promise.all([rpc('eth_getTransactionByHash', [tx_]), rpc('eth_getTransactionReceipt', [tx_])]);
  if (!tx && !rc) return { state: 'unknown' };
  if (!rc) return { state: 'pending' };
  if (rc.status !== '0x1') return { state: 'failed' };
  const block = await rpc('eth_getBlockByNumber', [rc.blockNumber, false]);
  const time = parseInt(block.timestamp, 16);
  const at = { state: 'paid', hash: tx_, time, block: parseInt(rc.blockNumber, 16) };
  const mine = ids(req), log = rc.logs.find((l) => l.address.toLowerCase() === PAY && l.topics[0] === PAID && mine.includes(l.topics[1]) && l.topics[3] === '0x' + pad(req.to) && BigInt(l.data) === req.wei);
  if (log) return { ...at, from: checksum('0x' + log.topics[2].slice(26)), byContract: true };
  // Plain transfers: receipts from before ChitPay, or someone who paid by hand.
  const right = tx?.to && tx.to.toLowerCase() === req.to.toLowerCase() && BigInt(tx.value) === req.wei && time >= req.at - 60;
  return right ? { ...at, from: checksum(tx.from) } : { state: 'mismatch' };
}
// Uses the explorer's index to find payments, then checkTx confirms each one against the chain.
const known = new Map();
async function confirm(req, tx) {
  const key = req.code + tx, c = known.get(key) ?? await checkTx(req, tx);
  if (c.state === 'paid') known.set(key, c);
  return c.state === 'paid' ? c : null;
}
async function contractPayments(req) {
  const mine = ids(req), only = req.people === 1 ? `&topic1=${mine[0]}&topic0_1_opr=and` : `&topic3=0x${pad(req.to)}&topic0_3_opr=and`;
  const r = await fetch(`${CHAIN.explorer}/api?module=logs&action=getLogs&fromBlock=0&toBlock=latest&address=${PAY}&topic0=${PAID}${only}`);
  if (!r.ok) throw new Error('The explorer did not answer');
  const l = (await r.json()).result;
  const txs = [...new Set((Array.isArray(l) ? l : []).filter((x) => mine.includes(x.topics[1])).map((x) => x.transactionHash))];
  return (await Promise.all(txs.map((t) => confirm(req, t)))).filter(Boolean);
}
export async function findPayments(req, max = 1, skip = new Set()) {
  const direct = await contractPayments(req);
  if (direct.length >= max) return direct.sort((a, b) => b.time - a.time);
  return [...direct, ...await transfers(req, max - direct.length, skip)].sort((a, b) => b.time - a.time);
}
async function transfers(req, max, skip) {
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
        const c = await confirm(req, t.hash);
        if (c) { hits.push(c); if (hits.length >= max) return hits; }
      }
    }
    if (!j.next_page_params) return hits;
    q = 'filter=to&' + new URLSearchParams(j.next_page_params);
  }
  return hits;
}
export const findPayment = async (req, skip) => (await findPayments(req, 1, skip))[0] ?? null;
