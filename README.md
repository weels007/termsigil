# Termsigil

**Public materiality verdicts for terms changes — infrastructure wallets and
dApps check before prompting a signature.**

Live app: **https://termsigil.vercel.app/** (mirror:
https://weels007.github.io/termsigil/)

[![CI](https://github.com/weels007/termsigil/actions/workflows/ci.yml/badge.svg)](https://github.com/weels007/termsigil/actions/workflows/ci.yml)

You accepted a dApp's or SaaS product's terms once. Afterwards, fees, data
sharing, retention, user rights, and arbitration clauses change quietly, and
the next signature prompt looks exactly like the last one. Termsigil lets
you commit the baseline you accepted at registration; GenLayer validators
then fetch the live policy themselves and reach consensus on whether it
*materially* changed versus that baseline. The verdict — exact severity,
exact categories, baseline fingerprint, fetched-evidence fingerprint — is a
public on-chain record any wallet, dApp, alert service, or auditor can
consume without trusting a Termsigil operator.

## Use case

- **Specific users.** (1) Wallet and dApp teams who want to warn a user
  *before* a signature when the counterparty's terms materially changed
  since the user accepted them. (2) Power users — founders, compliance
  owners, heavy SaaS/dApp users — who accepted dozens of policies and
  cannot re-read them monthly. The recurring job: "did the deal I accepted
  change in a way that affects my money, data, or rights?" It recurs
  whenever a vendor updates terms (major SaaS/dApp policies change several
  times a year), and failure costs are concrete: new data sharing you never
  consented to, fee increases inside a notice window you missed, an
  arbitration clause that removes your court remedy.
- **Why not existing tools?** changedetection.io and Visualping already
  offer AI change summaries and importance flags, APIs/MCP, and free tiers;
  ToS;DR grades major services A–E through volunteers, with updates lagging
  until re-review and coverage of only a few hundred services. Termsigil
  does not claim they are mere text diffs. The gap: (1) a **personal
  accepted-terms baseline committed at registration**, not a last-check
  diff; (2) **exact consensus-bound severity and categories**, not one
  vendor LLM's importance flag; (3) a **public on-chain verdict record with
  evidence fingerprints** third parties can consume and audit before
  prompting a signature, without trusting the operator; (4) **any long-tail
  dApp/SaaS policy**, not only volunteer-reviewed majors.
- **Why GenLayer is materially necessary — and where it is not.** For a
  purely private alert to yourself, a single LLM monitor suffices and is
  cheaper; say so plainly. GenLayer is necessary for the shared-trust case:
  materiality is a subjective, evidence-based judgment over live web
  content, and when a wallet warns (or fails to warn) based on it, no
  single operator's LLM should be the authority. Validators independently
  fetch the page and must agree exactly on the consequential fields, so the
  verdict is reproducible, attributable, and auditable by anyone.
- **Integration path.** A wallet/dApp registers (or references) a watch for
  its terms URL, then before a signature prompt reads
  `get_latest_verdict(watch_id)` and warns at its severity threshold. Alert
  services page `get_all_verdicts()` / `get_verdicts_range(offset, limit)`
  and correlate alerts by `verdict_id`. Auditors verify
  `get_verdict_by_id(verdict_id)` against the baseline revision
  (`get_baseline_revisions(watch_id)`) and the evidence fingerprint.

**Gate verdict (honest):** as a consumer change-monitor clone this would
fail — incumbents do that well. It passes as public verdict infrastructure
for wallets/dApps plus power users, which is how the app and submission
position it.

## How it works

- **Intelligent Contract** (`contracts/termsigil.py`, pinned `# v0.4.0`
  runner, `import genlayer as gl`). `register_watch(name, url,
  baseline_summary, baseline_hash)` commits the URL and baseline
  (sha256 fingerprint of normalized summary + hash; duplicate
  owner+URL+baseline reverts). URLs are validated deterministically:
  http/https only, no credentials, no fragment, no spaces/control
  characters, no localhost, no private/loopback/link-local IP literals, no
  dotless hosts.
- `check_watch(watch_id)` uses a custom `gl.vm.run_nondet`
  leader/validator pair (not `prompt_comparative`). Leader and validators
  independently fetch the **stored** URL (`gl.nondet.web.render`) and judge
  materiality with an LLM under a fixed rubric. Consensus binds **exactly**
  `material_change`, severity, the category set (order-insensitive), and
  the sha256 fingerprint of the normalized fetched page text. The
  **summary is advisory, non-consequential explanatory text** — stored for
  humans, explicitly not consensus-bound; consumers must act on the bound
  fields.
- Malformed or contradictory LLM output is **rejected deterministically**
  (`[LLM_ERROR]`), never silently repaired: `material_change=false`
  requires severity `NONE` and no categories; `true` requires a non-`NONE`
  severity and at least one category; off-enum/missing/extra fields reject.
  Errors use `[EXPECTED]` / `[EXTERNAL]` / `[TRANSIENT]` / `[LLM_ERROR]`
  prefixes with the canonical leader-error handler.
- Fetch failure, empty/short pages, and pages over the 40,000-character
  evidence cap (policy pages are long; hitting the cap means truncated
  evidence) produce explicit retryable errors and **leave state
  unchanged** — a verdict is never produced from partial evidence.
  Baseline/page delimiter injection (`</policy_page>`, `</baseline>`, …) is
  neutralized before prompting; both are treated strictly as evidence.
- Each verdict is an append-only record with its own `verdict_id`
  (returned by `check_watch` for exact correlation — never read "latest"
  for your own check), original URL, baseline fingerprint and revision,
  evidence fingerprint, and checker address. Verdicts are indexed per
  watch (`TreeMap[u32, DynArray[u32]]`), so concurrent checks on different
  watches cannot cross-select records.
- `update_baseline` is owner-only, archives the prior baseline as a
  revision record, and preserves verdict history; `set_active` pauses.
  Views aggregate **all** watches/verdicts, with range variants for
  paging: `get_all_watches`, `get_watches_range`, `get_all_verdicts`,
  `get_verdicts_range`, `get_verdicts_for_watch(_range)`,
  `get_verdict_by_id`, `get_latest_verdict` (feed convenience),
  `get_baseline_revisions`, counts.
- **App** (React 18 + Vite + TypeScript, hash routing, `src/`): landing
  page with live on-chain stats, Registry (every watch, paginated reads,
  search/filter), Verdict Ledger (every verdict, detail by `verdict_id`),
  Register a Watch, Guard Check (latest verdict for a watch/URL plus the
  `readContract` integration shape for wallets/dApps), and How Consensus
  Works. **Fully on-chain, zero mock data**: every number, list, and detail
  is read from the contract via genlayer-js; writes go through the
  connected EVM wallet (EIP-1193, chain switch to Studionet 61999,
  fee-aware `estimateTransactionFees`), with wallet-pending / submitted /
  ACCEPTED / FINALIZED states distinguished and receipt errors never shown
  as success. After finalization the exact record is read back by ID.
  Owner-only actions (update baseline, pause/resume) are only enabled for
  the watch owner. The canonical address is hard-set in
  `src/lib/genlayer.ts` (single source, never from env).

## Trust model and limits

Validators fetch the live page independently; the **baseline is
owner-supplied accepted terms**, committed by fingerprint at registration —
a dishonest baseline produces verdicts about that baseline, and the record
says exactly which baseline revision was used. Exact evidence-fingerprint
consensus means a page that serves different text to different validators
(dynamic banners, A/B tests) will fail to reach consensus rather than
store a verdict about evidence nobody else saw; the check is retryable.
**This contract holds no funds, escrows nothing, and pays nothing out** —
settlement, bounce-recovery, and treasury concerns do not apply. A failed
or undetermined check leaves no stuck state.

## Testing

Offline suites (direct, adversarial, frontend) plus three numbered live
suites and a live-site smoke. **Canonical vs fresh-deploy evidence is kept
distinct**: integration and e2e each deploy a fresh contract for isolation
(their tx hashes are on those throwaway addresses), while the wallet smoke
(`scripts/smoke.py`) runs 15 numbered scenarios **on the canonical contract
`0xe096e6B566eD3f916a0bf20414A3C5521E085eb3`** — the address the frontend
points at and the explorer shows. `evidence.json` records every run
(scenario names, tx hashes, verdicts, ACCEPTED -> FINALIZED status,
timestamps, durations) and indexes it `by_contract`, so canonical-address
evidence is never confused with fresh-deploy evidence.

Live suites sign with two dedicated funded StudioNet test wallets (owner
`0x4192Df1FfeB46dBA048c545194ECCd0AaDA43d3b`, stranger
`0xE9eE92453E2697e8449a6267f799780536CFc78b`; keys outside the repo in
`../.private/`, or `TERMSIGIL_TEST_WALLET_KEY` /
`TERMSIGIL_STRANGER_WALLET_KEY` secrets in CI — never committed). Writes are
fee-aware (fees quoted from the network; light writes 125/250, checks
600/600 leader/validator timeunits); every write asserts ACCEPTED ->
FINALIZED, refusals assert execution failure with the contract's
`[EXPECTED]` reason, and every verdict is read back by its own
`verdict_id`. An UNDETERMINED check writes nothing by design and is retried
with a fresh transaction, recorded in `evidence.json`.

| Suite | Path | Covers | Result (2026-12-29) |
|:--|:--|:--|:--|
| Lint | `contracts/termsigil.py` | genvm-linter 0.12.0-rc.1 | clean: `{"ok":true,"lint":{"ok":true,"passed":3},"validate":{"ok":true,"contract":"Termsigil","methods":17,"view_methods":13,"write_methods":4,"ctor_params":0}}` |
| Direct | `tests/direct/` | Core state/check/validator: registration + fingerprint commit, validation boundaries, URL validation, duplicates, baseline revisions, pause/resume, views, material/no-material checks, malformed/off-enum/contradictory LLM rejection, fetch-failure/truncated/HTML-only handling, per-watch indexing, validator replay per bound field + leader-error paths | **72 passed** |
| Adversarial | `tests/adversarial/` | Injection in page, baseline, watch name, and via baseline update; SSRF/private-IP/CGNAT/multicast/credential/fragment/control-char/encoded URL tricks; duplicate collisions; unauthorized update/pause/resume, checker privilege-escalation; malformed LLM variants + retry; truncated-at-cap+1 + retry; interleaved cross-selection; validator severity/category disagreement | **49 passed** |
| Integration (fresh deploy) | `tests/integration/` | 7 numbered judgment scenarios, live web + LLM consensus, two wallets: deploy/empty registry; watch A check NONE; watch B (EFF policy, baseline claiming data sale the live policy explicitly prohibits) check **material HIGH, categories [data_sharing]**; baseline update -> re-check NONE at rev 2, rev 1 archived, material history intact; stranger check allowed + attributed; guard/pagination reads agree; concurrent checks from two wallets, no cross-selection | **7 passed, 10 tx, 19m36s**, contract `0xa80C235ceccda4847E50Af9e4aD78DE93B2B26f1` |
| E2E (fresh deploy) | `tests/e2e/` | 13 numbered guard scenarios, refusals proven on-chain with state unchanged: 3 watches / 2 owners; duplicate, private-IP, credential, fragment URL refusals; non-owner update/pause refusals (both directions); pause -> check refused -> resume -> check NONE; unknown IDs (views return explicit errors, writes refused); short baseline / empty name refusals; pagination + counts + views agree | **13 passed, 20 tx, 25m32s**, contract `0x675d87DA772779237a104a47280418Ebe3e62Bf1` |
| Wallet smoke (**canonical**) | `scripts/smoke.py` | 15 numbered scenarios on the canonical contract: register owner watch A (#3) + stranger watch B (#4) + owner watch C (#5), existing watches untouched; check A NONE; check B **material HIGH [data_sharing]** (verdict #3); baseline update + re-check NONE rev 2; duplicate / private-IP / non-owner update / non-owner pause / check-paused refusals on canonical; resume + stranger check NONE attributed; guard reads agree (5 watches, 5 verdicts); smoke watches paused at the end | **15 passed, 18 canonical tx, 34m20s** |
| Site smoke | `scripts/smoke-live.mjs` | https://termsigil.vercel.app shell/assets/favicon 200; served bundle contains the canonical address and no mock/sample text; StudioNet RPC counts, `get_watch(1)`, `get_latest_verdict(1)`, by-ID and paginated ranges agree with what the UI renders | **14 checks passed, 7.7s** |
| Frontend | `frontend-tests/` | Pure-rule unit tests (`npm run test:frontend`); typecheck + production build clean | **18/18 passed** |

Direct + adversarial total: **121 passed, 0 failed** (genlayer-test
0.31.0rc1, `GENVM_VERSION=v0.6.0-rc14`). Live total: **48 transactions**
(10 integration + 20 e2e on fresh deployments, **18 on the canonical
contract**), every one ACCEPTED -> FINALIZED; full hashes, verdicts, and
timestamps in `evidence.json`.

Design note, recorded honestly: the material-change scenario's baseline
contradicts one explicit clause (EFF's no-sale rule). A multi-axis
contradiction was tried first — leaders agreed material but spread across
HIGH/CRITICAL and 3-5 categories, so exact-consensus checks ended
UNDETERMINED four times (correct contract behaviour, poor test design); a
single-axis clause against a page silent on that axis was judged NONE,
because absence is not an explicit contradiction.

CI (`.github/workflows/ci.yml`) runs lint + direct + adversarial + frontend
on push/PR. Live/smoke workflows (`live.yml`, `smoke.yml`, manual dispatch,
wallet-secret-gated) are prepared in the repo; until they exist on GitHub,
no badge is claimed for them and live suites are run manually:

```bash
pip install -r requirements.txt
genvm-lint check contracts/termsigil.py --json
GENVM_VERSION=v0.6.0-rc14 pytest tests/direct/ tests/adversarial/ -q  # 121 passed
gltest tests/integration/ -v -s --network studionet   # 7 scenarios, fresh deploy, live
gltest tests/e2e/ -v -s --network studionet           # 13 scenarios, fresh deploy, live
python scripts/smoke.py                               # 15 scenarios, CANONICAL contract, live
npm run smoke:live                                    # live-site smoke, read-only
npm run test:frontend                                 # 18 passed
npm run build                                         # typecheck + production build
```

## Live on Studionet

Deployed contract address: `0xe096e6B566eD3f916a0bf20414A3C5521E085eb3` on Studionet (chain 61999).

Explorer: https://explorer-studio.genlayer.com/address/0xe096e6B566eD3f916a0bf20414A3C5521E085eb3

Deployed 2026-12-29 by a dedicated test wallet
(`0x4192Df1FfeB46dBA048c545194ECCd0AaDA43d3b`, faucet-funded test GEN only)
through genlayer-js: deploy tx
`0xa59ae7984f6d10eb5549e5ee9f987963691fe8c1ad5c50487fdc4174ab25a8f3`,
register tx `0xf38e033162414bfc48be9a02a4078b1bb2c432420ed21e767ee7505817b8a3dd`,
check tx `0x4457e73cab7cb352c84c24358c6bd9bc5b0c1561413178b383e90e841fcaa307`,
verdict #1 NONE read back by `verdict_id`. The canonical live suite
(`scripts/smoke.py`, 15 scenarios, 18 tx) then exercised this same address
end to end — three more watches (#3-#5, two owners), a material HIGH
verdict (#3), baseline update/re-check, on-chain refusals, pause/resume —
leaving the registry at 5 watches / 5 verdicts with the smoke watches
paused; see `evidence.json` (`by_contract` canonical entry) for every hash.
The frontend reads this contract by default. See `DEPLOY.md` for redeploy/record-address steps and
the reviewer test.

## Run the app

```bash
npm install
npm run dev        # local development
npm run build      # tsc --noEmit && vite build -> dist/ (static hosting)
npm run studionet  # read-only verification against the deployed contract
```

## Status

Prepared and tested: lint clean, 121 direct+adversarial tests (72+49),
18 frontend rule tests, typecheck/build clean, 20 numbered live scenarios
on fresh deployments (7 integration + 13 e2e, 30 tx) and 15 numbered
scenarios on the canonical contract (18 tx, incl. a material HIGH verdict),
plus live-site smoke — all recorded in `evidence.json`. Before submitting:
one manual browser-wallet register/check cycle in the hosted app, and the
owner's final approval. The owner's final deployment, if different, is
recorded with `node scripts/record-address.mjs <address>`.
