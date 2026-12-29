# Deploying Termsigil

Contract source: `contracts/termsigil.py` (class `Termsigil`, no constructor
arguments, pinned `# v0.4.0` runner). Network: GenLayer Studionet, chain
61999 (`0xf22f`), RPC `https://studio.genlayer.com/api`, explorer
https://explorer-studio.genlayer.com. Test GEN only; there is no mainnet
path in this repository.

## Canonical deployment

Deployed contract address: `0xe096e6B566eD3f916a0bf20414A3C5521E085eb3` on Studionet (chain 61999).

Deployed 2026-12-29 by a dedicated test wallet
(`0x4192Df1FfeB46dBA048c545194ECCd0AaDA43d3b`) funded from the official
Studionet faucet (`sim_fundAccount`, 100 test GEN), through the same
genlayer-js write path the frontend uses. Deploy tx
`0xa59ae7984f6d10eb5549e5ee9f987963691fe8c1ad5c50487fdc4174ab25a8f3`,
register tx `0xf38e033162414bfc48be9a02a4078b1bb2c432420ed21e767ee7505817b8a3dd`,
check tx `0x4457e73cab7cb352c84c24358c6bd9bc5b0c1561413178b383e90e841fcaa307`;
verdict #1 (NONE) read back by `verdict_id`. Public evidence:
`artifacts/real-wallet-e2e.json`. The test wallet's key lives outside this
repository and is never committed.

## Redeploy

Studionet is fee-aware: a deploy or write without a fee budget is rejected
or mined failed. Always estimate fees (`estimateTransactionFees`) and pass
`fees: {distribution, feeValue}` — light allocation for
register/update/set_active, heavy (600/600) for `check_watch`, which runs
a real web fetch and model call on every validator. Unused budget is
refunded at finalization.

Options:

1. **Script (real wallet):** `node scripts/real-wallet-e2e.mjs --redeploy`
   with a funded test wallet key file outside the repo (see script header).
   It deploys, registers a real watch, runs a check ACCEPTED → FINALIZED,
   reads the verdict back by ID, and writes public evidence to
   `artifacts/real-wallet-e2e.json`.
2. **Studio UI:** open https://studio.genlayer.com, create a contract,
   paste `contracts/termsigil.py` keeping the pinned header, deploy with
   no constructor arguments.
3. **gltest:** `gltest tests/integration/ -v -s --network studionet`
   (fee-bearing; throwaway account).

## Record the address

After any redeploy, one command updates every place the address lives:

```sh
node scripts/record-address.mjs 0x…
```

It rewrites `CONTRACT_ADDRESS` in `src/lib/genlayer.ts` (the single source
the frontend reads, hard-set in the repo, never from env), the
"Deployed contract address:" line in `README.md`, and the "Explorer:"
line in `SUBMISSION.md`.

## Verify

```sh
npm run studionet     # read-only: counts, watch #1, verdict #1 from chain
npm run build         # typecheck + production build to dist/
npm run test:frontend # pure-rule unit tests
```

Frontend hosting is static. Canonical website: **https://termsigil.vercel.app/**
(Vercel, imported from this repo; `vercel.json`: Vite framework, security
headers, immutable asset caching; hash routing keeps deep links working).
GitHub Pages mirror: https://weels007.github.io/termsigil/
Reviewer test: open the app, connect a wallet, accept the switch to
Studionet, register a real policy with an honest baseline, run a check,
and read the verdict by its ID in the Verdict Ledger; then register the
same URL with a baseline that contradicts the live page and check again —
same page, different committed baseline, different verdict.
