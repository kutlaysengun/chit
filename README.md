# Chit

Payment links for QMS Testnet. Live at https://chit-testnet.netlify.app

Write an amount, share a link or QR code, and the payer sends tQMS from their own wallet. The slip then becomes a receipt that is checked against the chain every time it is opened.

A bill can be split between up to 50 people with one link, and the page shows who has paid. You can also swap test tokens and add or remove liquidity through Qwap.

There is no backend and no account. The request lives in the link itself, and payments go through a small contract, ChitPay, that records which request they settle.

## How it works

- The link holds the address, amount, note and time. Anyone with the link can read them.
- The payer's wallet calls ChitPay, which passes the full amount to the payee in the same transaction. The site never sees a private key and refuses to send unless the wallet is on chain 19480.
- A receipt is shown as paid only if the transaction succeeded and its request number, address and amount match the request. Plain transfers with the right address, amount and time still count.
- Incoming payments are found through the QMSscan API and confirmed through the public RPC.

## The ChitPay contract

[`0xf8a77e4994391f0db5ea97e9ddcb25ff2530f2ba`](https://testnet.qmsscan.io/address/0xf8a77e4994391f0db5ea97e9ddcb25ff2530f2ba) on QMS Testnet, source in `contracts/ChitPay.sol`, verified on QMSscan (Solidity 0.8.28, optimizer 200 runs, EVM version paris).

- It has no owner, takes no fee and keeps no balance.
- The same request cannot be paid twice through it. In a split bill, each share has its own number.
- It has not been audited.

## Swap and pool

- Trades go straight from the wallet to Qwap's router on QMS Testnet, `0x59Ca63b6C1e0B42377edB27d93AA9c1a211f1cb1`. Chit adds no fee.
- Token approvals are for the exact amount of one trade, never unlimited.
- Every trade is dry-run against the chain before the wallet is asked to sign, and reverts if the result is more than 1% below the quote.

## Known limits

- If someone pays by plain transfer instead of the Pay button, two requests with the same address and amount can match that payment, because a transfer carries no reference.
- A split bill counts shares, not people. One person can pay for two after a warning.
- The link is not signed. Check the address before you pay.
- It works on the testnet only.

## Run and deploy

```
npm install
npm run build
npm test
node test/chain.test.js   # dry-runs every trade on the live testnet, sends nothing
node test/pay.test.js     # the same for ChitPay
```

`public/` is the finished site. Vercel reads `vercel.json`; Netlify reads `_redirects` and `_headers`. The Barlow fonts are under the SIL Open Font License.

Independent community project, not made by QMS Network or Qwap. MIT License.
