# Termsigil — research notes (API syntax verification)

Checked 2026-12-29 against official GenLayer documentation. Nothing here was
invented; points marked UNCERTAIN must be confirmed by compiling/deploying in
GenLayer Studio with Bolt's wallet before submission.

## Sources

- Your First Contract — https://docs.genlayer.com/developers/intelligent-contracts/first-contract
- Your First Intelligent Contract — https://docs.genlayer.com/developers/intelligent-contracts/first-intelligent-contract
- Collection Types — https://docs.genlayer.com/developers/intelligent-contracts/types/collections
- Contract Storage — https://docs.genlayer.com/developers/intelligent-contracts/storage
- The Equivalence Principle — https://docs.genlayer.com/developers/intelligent-contracts/equivalence-principle
- Calling LLMs — https://docs.genlayer.com/developers/intelligent-contracts/features/calling-llms
- Web Access — https://docs.genlayer.com/developers/intelligent-contracts/features/web-access
- Code Snippets — https://docs.genlayer.com/developers/intelligent-contracts/examples/snippets
- FetchWebContent example — https://docs.genlayer.com/developers/intelligent-contracts/examples/fetch-web-content

## Verified syntax used in `contracts/termsigil.py`

- Runner header at the very top of the file, version line + pinned dependency:
  `# v0.4.0` then
  `# { "Depends": "py-genlayer:kzybg95x1gn21dw72m7hyg0maaap04n4nx55j9yt6fkdqxtz6bz0" }`
  (exact hash taken from the current Collection Types / llms-full docs examples).
- Imports: `import genlayer as gl`, `from genlayer.storage import DynArray, TreeMap`,
  `from genlayer.types import *` (gives `Address`, `u32`, `u256`, …).
- Contract class extends `gl.contract.Contract`; only one contract class per file.
- Public methods decorated `@gl.public.view` (read-only) or `@gl.public.write`
  (state-changing); `__init__` is undecorated.
- Persistent fields are class-level type annotations. `list[T]` → `DynArray[T]`,
  `dict[K, V]` → `TreeMap[K, V]`, plain `int` is not supported for storage —
  use sized types such as `u32` / `u256`.
- Custom stored types are `@gl.storage.allow` + `@dataclass` classes with
  primitive/`Address`/`u32`/`bool`/`str` fields.
- `gl.message.sender_address` is the caller.
- Non-deterministic work (web + LLM) must run inside a no-argument function
  invoked through the Equivalence Principle (`gl.eq_principle.*` or
  `gl.vm.run_nondet`). Storage writes happen outside that function. To be safe
  across doc generations, Termsigil captures the watch URL/baseline into
  local variables before entering the non-deterministic block instead of
  reading storage inside it.
- Web: `gl.nondet.web.get(url)` returns a response whose `body` is `bytes`;
  `gl.nondet.web.render(url, mode="text")` renders JavaScript pages and returns
  readable text. Policy pages are often JS-rendered, so Termsigil uses
  `render(..., mode="text")` and defensively handles a `bytes` result too.
- LLM: `gl.nondet.exec_prompt(prompt, response_format="json")` returns the
  parsed JSON as a `dict`. Docs warn the shape is not guaranteed, so the
  contract validates/coerces every field and rejects off-enum severities.
  JSON floats cannot be returned from a non-deterministic block — Termsigil
  returns only `bool`/`str`/list-of-`str` fields.
- Equivalence: `gl.eq_principle.prompt_comparative(fn, principle="...")` —
  leader and validators each run `fn`, then a validator LLM judges whether the
  two results are equivalent under the stated principle. This fits Termsigil:
  validators must agree on the decision fields (`material_change`, and
  `severity` exactly or within one level) while summary wording may vary.
  Docs explicitly warn against leader-output-only validation; here every
  validator independently fetches the live page and re-judges it, so consensus
  is over the substance, not the formatting.
- Truncating fetched page text before prompting (docs suggest e.g. `page[:5000]`)
  keeps prompts focused; Termsigil uses 12,000 characters because policy
  documents are long, and says so in the prompt.

## UNCERTAIN — verify in Studio before submitting

1. `gl.eq_principle.prompt_comparative` availability under the
   `import genlayer as gl` style in the pinned v0.4.0 runner. It is documented
   in the Equivalence Principle page and used in deployed Studio contracts
   written in the older `from genlayer import *` style. If Studio rejects it,
   fall back to a custom `gl.vm.run_nondet(leader_fn, validator_fn)` pair that
   re-runs the judgment and compares `material_change`/`severity` fields
   (also documented), or switch imports to the older style.
2. Exact return type of `gl.nondet.web.render(url, mode="text")` (`str`
   expected; contract handles `bytes` defensively).
3. `str(Address)` formatting for view-method JSON output. If it does not render
   as a hex address in Studio, store the owner also as a plain string.
4. Whether the pinned runner hash above is the one Studio/Testnet Bradbury
   currently accepts for new deploys; Studio may rewrite/require its current
   header on deploy. The header must stay pinned — never `py-genlayer:test`
   or `latest`.
5. View methods returning JSON strings are used instead of `dict`/`list`
   returns to keep calldata encoding conservative; confirm the Studio UI
   displays them readably (it should, as plain strings).

## Why this is not a deterministic contract in disguise

The stored outcome of `check_watch` — `material_change`, `severity`,
`summary`, `categories` — is decided entirely by validators fetching the live
policy page and judging it against the stored baseline under the Equivalence
Principle. There is no hash comparison, keyword list, or fixed rule that
determines the verdict; the same page text can legitimately produce a
different verdict against a different baseline. Deterministic code only does
bookkeeping: registration, ownership checks, storage of the agreed verdict.

## Update 2026-12-29 — quality pass (supersedes prompt_comparative design above)

- Replaced `gl.eq_principle.prompt_comparative` (severity within one level)
  with a custom `gl.vm.run_nondet` leader/validator pair per the official
  write-contract skill: validator independently fetches the stored URL and
  judges; consensus binds exactly material_change, severity, category set,
  and the sha256 evidence fingerprint. Summary is advisory only.
- Errors classified `[EXPECTED]/[EXTERNAL]/[TRANSIENT]/[LLM_ERROR]` with
  the canonical leader-error handler; no bare `ValueError`. Malformed or
  contradictory LLM output is rejected, not normalised.
- Verdicts carry verdict_id (returned), original URL, baseline
  fingerprint/revision, evidence fingerprint; indexed per watch via
  `TreeMap[u32, DynArray[u32]]` (proven in direct tests). Baseline updates
  archive revisions. URL validation rejects credentials, fragments,
  localhost, private/loopback/link-local IPs, dotless hosts. Duplicate
  owner+URL+baseline registration reverts. Page cap raised to 40,000
  normalized chars; hitting it is a truncated-evidence rejection.
- Official skills used (read-only): write-contract, genvm-lint,
  direct-tests, integration-tests from genlayerlabs/skills. Direct tests
  in `tests/direct/` (GENVM_VERSION=v0.6.0-rc14, double-json.dumps LLM
  mocks, run_validator replay). Fee-aware gltest e2e in
  `tests/integration/` for the coordinator to run on StudioNet.
- Use-case positioning corrected: competitors (changedetection.io,
  Visualping) already have AI summaries/importance flags; Termsigil is
  positioned as public verdict infrastructure for wallets/dApps + power
  users, not a consumer monitor clone. See README "Use case".
