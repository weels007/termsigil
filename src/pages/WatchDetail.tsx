/**
 * One watch in full: committed baseline, revision archive, its verdicts,
 * and actions. Checking is open to anyone on an active watch; baseline
 * updates and pause/resume are owner-only, enforced by the contract.
 */

import { useState, type ReactNode } from "react";
import { LedgerTable, VerdictRow } from "../components/Records";
import { CategoryChips, Stamp } from "../components/Stamp";
import { EmptyState, ErrorState, LoadingState } from "../components/States";
import { TxPanel, useTxRunner } from "../components/TxPanel";
import { useWatchDetail } from "../hooks/useRegistry";
import { useWallet } from "../hooks/useWallet";
import { isSameAddress, normalizeSpace, shortHex } from "../lib/format";
import {
  fetchVerdictById,
  fetchVerdictsForWatch,
  fetchWatch,
} from "../lib/genlayer";
import {
  correlateVerdict,
  extractVerdictIdFromReceipt,
  parsePositiveId,
  validateBaseline,
} from "../lib/rules";
import { href, verdictHref } from "../lib/router";
import { isContractError, type Verdict, type Watch } from "../lib/types";

function RecordRow({ term, children }: { term: string; children: ReactNode }) {
  return (
    <>
      <dt>{term}</dt>
      <dd>{children}</dd>
    </>
  );
}

function verdictOutcome(verdict: Verdict, method: string, ambiguous: boolean, onRefresh: () => void) {
  return (
    <>
      <p>
        <Stamp severity={verdict.severity} />{" "}
        <strong>
          <a href={verdictHref(verdict.verdict_id)}>Verdict #{verdict.verdict_id}</a>
        </strong>{" "}
        sealed on watch #{verdict.watch_id} —{" "}
        {verdict.material_change ? "material change found." : "no material change."}
      </p>
      <p>
        <CategoryChips categories={verdict.categories} />
      </p>
      <p>
        {verdict.summary}{" "}
        <span className="small">
          <em>(advisory summary)</em>
        </span>
      </p>
      <p className="small">
        Exact record read back by ID ({method}
        {ambiguous ? " — verify this is your check" : ""}). Evidence fingerprint{" "}
        <span className="mono">{shortHex(verdict.evidence_fingerprint, 16, 8)}</span>.
      </p>
      <p>
        <button type="button" className="btn btn-small" onClick={onRefresh}>
          Refresh this watch
        </button>
      </p>
    </>
  );
}

export function WatchDetailPage({ id }: { id: string }) {
  const watchId = parsePositiveId(id);
  if (watchId === null) {
    return (
      <>
        <p className="kicker">Not in the ledger</p>
        <h1 className="page-title">No such entry</h1>
        <EmptyState title="That watch ID is not a positive whole number.">
          <p>
            <a href={href("registry")}>Browse the watch registry</a>
          </p>
        </EmptyState>
      </>
    );
  }
  return <WatchDetail watchId={watchId} />;
}

function WatchDetail({ watchId }: { watchId: number }) {
  const detail = useWatchDetail(watchId);
  const wallet = useWallet();
  const { tx, pending, run, confirm, cancel, running } = useTxRunner();
  const [baselineOpen, setBaselineOpen] = useState(false);
  const [newBaseline, setNewBaseline] = useState("");
  const [newHash, setNewHash] = useState("");
  const [baselineErrors, setBaselineErrors] = useState<{ baseline?: string; hash?: string }>({});

  if (detail.loading) {
    return <LoadingState what={`Reading watch #${watchId}, its baseline revisions, and its verdicts…`} />;
  }
  if (detail.error) {
    return (
      <ErrorState title={`Watch #${watchId} could not be read`} error={detail.error} onRetry={detail.reload} />
    );
  }
  const watch: Watch | null = detail.data?.watch ?? null;
  if (watch === null || !detail.data) {
    return (
      <>
        <p className="kicker">Not in the ledger</p>
        <h1 className="page-title">No such entry</h1>
        <EmptyState title={`Watch #${watchId} does not exist on this contract.`}>
          <p>
            <a href={href("registry")}>Browse the watch registry</a> or{" "}
            <a href={href("ledger")}>the verdict ledger</a>.
          </p>
        </EmptyState>
      </>
    );
  }

  const { revisions, verdicts, latest } = detail.data;
  const isOwner = isSameAddress(watch.owner, wallet.account);

  const runCheck = () => {
    run({
      title: `Checking watch #${watch.id} against the live page`,
      review: {
        action: `Run a check on watch #${watch.id}`,
        rows: [
          ["Watch", `#${watch.id} — ${watch.name}`],
          ["Policy URL fetched by validators", watch.url],
          ["Baseline revision judged against", String(watch.baseline_revision)],
        ],
      },
      functionName: "check_watch",
      args: [watch.id],
      // Snapshot the verdict ID set for this watch BEFORE sending, so the
      // new verdict is correlated by exact ID, never by "latest".
      snapshot: async () => {
        const before = await fetchVerdictsForWatch(watch.id, true);
        return { preVerdictIds: new Set(before.map((v) => Number(v.verdict_id))) };
      },
      correlate: async (receipt, snap) => {
        const receiptVerdictId = extractVerdictIdFromReceipt(receipt);
        if (receiptVerdictId !== null) {
          const exact = await fetchVerdictById(receiptVerdictId, true);
          if (!isContractError(exact) && Number(exact.watch_id) === watch.id) {
            return {
              ok: true,
              body: verdictOutcome(exact, "the verdict_id returned in the receipt", false, detail.reload),
            };
          }
        }
        const after = await fetchVerdictsForWatch(watch.id, true);
        const { record, method, ambiguous } = correlateVerdict({
          receiptVerdictId,
          verdictsForWatch: after,
          preVerdictIds: snap.preVerdictIds,
        });
        if (record === null) return { ok: false, body: null };
        const exact = await fetchVerdictById(record.verdict_id, true);
        return {
          ok: true,
          body: verdictOutcome(
            isContractError(exact) ? record : exact,
            method,
            ambiguous ?? false,
            detail.reload,
          ),
        };
      },
    });
  };

  const runToggle = () => {
    const target = !watch.active;
    run({
      title: `${target ? "Resuming" : "Pausing"} watch #${watch.id}`,
      review: {
        action: `${target ? "Resume" : "Pause"} watch #${watch.id}`,
        rows: [
          ["Watch", `#${watch.id} — ${watch.name}`],
          ["New state", target ? "active (checks allowed)" : "paused (checks refused)"],
        ],
      },
      functionName: "set_active",
      args: [watch.id, target],
      snapshot: async () => ({ wasActive: watch.active }),
      correlate: async () => {
        const after = await fetchWatch(watch.id, true);
        if (!isContractError(after) && after.active === target) {
          return {
            ok: true,
            body: (
              <>
                <p>
                  Watch #{watch.id} is now <strong>{target ? "active" : "paused"}</strong>,
                  confirmed by reading it back.
                </p>
                <p>
                  <button type="button" className="btn btn-small" onClick={detail.reload}>
                    Refresh this watch
                  </button>
                </p>
              </>
            ),
          };
        }
        return { ok: false, body: null };
      },
    });
  };

  const submitBaseline = (event: React.FormEvent) => {
    event.preventDefault();
    const { errors, value } = validateBaseline(newBaseline, newHash);
    setBaselineErrors(errors);
    if (Object.keys(errors).length > 0) return;
    run({
      title: `Updating baseline of watch #${watch.id}`,
      review: {
        action: `Replace the baseline of watch #${watch.id}`,
        rows: [
          ["Watch", `#${watch.id} — ${watch.name}`],
          ["Current baseline revision (archived)", String(watch.baseline_revision)],
          ["New baseline summary", value.baselineSummary],
          ["Baseline hash", value.baselineHash || "none supplied"],
        ],
      },
      functionName: "update_baseline",
      args: [watch.id, value.baselineSummary, value.baselineHash],
      snapshot: async () => ({ revision: watch.baseline_revision }),
      correlate: async (_receipt, snap) => {
        const after = await fetchWatch(watch.id, true);
        if (!isContractError(after) && after.baseline_revision === snap.revision + 1) {
          return {
            ok: true,
            body: (
              <>
                <p>
                  Baseline is now revision <strong>{after.baseline_revision}</strong> with
                  fingerprint{" "}
                  <span className="mono">{shortHex(after.baseline_fingerprint, 16, 8)}</span>,
                  confirmed by reading the watch back. Revision {snap.revision} remains archived
                  below.
                </p>
                <p>
                  <button type="button" className="btn btn-small" onClick={detail.reload}>
                    Refresh this watch
                  </button>
                </p>
              </>
            ),
          };
        }
        return { ok: false, body: null };
      },
    });
  };

  return (
    <>
      <p className="kicker">Watch #{watch.id}</p>
      <h1 className="page-title">{watch.name}</h1>
      <p className="plain-lede">
        <Stamp severity={watch.last_severity} big />{" "}
        <span className={watch.active ? "status-active" : "status-paused"}>
          {watch.active ? "Active" : "Paused"}
        </span>{" "}
        · {watch.checks} check{watch.checks === 1 ? "" : "s"}
        {latest ? (
          <>
            {" "}
            · latest <a href={verdictHref(latest.verdict_id)}>verdict #{latest.verdict_id}</a>
          </>
        ) : (
          " · never checked"
        )}
      </p>

      <div className="sheet">
        <dl className="record">
          <RecordRow term="Policy URL">
            <a href={watch.url} target="_blank" rel="noopener noreferrer">
              {watch.url}
            </a>
          </RecordRow>
          <RecordRow term="Owner">
            <span className="mono">{watch.owner}</span>
            {isOwner ? " (you)" : ""}
          </RecordRow>
          <RecordRow term="Baseline revision">{watch.baseline_revision}</RecordRow>
          <RecordRow term="Baseline fingerprint">
            <span className="mono">{watch.baseline_fingerprint}</span>
          </RecordRow>
          <RecordRow term="Baseline hash (owner-supplied)">
            {watch.baseline_hash ? (
              <span className="mono">{watch.baseline_hash}</span>
            ) : (
              <span className="small">none supplied</span>
            )}
          </RecordRow>
          <RecordRow term="Last material change">
            {watch.checks > 0 ? (watch.last_material_change ? "Yes" : "No") : "No check yet"}
          </RecordRow>
          <RecordRow term="Last advisory summary">
            {watch.last_summary ? (
              <>
                {watch.last_summary}{" "}
                <span className="small">
                  <em>(advisory, not consensus-bound)</em>
                </span>
              </>
            ) : (
              <span className="small">none</span>
            )}
          </RecordRow>
        </dl>

        <h3>Accepted baseline, as committed</h3>
        <div className="sheet-inset">
          <p>{watch.baseline_summary}</p>
        </div>

        <h3>Actions</h3>
        <div className="hero-cta" style={{ marginTop: "0.6rem" }}>
          <button
            type="button"
            className="btn btn-seal"
            disabled={!watch.active || running}
            onClick={runCheck}
          >
            Run a check now
          </button>
          {!watch.active ? (
            <span className="small">
              This watch is paused; checks are refused by the contract until the owner resumes it.
            </span>
          ) : null}
          {isOwner ? (
            <>
              <button type="button" className="btn" disabled={running} onClick={runToggle}>
                {watch.active ? "Pause watch" : "Resume watch"}
              </button>
              <button
                type="button"
                className="btn"
                aria-expanded={baselineOpen}
                onClick={() => setBaselineOpen((open) => !open)}
              >
                Update baseline
              </button>
            </>
          ) : null}
        </div>
        {wallet.account === null ? (
          <p className="small">
            Checking is open to anyone, but submitting the transaction needs a connected wallet.
            Owner-only actions (update baseline, pause/resume) appear when the owning wallet is
            connected.
          </p>
        ) : !isOwner ? (
          <p className="small">
            You are not this watch's owner, so baseline updates and pause/resume are unavailable —
            the contract enforces this, not just the page.
          </p>
        ) : null}

        {isOwner && baselineOpen ? (
          <form className="sheet-inset" onSubmit={submitBaseline} noValidate>
            <h3>Accept new terms as the baseline</h3>
            <p className="small">
              The current baseline (revision {watch.baseline_revision}) is archived on-chain before
              the new one is committed; verdict history is never rewritten. Only do this when you
              have actually accepted the new terms.
            </p>
            <div className="field">
              <label htmlFor="b-summary">New baseline summary</label>
              <textarea
                id="b-summary"
                rows={5}
                maxLength={4200}
                value={newBaseline}
                aria-invalid={baselineErrors.baseline ? "true" : "false"}
                aria-describedby="b-summary-hint"
                onChange={(e) => setNewBaseline(e.target.value)}
              />
              <p className="hint" id="b-summary-hint">
                Plain language, 40–4000 characters.{" "}
                <span className="count">
                  {normalizeSpace(newBaseline).length} / 4000 characters (minimum 40)
                </span>
              </p>
              {baselineErrors.baseline ? (
                <p className="field-error" role="alert">
                  {baselineErrors.baseline}
                </p>
              ) : null}
            </div>
            <div className="field">
              <label htmlFor="b-hash">Baseline hash (optional)</label>
              <input
                type="text"
                id="b-hash"
                maxLength={160}
                autoComplete="off"
                value={newHash}
                aria-invalid={baselineErrors.hash ? "true" : "false"}
                onChange={(e) => setNewHash(e.target.value)}
              />
              <p className="hint">An off-chain hash of the accepted document, at most 128 characters.</p>
              {baselineErrors.hash ? (
                <p className="field-error" role="alert">
                  {baselineErrors.hash}
                </p>
              ) : null}
            </div>
            <button type="submit" className="btn btn-seal" disabled={running}>
              Commit new baseline
            </button>
          </form>
        ) : null}

        <TxPanel tx={tx} pending={pending} onConfirm={confirm} onCancel={cancel} />
      </div>

      <h2 className="section-title">Baseline revisions</h2>
      {revisions.length > 0 ? (
        <LedgerTable headers={["Revision", "Committed baseline"]}>
          {revisions
            .slice()
            .reverse()
            .map((r) => (
              <tr key={r.revision}>
                <td>
                  Revision {r.revision} {r.current ? <span className="chip">current</span> : null}
                </td>
                <td>
                  {r.baseline_summary}
                  <br />
                  <span className="small mono">
                    fingerprint {shortHex(r.baseline_fingerprint, 16, 8)}
                  </span>
                  {r.baseline_hash ? (
                    <>
                      <br />
                      <span className="small mono">hash {r.baseline_hash}</span>
                    </>
                  ) : null}
                  {r.replaced_by ? (
                    <>
                      <br />
                      <span className="small">
                        replaced by <span className="mono">{shortHex(r.replaced_by)}</span>
                      </span>
                    </>
                  ) : null}
                </td>
              </tr>
            ))}
        </LedgerTable>
      ) : (
        <EmptyState title="No revision history read">
          <p>The contract returned no baseline revisions for this watch.</p>
        </EmptyState>
      )}

      <h2 className="section-title">Verdicts for this watch ({verdicts.length})</h2>
      {verdicts.length > 0 ? (
        <LedgerTable headers={["Verdict", "Severity", "Categories", "Advisory summary"]}>
          {verdicts
            .slice()
            .reverse()
            .map((v) => (
              <VerdictRow key={v.verdict_id} verdict={v} />
            ))}
        </LedgerTable>
      ) : (
        <EmptyState title="No verdicts yet">
          <p>
            Nobody has run a check on this watch. The first check seals verdict evidence here,
            permanently.
          </p>
        </EmptyState>
      )}
    </>
  );
}
