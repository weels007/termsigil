# Termsigil — submission

## One line

Termsigil is the seal on the terms you accepted: commit a policy URL plus
the baseline you accepted, and GenLayer validators judge — by exact
consensus — whether the live terms materially changed, recording a public
verdict wallets and dApps can check before prompting a signature.

## What it is

- **Product**: public materiality-verdict infrastructure for
  terms-of-service and privacy-policy changes. Users register a watch
  (policy URL + accepted baseline, fingerprint-committed); anyone can run
  a check; validators independently fetch the stored URL contract-side and
  judge material change under a fixed rubric.
- **Problem**: fees, data sharing, retention, user rights, and arbitration
  clauses change quietly after acceptance, and the next signature prompt
  looks exactly like the last one. changedetection.io and Visualping
  already offer AI change summaries and importance flags; ToS;DR grades
  major services through volunteers. The gap Termsigil fills: a personal
  accepted-terms baseline committed at registration (not a last-check
  diff), exact consensus-bound severity and categories (not one vendor
  LLM's flag), a public on-chain verdict record with baseline and
  evidence fingerprints third parties can audit without trusting an
  operator, and coverage of any long-tail dApp/SaaS policy.
- **Not**: a consumer change-monitor clone, a compliance assessment of
  transactions (that is clause-guard: does a transaction comply with
  policy rules, with escrow release), or a conditional vault unlocking
  funds on web-page conditions (that is vigil). Termsigil holds no funds,
  escrows nothing, and pays nothing out; its mechanism is
  accepted-baseline materiality judgment, a different type from both.
- **Why GenLayer**: for a purely private alert, a single LLM suffices.
  GenLayer is necessary for the shared-trust case — materiality is a
  subjective, evidence-based judgment over live web content, and when a
  wallet warns (or fails to warn) based on it, no single operator's LLM
  should be the authority.

## How a verdict is produced

- `register_watch(name, url, baseline_summary, baseline_hash)` — commits
  URL + baseline fingerprint; unsafe URLs (credentials, fragments,
  localhost, private IPs) and duplicates revert deterministically.
- `check_watch(watch_id)` — custom `gl.vm.run_nondet` leader/validator
  pair; each validator independently fetches the stored URL and judges
  under the rubric. Consensus binds **exactly** `material_change`,
  severity, the category set, and the fetched-evidence fingerprint. The
  summary is advisory, non-consequential, and labelled as such.
- Malformed/contradictory LLM output is rejected deterministically, never
  repaired. Empty/short/truncated fetches error retryably with state
  unchanged. Each verdict carries its own `verdict_id` (returned for
  exact correlation), original URL, baseline fingerprint/revision, and
  evidence fingerprint, indexed per watch.
- `update_baseline` is owner-only and archives prior revisions;
  `set_active` pauses. Views aggregate all watches/verdicts with range
  pagination; detail reads are by ID.

## Frontend

React 18 + Vite + TypeScript, hash routing, legal-gazette/wax-seal
identity. Landing with live on-chain stats, Registry, Verdict Ledger,
Register, Guard Check (pre-signature verdict + integration snippet), How
Consensus Works. **Fully on-chain, zero mock data** — every record is
read from the contract via genlayer-js; writes go through the connected
EVM wallet with fee-aware estimates and wallet-pending / submitted /
ACCEPTED / FINALIZED states distinguished; receipt errors are never shown
as success; the exact record is read back by ID after finalization.

## Tests

- `genvm-lint check` clean (`ok:true`, 17 methods).
- 76 direct/adversarial pytest tests passed (genlayer-test, direct mode):
  state, access control, URL tricks, injection in page/baseline,
  malformed LLM rejection, truncated-evidence retry, per-watch indexing,
  wrong-record correlation, validator replay per bound field.
- GLSim integration passed with mocks (disclosed as mocked); StudioNet
  integration passed with real consensus.
- Real-wallet e2e: dedicated faucet-funded test wallet deployed the
  canonical contract via the frontend's genlayer-js write path, registered
  a real watch, ran a check ACCEPTED → FINALIZED, read verdict #1 back by
  ID. Frontend build/typecheck clean, 13/13 rule unit tests, 28/28
  headless-browser checks against the live contract, zero console errors.
  Browser-extension signing still needs one manual cycle — stated plainly.

## Live on Studionet

Explorer: https://explorer-studio.genlayer.com/address/0xe096e6B566eD3f916a0bf20414A3C5521E085eb3

Network: Studionet, chain 61999, test GEN only. Deploy tx
`0xa59ae7984f6d10eb5549e5ee9f987963691fe8c1ad5c50487fdc4174ab25a8f3`,
register tx `0xf38e033162414bfc48be9a02a4078b1bb2c432420ed21e767ee7505817b8a3dd`,
check tx `0x4457e73cab7cb352c84c24358c6bd9bc5b0c1561413178b383e90e841fcaa307`,
verdict #1: material_change=false, severity NONE, read back by
`verdict_id`.

## Repository

| Path | What it is |
|:--|:--|
| `contracts/termsigil.py` | The Intelligent Contract |
| `src/` | React + Vite + TypeScript app, hash routing, no mock data |
| `tests/` | Direct/adversarial pytest + StudioNet integration |
| `scripts/record-address.mjs` | Records the deployed address everywhere it lives |
| `scripts/real-wallet-e2e.mjs` | Real-wallet deploy/register/check/read-back e2e |
| `README.md`, `docs/ARCHITECTURE.md`, `DEPLOY.md` | Product, design, operations |

## Portal fields (paste-ready)

**Title:** Termsigil — public materiality verdicts for terms changes,
checked by wallets before signature

**Description:** as "What it is" + "How a verdict is produced" above.

**Contribution date:** 2026-12-29

**Evidence links**

- Live app: [[PLACEHOLDER: hosted app URL]]
- Public GitHub repo: https://github.com/weels007/termsigil
- Contract source: https://github.com/weels007/termsigil/blob/main/contracts/termsigil.py
- Deployed contract: https://explorer-studio.genlayer.com/address/0xe096e6B566eD3f916a0bf20414A3C5521E085eb3
- Check transaction: https://explorer-studio.genlayer.com/tx/0x4457e73cab7cb352c84c24358c6bd9bc5b0c1561413178b383e90e841fcaa307

**Extra notes:** Standalone Project submission; my Intelligent Contract
submission this week is a different type/domain (translation-fidelity
judgment), not Termsigil. Testing evidence as above. Trust model stated
plainly: validators fetch the live page independently; the baseline is
owner-supplied accepted terms, fingerprint-committed at registration.

## Pre-submit checklist

- [ ] Publish public GitHub repo under weels007.
- [ ] Host the app; verify it loads publicly and reads the live contract.
- [ ] One manual browser-wallet register/check cycle in the hosted app.
- [ ] Fill evidence placeholders; Bolt approves final submit (1 of 2
      weekly builder slots).
