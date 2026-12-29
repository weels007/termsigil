/** Verdict ledger: every verdict ever sealed, paged in without a cap. */

import { useMemo, useState } from "react";
import { LedgerTable, VerdictRow } from "../components/Records";
import { EmptyState, ErrorState, LoadingState } from "../components/States";
import { useVerdicts } from "../hooks/useRegistry";
import { filterVerdicts } from "../lib/rules";
import { href } from "../lib/router";
import { SEVERITIES } from "../lib/types";

export function VerdictLedgerPage() {
  const verdicts = useVerdicts();
  const [query, setQuery] = useState("");
  const [severity, setSeverity] = useState("");
  const [material, setMaterial] = useState("");

  const shown = useMemo(() => {
    if (!verdicts.data) return [];
    return filterVerdicts(verdicts.data, { query, severity, material })
      .slice()
      .sort((a, b) => b.verdict_id - a.verdict_id);
  }, [verdicts.data, query, severity, material]);

  return (
    <>
      <p className="kicker">Verdict ledger</p>
      <h1 className="page-title">Every verdict ever sealed</h1>
      <p className="plain-lede">
        Append-only and complete: all verdicts are paged in from{" "}
        <span className="mono">get_verdicts_range</span> until the ledger is exhausted. Each
        verdict keeps the original URL, the baseline fingerprint and revision it was judged
        against, and the fingerprint of the fetched page.
      </p>

      {verdicts.loading ? (
        <LoadingState what="Paging through the verdict ledger…" />
      ) : verdicts.error ? (
        <ErrorState title="The ledger could not be read" error={verdicts.error} onRetry={verdicts.reload} />
      ) : verdicts.data && verdicts.data.length === 0 ? (
        <EmptyState title="No verdicts sealed yet">
          <p>The ledger is empty on this deployment. Verdicts appear here permanently once a check finalizes.</p>
          <p>
            <a className="btn btn-seal" href={href("register")}>
              Register a watch
            </a>
          </p>
        </EmptyState>
      ) : verdicts.data ? (
        <>
          <form className="filters" onSubmit={(e) => e.preventDefault()}>
            <div className="field">
              <label htmlFor="v-query">Search URL, category, checker, or #id</label>
              <input
                type="search"
                id="v-query"
                autoComplete="off"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <div className="field narrow">
              <label htmlFor="v-severity">Severity</label>
              <select id="v-severity" value={severity} onChange={(e) => setSeverity(e.target.value)}>
                <option value="">Any severity</option>
                {SEVERITIES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            <div className="field narrow">
              <label htmlFor="v-material">Material change</label>
              <select id="v-material" value={material} onChange={(e) => setMaterial(e.target.value)}>
                <option value="">Either</option>
                <option value="material">Material only</option>
                <option value="none">No material change</option>
              </select>
            </div>
          </form>
          <p className="small" aria-live="polite">
            Showing {shown.length} of {verdicts.data.length} verdicts read from chain.
          </p>
          {shown.length > 0 ? (
            <LedgerTable headers={["Verdict", "Severity", "Categories", "Advisory summary"]}>
              {shown.map((v) => (
                <VerdictRow key={v.verdict_id} verdict={v} />
              ))}
            </LedgerTable>
          ) : (
            <EmptyState title="No verdicts match">
              <p>No verdict in the complete ledger matches those filters.</p>
            </EmptyState>
          )}
        </>
      ) : null}
    </>
  );
}
