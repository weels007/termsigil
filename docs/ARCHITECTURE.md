# Termsigil — architecture

## The design in one paragraph

Termsigil separates **committing** from **judging**. Committing is deterministic: a watch owner
registers a policy URL and a plain-language baseline of the terms they accepted, fingerprinted
on-chain at registration. Judging is non-deterministic: when anyone calls `check_watch`, the
leader and every validator independently fetch the stored URL contract-side and judge, under a
fixed rubric, whether the live policy materially changed versus that committed baseline.
Consensus binds exactly `material_change`, the exact severity, the exact category set, and the
sha256 fingerprint of the normalized fetched page. The summary is advisory, non-consequential
text. The contract holds no funds, escrows nothing, and pays nothing out — it is public verdict
infrastructure that wallets and dApps read before prompting a signature.

## What it is not

Not a compliance assessment of transactions, not an escrow release, not a conditional vault.
Termsigil answers one question: have the terms this user accepted materially changed?

## Contract (`contracts/termsigil.py`)

- `register_watch(name, url, baseline_summary, baseline_hash)` — deterministic bookkeeping.
  URL validation rejects credentials, fragments, localhost, and private/reserved IP literals;
  duplicate (owner, URL, baseline fingerprint) registrations are refused.
- `update_baseline(watch_id, …)` — owner-only; the prior baseline is archived as a revision
  record before the new one is committed. Verdict history is never rewritten.
- `set_active(watch_id, active)` — owner-only pause/resume; checks on a paused watch are refused.
- `check_watch(watch_id)` — the only non-deterministic method. Custom `gl.vm.run_nondet`
  validator (not prompt-comparative): each validator re-fetches and re-judges, then compares
  material change, exact severity, category set, and evidence fingerprint. Malformed or
  contradictory model output is rejected deterministically. A failed, empty, short, or truncated
  fetch produces an explicit retryable error and leaves state unchanged — never a verdict from
  partial evidence. Returns the stored verdict as JSON, including its `verdict_id`.
- Views return JSON strings. Registries page through `get_watches_range` /
  `get_verdicts_range` / `get_verdicts_for_watch_range`; verdicts are indexed per watch and
  readable by exact ID via `get_verdict_by_id`.

## Frontend (`src/`)

React + Vite + TypeScript, hash routing so every deep link works on static hosting.

- `src/lib/genlayer.ts` — the single source for the canonical contract address
  (`CONTRACT_ADDRESS`, hard-set, never from env; `scripts/record-address.mjs` rewrites it),
  the wallet-less read client, per-wallet write clients, the read queue (at most two reads in
  flight, in-flight dedupe, jittered 429 retry, short TTL cache that writes invalidate), and
  the fee posture: Studionet's fee-aware consensus rejects writes without a fee budget, so
  `check_watch` is funded at the 600/600 ceiling (real fetch + real model call on leader and
  every validator) and deterministic writes stay light. Writes never carry an `account` of
  their own — the client is built with the wallet address and injected provider.
- `src/lib/wallet.ts` — EIP-1193 only: silent `eth_accounts` on load, one shared in-flight
  `eth_requestAccounts` promise, switch/add Studionet (chain 61999, `0xf22f`),
  accounts/chain change listeners.
- `src/lib/rules.ts` — pure rules: validation mirroring the contract exactly, filtering over
  the complete on-chain set, pagination aggregation with no display cap, and transaction
  correlation.
- `src/components/TxPanel.tsx` — the transaction lifecycle shown honestly: wallet confirmation,
  submitted, ACCEPTED, FINALIZED, and exact-record read-back are distinct states. Receipt or
  execution errors stay failed; a finalized transaction whose record cannot be correlated
  stays pending. Correlation snapshots the relevant ID set before sending and selects the exact
  new record after finalization (the receipt's `verdict_id` wins when extractable) — never
  "latest".
- Pages: Landing (live counts and latest verdicts from chain), Registry, Watch detail,
  Verdict Ledger, Verdict detail, Register, Guard Check (ID/URL lookup plus the wallet/dApp
  integration read), How Consensus Works.

There is no local or placeholder data anywhere in the frontend: every figure, list,
and detail is read from the contract, and a failed read renders an error state instead of
anything invented.

## Trust model, stated plainly

Validators fetch the live page independently; the baseline is owner-supplied accepted terms,
committed by fingerprint at registration. Termsigil proves the live page was judged against
that committed baseline; it cannot prove the owner summarized the original terms faithfully.
