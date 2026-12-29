/** Watch registry: every watch on the contract, paged in without a cap. */

import { useMemo, useState } from "react";
import { LedgerTable, WatchRow } from "../components/Records";
import { EmptyState, ErrorState, LoadingState } from "../components/States";
import { useWatches } from "../hooks/useRegistry";
import { useWallet } from "../hooks/useWallet";
import { filterWatches } from "../lib/rules";
import { href } from "../lib/router";
import { SEVERITIES } from "../lib/types";

export function RegistryPage() {
  const watches = useWatches();
  const wallet = useWallet();
  const [query, setQuery] = useState("");
  const [severity, setSeverity] = useState("");
  const [status, setStatus] = useState("");
  const [mine, setMine] = useState(false);

  const shown = useMemo(() => {
    if (!watches.data) return [];
    return filterWatches(watches.data, { query, severity, status, mine }, wallet.account)
      .slice()
      .sort((a, b) => b.id - a.id);
  }, [watches.data, query, severity, status, mine, wallet.account]);

  return (
    <>
      <p className="kicker">Watch registry</p>
      <h1 className="page-title">Every watch on the contract</h1>
      <p className="plain-lede">
        All watches are read from chain, page by page, with no cap. Search and filters run over
        that complete set.
      </p>

      {watches.loading ? (
        <LoadingState what="Paging through get_watches_range until the registry is exhausted…" />
      ) : watches.error ? (
        <ErrorState title="The registry could not be read" error={watches.error} onRetry={watches.reload} />
      ) : watches.data && watches.data.length === 0 ? (
        <EmptyState title="No watches registered yet">
          <p>
            This deployment's registry is empty. The first watch will appear here the moment its
            registration finalizes.
          </p>
          <p>
            <a className="btn btn-seal" href={href("register")}>
              Register the first watch
            </a>
          </p>
        </EmptyState>
      ) : watches.data ? (
        <>
          <form className="filters" onSubmit={(e) => e.preventDefault()}>
            <div className="field">
              <label htmlFor="f-query">Search name, URL, owner, or #id</label>
              <input
                type="search"
                id="f-query"
                autoComplete="off"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <div className="field narrow">
              <label htmlFor="f-severity">Last severity</label>
              <select id="f-severity" value={severity} onChange={(e) => setSeverity(e.target.value)}>
                <option value="">Any severity</option>
                {SEVERITIES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            <div className="field narrow">
              <label htmlFor="f-status">Status</label>
              <select id="f-status" value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="">Active or paused</option>
                <option value="active">Active</option>
                <option value="paused">Paused</option>
              </select>
            </div>
            <label className="check-field">
              <input
                type="checkbox"
                checked={mine}
                disabled={wallet.account === null}
                onChange={(e) => setMine(e.target.checked)}
              />
              My watches only
              {wallet.account === null ? <span className="small">(connect a wallet)</span> : null}
            </label>
          </form>
          <p className="small" aria-live="polite">
            Showing {shown.length} of {watches.data.length} watches read from chain.
          </p>
          {shown.length > 0 ? (
            <LedgerTable headers={["Watch", "Last severity", "Status", "Owner"]}>
              {shown.map((w) => (
                <WatchRow key={w.id} watch={w} />
              ))}
            </LedgerTable>
          ) : (
            <EmptyState title="No watches match">
              <p>No watch in the full on-chain registry matches those filters. Loosen them to see the rest.</p>
            </EmptyState>
          )}
        </>
      ) : null}
    </>
  );
}
