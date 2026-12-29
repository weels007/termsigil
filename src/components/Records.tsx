/** Ledger rows for watches and verdicts, shared by every list page. */

import type { ReactNode } from "react";
import { useWallet } from "../hooks/useWallet";
import { isSameAddress, shortHex } from "../lib/format";
import { verdictHref, watchHref } from "../lib/router";
import type { Verdict, Watch } from "../lib/types";
import { CategoryChips, Stamp } from "./Stamp";

export function LedgerTable({
  headers,
  children,
}: {
  headers: string[];
  children: ReactNode;
}) {
  return (
    <div className="table-scroll">
      <table className="ledger">
        <thead>
          <tr>
            {headers.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

export function WatchRow({ watch }: { watch: Watch }) {
  const wallet = useWallet();
  return (
    <tr>
      <td>
        <a className="record-link" href={watchHref(watch.id)}>
          #{watch.id} {watch.name}
        </a>
        <br />
        <span className="small mono">{shortHex(watch.url, 42, 14)}</span>
      </td>
      <td>
        <Stamp severity={watch.last_severity} />
        <br />
        <span className="small">
          {watch.checks > 0
            ? watch.last_material_change
              ? "material change"
              : "no material change"
            : "never checked"}
        </span>
      </td>
      <td>
        <span className={watch.active ? "status-active" : "status-paused"}>
          {watch.active ? "Active" : "Paused"}
        </span>
        <br />
        <span className="small">
          {watch.checks} check{watch.checks === 1 ? "" : "s"} · baseline rev.{" "}
          {watch.baseline_revision}
        </span>
      </td>
      <td>
        <span className="mono" title={watch.owner}>
          {shortHex(watch.owner)}
        </span>
        {isSameAddress(watch.owner, wallet.account) ? (
          <>
            <br />
            <span className="small">yours</span>
          </>
        ) : null}
      </td>
    </tr>
  );
}

export function VerdictRow({ verdict }: { verdict: Verdict }) {
  return (
    <tr>
      <td>
        <a className="record-link" href={verdictHref(verdict.verdict_id)}>
          Verdict #{verdict.verdict_id}
        </a>
        <br />
        <span className="small">
          on <a href={watchHref(verdict.watch_id)}>watch #{verdict.watch_id}</a> · baseline rev.{" "}
          {verdict.baseline_revision}
        </span>
      </td>
      <td>
        <Stamp severity={verdict.severity} />
        <br />
        <span className="small">
          {verdict.material_change ? "material change" : "no material change"}
        </span>
      </td>
      <td>
        <CategoryChips categories={verdict.categories} />
      </td>
      <td>
        <span className="small">{verdict.summary}</span>
        <br />
        <span className="small">
          <em>Advisory summary; bound fields are severity, categories, fingerprints.</em>
        </span>
      </td>
    </tr>
  );
}
