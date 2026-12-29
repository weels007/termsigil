/**
 * Guard check: find watch(es) by ID or URL on-chain and show the latest
 * sealed verdict — the same read a wallet or dApp makes before a signature.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { CategoryChips, Stamp } from "../components/Stamp";
import { CopyButton, EmptyState, ErrorState, LoadingState } from "../components/States";
import { fetchLatestVerdictOrNull } from "../hooks/useRegistry";
import { shortHex } from "../lib/format";
import { CONTRACT_ADDRESS, DEPLOYMENT_LABEL, fetchAllWatches, fetchWatch } from "../lib/genlayer";
import { parsePositiveId } from "../lib/rules";
import { href, verdictHref, watchHref } from "../lib/router";
import { isContractError, type Verdict, type Watch } from "../lib/types";

interface GuardMatch {
  watch: Watch;
  latest: Verdict | null;
}

function GuardCard({ watch, latest }: GuardMatch) {
  return (
    <div className="sheet-inset">
      <h3>
        <a href={watchHref(watch.id)}>
          Watch #{watch.id} — {watch.name}
        </a>
      </h3>
      <p className="small mono">{watch.url}</p>
      <p className="small">
        <span className={watch.active ? "status-active" : "status-paused"}>
          {watch.active ? "Active" : "Paused"}
        </span>{" "}
        · {watch.checks} check{watch.checks === 1 ? "" : "s"} · baseline rev.{" "}
        {watch.baseline_revision}
      </p>
      {latest === null ? (
        <>
          <p>
            <span className="stamp stamp-NONE">UNCHECKED</span>
          </p>
          <p>
            This watch exists but has never been checked, so there is no sealed verdict to rely on
            yet.
          </p>
        </>
      ) : (
        <>
          <p>
            <Stamp severity={latest.severity} big />
          </p>
          <p>
            <strong>
              {latest.material_change
                ? "Material change since the accepted baseline."
                : "No material change since the accepted baseline."}
            </strong>
          </p>
          <p>
            <CategoryChips categories={latest.categories} />
          </p>
          <p>
            {latest.summary}{" "}
            <span className="small">
              <em>(advisory summary)</em>
            </span>
          </p>
          <p className="small">
            Sealed as <a href={verdictHref(latest.verdict_id)}>verdict #{latest.verdict_id}</a>{" "}
            against baseline revision {latest.baseline_revision} · evidence fingerprint{" "}
            <span className="mono">{shortHex(latest.evidence_fingerprint, 16, 8)}</span>
          </p>
        </>
      )}
    </div>
  );
}

function integrationSnippet(): string {
  return [
    "import { createClient } from 'genlayer-js';",
    "import { studionet } from 'genlayer-js/chains';",
    "",
    "const client = createClient({ chain: studionet });",
    "",
    "// Latest sealed verdict for a watch (JSON string).",
    "const raw = await client.readContract({",
    `  address: '${CONTRACT_ADDRESS}', // Termsigil, ${DEPLOYMENT_LABEL}`,
    "  functionName: 'get_latest_verdict',",
    "  args: [watchId],",
    "});",
    "const verdict = JSON.parse(raw);",
    "if (!verdict.error && verdict.material_change &&",
    "    (verdict.severity === 'HIGH' || verdict.severity === 'CRITICAL')) {",
    "  // Warn before prompting the signature; link verdict.verdict_id.",
    "  warnUser(verdict.categories); // consensus-bound; summary is advisory",
    "}",
  ].join("\n");
}

export function GuardCheckPage({ initialQuery }: { initialQuery: string }) {
  const [query, setQuery] = useState(initialQuery);
  const [matches, setMatches] = useState<GuardMatch[] | null>(null);
  const [searched, setSearched] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const runToken = useRef(0);

  const runCheck = useCallback(async (raw: string) => {
    const q = raw.trim();
    const token = runToken.current + 1;
    runToken.current = token;
    setSearched(q);
    setError(null);
    if (!q) {
      setMatches(null);
      return;
    }
    setLoading(true);
    try {
      let found: Watch[];
      const asId = parsePositiveId(q);
      if (asId !== null) {
        const watch = await fetchWatch(asId);
        found = isContractError(watch) ? [] : [watch];
      } else {
        const all = await fetchAllWatches();
        const needle = q.toLowerCase();
        found = all.filter(
          (w) =>
            w.url.toLowerCase() === needle ||
            w.url.toLowerCase().includes(needle) ||
            w.name.toLowerCase().includes(needle),
        );
      }
      const cards: GuardMatch[] = [];
      for (const watch of found) {
        cards.push({ watch, latest: await fetchLatestVerdictOrNull(watch.id) });
      }
      if (runToken.current !== token) return;
      setMatches(cards);
    } catch (err) {
      if (runToken.current !== token) return;
      setError(err);
      setMatches(null);
    } finally {
      if (runToken.current === token) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (initialQuery) void runCheck(initialQuery);
    // Only the deep-linked query auto-runs; later edits go through submit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const snippet = integrationSnippet();

  return (
    <>
      <p className="kicker">Guard check</p>
      <h1 className="page-title">Before you sign, check the seal</h1>
      <p className="plain-lede">
        Enter a watch ID, or a policy URL (or part of one). Termsigil finds the matching watch(es)
        on-chain and shows the latest sealed verdict for each — the same read a wallet or dApp
        makes before prompting a signature.
      </p>
      <div className="sheet">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            window.history.replaceState(null, "", `#/guard?q=${encodeURIComponent(query.trim())}`);
            void runCheck(query);
          }}
        >
          <div className="field">
            <label htmlFor="g-query">Watch ID or policy URL</label>
            <input
              type="text"
              id="g-query"
              autoComplete="off"
              placeholder="e.g. 1 — or https://example.com/legal/terms"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <button type="submit" className="btn btn-seal" disabled={loading}>
            {loading ? "Checking…" : "Check the seal"}
          </button>
        </form>

        {loading ? (
          <LoadingState what="Searching the on-chain registry…" />
        ) : error ? (
          <ErrorState title="The guard check could not be read" error={error} onRetry={() => void runCheck(searched)} />
        ) : matches !== null && matches.length === 0 ? (
          <EmptyState title="No watch found">
            <p>
              No watch on this contract matches “{searched}”. Nobody has sealed those terms yet —
              which is itself information worth having before you sign.
            </p>
            <p>
              <a className="btn btn-seal" href={href("register")}>
                Register a watch for it
              </a>
            </p>
          </EmptyState>
        ) : matches !== null ? (
          <>
            <p className="small">
              {matches.length} matching watch{matches.length === 1 ? "" : "es"} found on-chain.
            </p>
            {matches.map((m) => (
              <GuardCard key={m.watch.id} watch={m.watch} latest={m.latest} />
            ))}
          </>
        ) : null}
      </div>

      <h2 className="section-title">For wallets &amp; dApps: the integration read</h2>
      <p className="plain-lede">
        One view call returns the latest verdict for a watch. Warn the user when{" "}
        <span className="mono">material_change</span> is true at HIGH or CRITICAL severity, and
        link them to the verdict record. Act on the consensus-bound fields; treat the summary as
        advisory.
      </p>
      <div className="snippet-head">
        <h3>Read the seal from your app</h3>
        <CopyButton text={snippet} label="Copy snippet" />
      </div>
      <pre className="snippet">
        <code>{snippet}</code>
      </pre>
      <p className="small">
        The same pattern reads <span className="mono">get_watch</span>,{" "}
        <span className="mono">get_verdict_by_id</span>, and the paginated registry and ledger
        ranges.
      </p>
    </>
  );
}
