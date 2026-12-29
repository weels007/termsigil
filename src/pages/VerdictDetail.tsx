/** One verdict in full, read back by its exact ID. */

import type { ReactNode } from "react";
import { CategoryChips, Stamp } from "../components/Stamp";
import { EmptyState, ErrorState, LoadingState } from "../components/States";
import { useVerdictDetail } from "../hooks/useRegistry";
import { parsePositiveId } from "../lib/rules";
import { href, watchHref } from "../lib/router";

function RecordRow({ term, children }: { term: string; children: ReactNode }) {
  return (
    <>
      <dt>{term}</dt>
      <dd>{children}</dd>
    </>
  );
}

export function VerdictDetailPage({ id }: { id: string }) {
  const verdictId = parsePositiveId(id);
  if (verdictId === null) {
    return (
      <>
        <p className="kicker">Not in the ledger</p>
        <h1 className="page-title">No such entry</h1>
        <EmptyState title="That verdict ID is not a positive whole number.">
          <p>
            <a href={href("ledger")}>Browse the verdict ledger</a>
          </p>
        </EmptyState>
      </>
    );
  }
  return <VerdictDetail verdictId={verdictId} />;
}

function VerdictDetail({ verdictId }: { verdictId: number }) {
  const detail = useVerdictDetail(verdictId);
  if (detail.loading) {
    return <LoadingState what={`Reading verdict #${verdictId} by its exact ID…`} />;
  }
  if (detail.error) {
    return (
      <ErrorState title={`Verdict #${verdictId} could not be read`} error={detail.error} onRetry={detail.reload} />
    );
  }
  const v = detail.data;
  if (v === null) {
    return (
      <>
        <p className="kicker">Not in the ledger</p>
        <h1 className="page-title">No such entry</h1>
        <EmptyState title={`Verdict #${verdictId} does not exist on this contract.`}>
          <p>
            <a href={href("ledger")}>Browse the verdict ledger</a>
          </p>
        </EmptyState>
      </>
    );
  }
  return (
    <>
      <p className="kicker">Verdict #{v.verdict_id}</p>
      <h1 className="page-title">
        {v.material_change ? "Material change, sealed." : "No material change, sealed."}
      </h1>
      <p className="plain-lede">
        <Stamp severity={v.severity} big /> <CategoryChips categories={v.categories} />
      </p>
      <div className="sheet">
        <dl className="record">
          <RecordRow term="Watch">
            <a href={watchHref(v.watch_id)}>Watch #{v.watch_id}</a>
          </RecordRow>
          <RecordRow term="Policy URL judged">
            <a href={v.url} target="_blank" rel="noopener noreferrer">
              {v.url}
            </a>
          </RecordRow>
          <RecordRow term="Checked by">
            <span className="mono">{v.checked_by}</span>
          </RecordRow>
          <RecordRow term="Baseline revision">{v.baseline_revision}</RecordRow>
          <RecordRow term="Baseline fingerprint">
            <span className="mono">{v.baseline_fingerprint}</span>
          </RecordRow>
          <RecordRow term="Baseline hash">
            {v.baseline_hash ? (
              <span className="mono">{v.baseline_hash}</span>
            ) : (
              <span className="small">none supplied</span>
            )}
          </RecordRow>
          <RecordRow term="Evidence fingerprint">
            <span className="mono">{v.evidence_fingerprint}</span>
            <br />
            <span className="small">
              sha256 of the normalized live page text every validator fetched and agreed on.
            </span>
          </RecordRow>
        </dl>
        <h3>Advisory summary</h3>
        <div className="sheet-inset">
          <p>{v.summary}</p>
        </div>
        <p className="small">
          The summary is explanatory text for humans and is <strong>not</strong> consensus-bound.
          The bound, consequential fields are material change, exact severity, the exact category
          set, and the evidence fingerprint above. Software should act on those, never on the
          summary alone.
        </p>
      </div>
      <p>
        <a href={href("ledger")}>← Back to the verdict ledger</a>
      </p>
    </>
  );
}
