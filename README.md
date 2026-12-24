# Chit

Payment links for QMS Testnet. Live at https://chit-testnet.netlify.app

Write an amount, share a link or QR code, and the payer sends tQMS from their own wallet. The slip then becomes a receipt that is checked against the chain every time it is opened.

A bill can be split between up to 50 people with one link, and the page shows who has paid. You can also swap test tokens and add or remove liquidity through Qwap.

There is no backend and no account, and Chit has no smart contract of its own. The request lives in the link itself.

## How it works

- The link holds the address, amount, note and time. Anyone with the link can read them.
- The payer's wallet sends a plain transfer. The site never sees a private key and refuses to send unless the wallet is on chain 19480.
- A receipt is shown as paid only if the transaction succeeded and its address, amount and time match the request.
- Incoming payments are found through the QMSscan API and confirmed through the public RPC.

## Swap and pool

- Trades go straight from the wallet to Qwap's router on QMS Testnet, `0x59Ca63b6C1e0B42377edB27d93AA9c1a211f1cb1`. Chit adds no fee.
- Token approvals are for the exact amount of one trade, never unlimited.
- Every trade is dry-run against the chain before the wallet is asked to sign, and reverts if the result is more than 1% below the quote.

## Known limits

- Two requests with the same address and amount can match the same payment, because a plain transfer carries no reference.
- A split bill counts payments, not people. If someone pays twice, it shows as two shares.
- The link is not signed. Check the address before you pay.
- It works on the testnet only.

## Run and deploy

```
npm install
npm run build
npm test
node test/chain.test.js   # dry-runs every trade on the live testnet, sends nothing
```

`public/` is the finished site. Vercel reads `vercel.json`; Netlify reads `_redirects` and `_headers`. The Barlow fonts are under the SIL Open Font License.

Independent community project, not made by QMS Network or Qwap. MIT License.
