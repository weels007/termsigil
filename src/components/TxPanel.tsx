/**
 * Transaction lifecycle, shown honestly: wallet confirmation, submitted,
 * ACCEPTED, FINALIZED, and exact-record read-back are distinct states.
 * A receipt or execution error stays failed; a finalized transaction whose
 * record cannot be correlated stays pending. Neither is ever success.
 *
 * Correlation: `snapshot` runs BEFORE the wallet prompt and captures the
 * relevant on-chain ID set; `correlate` runs after finalization and
 * selects the exact record the transaction created (see lib/rules).
 */

import { useCallback, useRef, useState, type ReactNode } from "react";
import { useWallet } from "../hooks/useWallet";
import { explainError, isWalletRejection } from "../lib/errors";
import { waitForAccepted, waitForFinalized, writeLedger } from "../lib/genlayer";
import { receiptExecutionState } from "../lib/rules";
import { explorerTx } from "../lib/wallet";
import { CopyButton } from "./States";

type StepKey = "wallet" | "submitted" | "accepted" | "finalized" | "readback";
type StepState = "todo" | "active" | "done" | "failed";

const STEPS: Array<[StepKey, string]> = [
  ["wallet", "Wallet confirmation"],
  ["submitted", "Submitted to Studionet"],
  ["accepted", "Accepted by validators"],
  ["finalized", "Finalized"],
  ["readback", "Exact record read back from chain"],
];

export interface TxOutcome {
  kind: "success" | "failed" | "pending";
  body: ReactNode;
}

export interface TxState {
  title: string;
  steps: Partial<Record<StepKey, StepState>>;
  hash: string | null;
  outcome: TxOutcome | null;
  running: boolean;
}

export interface CorrelateResult {
  ok: boolean;
  body: ReactNode;
}

export function useTxRunner() {
  const wallet = useWallet();
  const [tx, setTx] = useState<TxState | null>(null);
  const runningRef = useRef(false);

  const run = useCallback(
    async <S,>(input: {
      title: string;
      functionName: string;
      args: Array<string | number | boolean>;
      snapshot: () => Promise<S>;
      correlate: (receipt: unknown, snapshot: S, account: string) => Promise<CorrelateResult>;
    }): Promise<boolean> => {
      if (runningRef.current) return false;
      const account = await wallet.ensureReady();
      if (account === null) return false;

      runningRef.current = true;
      const steps: Partial<Record<StepKey, StepState>> = { wallet: "active" };
      let hash: string | null = null;
      const paint = (outcome: TxOutcome | null, running = true) => {
        setTx({ title: input.title, steps: { ...steps }, hash, outcome, running });
      };
      const hashLine = () =>
        hash ? (
          <p>
            Transaction{" "}
            <a className="mono" href={explorerTx(hash)} target="_blank" rel="noopener noreferrer">
              {hash}
            </a>{" "}
            <CopyButton text={hash} label="Copy hash" />
          </p>
        ) : null;

      try {
        paint(null);
        const snapshot = await input.snapshot();

        try {
          hash = await writeLedger({
            account,
            functionName: input.functionName,
            args: input.args,
          });
        } catch (err) {
          steps.wallet = "failed";
          paint(
            {
              kind: "failed",
              body: <p>{isWalletRejection(err) ? "Rejected in the wallet. Nothing was submitted." : `Submission failed: ${explainError(err)}`}</p>,
            },
            false,
          );
          return false;
        }
        steps.wallet = "done";
        steps.submitted = "done";
        steps.accepted = "active";
        paint({
          kind: "pending",
          body: (
            <>
              {hashLine()}
              <p>
                Waiting for validator acceptance. Accepted is not finalized, and neither is shown
                as success until the exact record is read back.
              </p>
            </>
          ),
        });

        const accepted = await waitForAccepted(hash);
        const acceptedState = receiptExecutionState(accepted);
        if (acceptedState.failed) {
          steps.accepted = "failed";
          paint({ kind: "failed", body: <>{hashLine()}<p>{acceptedState.reason}</p></> }, false);
          return false;
        }
        steps.accepted = "done";
        steps.finalized = "active";
        paint({
          kind: "pending",
          body: (
            <>
              {hashLine()}
              <p>Accepted by validators. Waiting for finalization before reading the record back.</p>
            </>
          ),
        });

        const finalized = await waitForFinalized(hash);
        const finalizedState = receiptExecutionState(finalized);
        if (finalizedState.failed) {
          steps.finalized = "failed";
          paint({ kind: "failed", body: <>{hashLine()}<p>{finalizedState.reason}</p></> }, false);
          return false;
        }
        steps.finalized = "done";
        steps.readback = "active";
        paint({
          kind: "pending",
          body: (
            <>
              {hashLine()}
              <p>Finalized. Reading the exact record back from the contract…</p>
            </>
          ),
        });

        const result = await input.correlate(finalized, snapshot, account);
        if (result.ok) {
          steps.readback = "done";
          paint({ kind: "success", body: <>{hashLine()}{result.body}</> }, false);
          return true;
        }
        steps.readback = "failed";
        paint(
          {
            kind: "pending",
            body: (
              <>
                {hashLine()}
                <p>
                  The transaction finalized, but the exact record could not be confirmed on
                  read-back yet. This is shown as pending, not success. Refresh the registry or
                  ledger in a moment.
                </p>
                {result.body}
              </>
            ),
          },
          false,
        );
        return false;
      } catch (err) {
        const active = (Object.keys(steps) as StepKey[]).find((k) => steps[k] === "active");
        if (active) steps[active] = "failed";
        paint(
          {
            kind: "failed",
            body: (
              <>
                {hashLine()}
                <p>Transaction tracking failed: {explainError(err)}</p>
                <p>
                  The transaction may still land. Check the registry or ledger before retrying, so
                  you do not submit twice.
                </p>
              </>
            ),
          },
          false,
        );
        return false;
      } finally {
        runningRef.current = false;
      }
    },
    [wallet],
  );

  return { tx, run, running: tx?.running ?? false };
}

export function TxPanel({ tx }: { tx: TxState | null }) {
  if (tx === null) return null;
  const marks: Record<StepState, string> = { done: "✓", failed: "✕", active: "…", todo: "" };
  return (
    <div className="tx-panel" role="status" aria-live="polite">
      <h3>{tx.title}</h3>
      <ol className="tx-steps">
        {STEPS.map(([key, label]) => {
          const state = tx.steps[key] ?? "todo";
          return (
            <li key={key} className={`is-${state}`}>
              <span className="tx-mark" aria-hidden="true">
                {marks[state]}
              </span>
              <span>
                {label}
                {state === "active"
                  ? " — in progress"
                  : state === "done"
                    ? " — done"
                    : state === "failed"
                      ? " — failed"
                      : ""}
              </span>
            </li>
          );
        })}
      </ol>
      {tx.outcome ? (
        <div
          className={`tx-outcome${tx.outcome.kind === "failed" ? " is-failed" : tx.outcome.kind === "pending" ? " is-pending" : ""}`}
        >
          {tx.outcome.body}
        </div>
      ) : null}
    </div>
  );
}
