# Chit

Payment links for QMS Testnet. Live at https://chit-testnet.netlify.app

Write an amount, share a link or QR code, and the payer sends tQMS from their own wallet. The slip then becomes a receipt that is checked against the chain every time it is opened.

There is no smart contract, no backend and no account. The request lives in the link itself.

## How it works

- The link holds the address, amount, note and time. Anyone with the link can read them.
- The payer's wallet sends a plain transfer. The site never sees a private key and refuses to send unless the wallet is on chain 19480.
- A receipt is shown as paid only if the transaction succeeded and its address, amount and time match the request.
- Incoming payments are found through the QMSscan API and confirmed through the public RPC.

## Known limits

- Two requests with the same address and amount can match the same payment, because a plain transfer carries no reference.
- The link is not signed. Check the address before you pay.
- It works on the testnet only.

## Run and deploy

```
npm install
npm run build
npm test
```

`public/` is the finished site. Vercel reads `vercel.json`; Netlify reads `_redirects` and `_headers`. The Barlow fonts are under the SIL Open Font License.

Independent community project, not made by QMS Network. MIT License.
