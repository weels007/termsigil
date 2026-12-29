# Termsigil

**Public materiality verdicts for terms changes — infrastructure wallets and
dApps check before prompting a signature.**

Live app: **https://termsigil.vercel.app/** (mirror:
https://weels007.github.io/termsigil/)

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

Four explicit suites, plus lint and frontend rule tests. Direct and
adversarial run offline in direct mode (mocked web/LLM); integration and
e2e run live against StudioNet with real GenVM consensus, fee-aware
writes (estimates quoted from the network,
`distribution`/`messageAllocations`/`feeValue` passed through), and
`tx_execution_succeeded` + ACCEPTED -> FINALIZED asserted on every write.
Shared direct-mode fixtures live in `tests/conftest.py`; shared live
helpers (signing account, fees, lifecycle assertions) in
`tests/live_support.py`. Live suites sign with the dedicated funded
StudioNet test wallet when its key file exists outside the repo
(`TERMSIGIL_TEST_WALLET_FILE`, else `../.private/test-wallet.json`),
otherwise a throwaway gltest account; the key is never committed.

| Suite | Path | Covers | Result (2026-12-29) |
|:--|:--|:--|:--|
| Lint | `contracts/termsigil.py` | genvm-linter 0.12.0-rc.1 | clean: `{"ok":true,"lint":{"ok":true,"passed":3},"validate":{"ok":true,"contract":"Termsigil","methods":17,"view_methods":13,"write_methods":4,"ctor_params":0}}` |
| Direct | `tests/direct/` | Core state/check/validator: registration + fingerprint commit, validation boundaries, URL validation, duplicates, baseline revisions, pause/resume, views, material/no-material checks, malformed/off-enum/contradictory LLM rejection, fetch-failure/truncated/HTML-only handling with undetermined-then-retry, per-watch indexing, validator replay per bound field + leader-error paths | **72 passed** |
| Adversarial | `tests/adversarial/` | Injection in page, baseline, watch name, and via baseline update (delimiter neutralization; fake verdicts never stored; summary injection advisory-only); SSRF/private-IP/CGNAT/multicast/credential/fragment/control-char/encoded URL tricks; duplicate collisions (case, whitespace, sibling update); unauthorized update/pause/resume, checker privilege-escalation; malformed LLM variants + retry; truncated-at-cap+1 + retry; interleaved cross-selection; validator severity/category disagreement | **49 passed** |
| Integration | `tests/integration/` | Method-level live StudioNet: fresh deploy, empty-registry views, `register_watch`, `get_watch_count`/`get_watch`/`get_latest_verdict`, `check_watch`, read-back by `verdict_id`, per-watch index | **1 passed, live** (evidence below) |
| E2E | `tests/e2e/` | Full user journey live: deploy -> register real IANA policy watch -> check -> verdict FINALIZED -> guard read path (`get_latest_verdict` + by-ID, as Guard Check does) -> owner `update_baseline` archiving revision 1 -> re-check -> verdict 2 by ID, history preserved | **1 passed, live** (evidence below) |
| Frontend | `frontend-tests/` | Pure-rule unit tests (`npm run test:frontend`); typecheck/build clean; 28/28 headless-browser checks, zero console errors | **13/13 passed** |

Direct + adversarial total: **121 passed, 0 failed** (genlayer-test
0.31.0rc1, `GENVM_VERSION=v0.6.0-rc14`, double-`json.dumps` LLM mocks).
CI (`.github/workflows/ci.yml`) runs lint + direct + adversarial +
frontend on push/PR; integration/e2e are manual live runs (fee-bearing).

Live evidence (2026-12-29, StudioNet, dedicated test wallet
`0x4192Df1FfeB46dBA048c545194ECCd0AaDA43d3b`, every tx ACCEPTED ->
FINALIZED with successful execution):

- Integration: fresh contract
  `0xe077958C44C23BB1D49E1E31F24771e6d2e9A40A`; deploy tx
  `0x1e10da91f92cc3289aab761e8227acd68d24aafc3590d6ff1f5264a10d89600d`,
  register tx
  `0x0f0abe45c6c4b5d77d5fbadd0116f38eb3e69068d7619005eedf669f1c62f778`,
  check tx
  `0x0fc8cd290aa19558558b7a7d4547babb6dd524fc03982257a0e8f2780e33fd3a`;
  verdict_id 1 read back: material_change=false, severity NONE,
  categories [], evidence fingerprint
  `6a3e6e2b437b953343389f66b5b7f9ab88d5e45fa638bde7cf90b28cb0b9d8a0`.
- E2E: fresh contract `0x28b017983a4C6D1E4DEfDd21D21fA7a3e8E256fB`;
  deploy tx
  `0x16a241989b652349de2c658f1046fb572b77b2c2d35cfe963bef37f920914117`,
  register tx
  `0x9634706a62be51c433b63dafbcecbd510c6d6ed8fcd7e76bcd244acf31b5bef9`,
  check tx
  `0xae6a2ae0db6087af1524150fe4ba5947aecf35c5954a74254318c77f06664f4d`
  (verdict 1: NONE, baseline revision 1), update_baseline tx
  `0xe8619496fa5de637e5e3c6db3f2be300e90d67d190e65adc50b0be70eb7299fb`
  (revision 1 archived, revision 2 current), re-check tx
  `0x5491fe483c8f481fa59df58ea9c89eb4b4a869274a41495fce46f9ee6988fa3b`
  (verdict 2: NONE, baseline revision 2, read back by ID; verdict 1
  history unchanged).

Earlier evidence retained: the previous integration test also passed on
GLSim with installed web/LLM mocks (disclosed as mocked) and on StudioNet
(test deployment `0xB35cD589E70fCa1c8e3dB3ecDf57f71Fbc55E8D6`). Real-wallet
e2e (`scripts/real-wallet-e2e.mjs`) deployed the canonical contract below
via the frontend's genlayer-js write path; browser-extension signing
itself still needs one manual cycle in a real wallet.

Run the suites:

```bash
pip install -r requirements.txt
genvm-lint check contracts/termsigil.py --json
GENVM_VERSION=v0.6.0-rc14 pytest tests/direct/ -q        # 72 passed
GENVM_VERSION=v0.6.0-rc14 pytest tests/adversarial/ -q   # 49 passed
gltest tests/integration/ -v -s --network studionet      # live, fee-bearing
gltest tests/e2e/ -v -s --network studionet              # live, fee-bearing
npm run test:frontend                                    # 13 passed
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
verdict #1 NONE read back by `verdict_id`. The frontend reads this
contract by default. See `DEPLOY.md` for redeploy/record-address steps and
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
live StudioNet integration and e2e suites, real-wallet e2e, frontend
build/typecheck/browser
pass. Before submitting: publish the repo, host the app, run one manual
browser-wallet cycle, and fill the evidence placeholders in
`SUBMISSION.md`. The owner's final deployment, if different, is recorded
with `node scripts/record-address.mjs <address>`.
