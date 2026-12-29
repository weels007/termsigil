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
import {
  CONTRACT_ADDRESS,
  waitForAccepted,
  waitForFinalized,
  writeLedger,
} from "../lib/genlayer";
import {
  beginWriteReview,
  executeGatedWrite,
  receiptExecutionState,
  type WriteReview,
} from "../lib/rules";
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

/** What the in-page review shows before anything is sent. */
export interface ReviewDetails {
  /** e.g. "Register a new watch" */
  action: string;
  /** Label/value rows: watch name, URL, baseline summary, target watch… */
  rows: Array<[string, string]>;
}

export interface PendingReview {
  title: string;
  review: ReviewDetails;
  account: string;
}

interface RunInput<S> {
  title: string;
  functionName: string;
  args: Array<string | number | boolean>;
  review: ReviewDetails;
  snapshot: () => Promise<S>;
  correlate: (receipt: unknown, snapshot: S, account: string) => Promise<CorrelateResult>;
}

export function useTxRunner() {
  const wallet = useWallet();
  const [tx, setTx] = useState<TxState | null>(null);
  const [pending, setPending] = useState<PendingReview | null>(null);
  const runningRef = useRef(false);
  const pendingRef = useRef<{
    gate: WriteReview;
    execute: () => Promise<boolean>;
  } | null>(null);

  const notice = useCallback((title: string, body: ReactNode) => {
    setTx({
      title,
      steps: {},
      hash: null,
      outcome: { kind: "pending", body },
      running: false,
    });
  }, []);

  const execute = useCallback(
    async <S,>(input: RunInput<S>, account: string): Promise<boolean> => {
      if (runningRef.current) return false;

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
    [],
  );

  /**
   * Request a write. Never auto-connects: disconnected submitters are told
   * to use Connect Wallet first. Connected submitters get an in-page
   * review; only Confirm sends, Cancel sends nothing.
   */
  const run = useCallback(
    <S,>(input: RunInput<S>): boolean => {
      if (runningRef.current || pendingRef.current !== null) return false;
      const gate = beginWriteReview(wallet.account);
      if (gate.decision === "connect-required") {
        notice(
          input.title,
          <p>
            <strong>Connect your wallet first.</strong> Use the Connect Wallet button in the
            masthead, then submit again. Nothing was sent, and submitting never connects or
            signs by itself.
          </p>,
        );
        return false;
      }
      if (wallet.wrongChain) {
        notice(
          input.title,
          <p>
            <strong>Wrong network.</strong> Your wallet is on chain {wallet.chainId}; switch to
            GenLayer Studionet (chain 61999) with the banner above, then submit again. Nothing
            was sent.
          </p>,
        );
        return false;
      }
      const account = gate.review.account;
      pendingRef.current = {
        gate: gate.review,
        execute: () => execute(input, account),
      };
      setTx(null);
      setPending({ title: input.title, review: input.review, account });
      return true;
    },
    [wallet.account, wallet.wrongChain, wallet.chainId, execute, notice],
  );

  const confirm = useCallback((): void => {
    const current = pendingRef.current;
    if (current === null) return;
    pendingRef.current = null;
    setPending(null);
    void executeGatedWrite(current.gate, "confirm", wallet.account, async () => {
      await current.execute();
    }).then((sent) => {
      if (!sent) {
        notice(
          "Not sent",
          <p>
            The connected account changed since the review opened, so nothing was sent. Review
            the action again with the account you intend to use.
          </p>,
        );
      }
    });
  }, [wallet.account, notice]);

  const cancel = useCallback((): void => {
    const current = pendingRef.current;
    if (current === null) return;
    pendingRef.current = null;
    setPending(null);
    void executeGatedWrite(current.gate, "cancel", wallet.account, async () => undefined);
    notice("Cancelled", <p>Cancelled before sending. Nothing was submitted to the chain.</p>);
  }, [wallet.account, notice]);

  return {
    tx,
    pending,
    run,
    confirm,
    cancel,
    running: (tx?.running ?? false) || pending !== null,
  };
}

export function TxPanel({
  tx,
  pending,
  onConfirm,
  onCancel,
}: {
  tx: TxState | null;
  pending?: PendingReview | null;
  onConfirm?: () => void;
  onCancel?: () => void;
}) {
  if (pending) {
    return (
      <div className="tx-panel tx-review" role="alertdialog" aria-label="Review before sending">
        <h3>Review before sending — {pending.review.action}</h3>
        <dl className="record">
          {pending.review.rows.map(([label, value]) => (
            <div key={label} style={{ display: "contents" }}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
          <dt>Contract</dt>
          <dd className="mono">{CONTRACT_ADDRESS}</dd>
          <dt>Network</dt>
          <dd>GenLayer Studionet (chain 61999)</dd>
          <dt>Sending account</dt>
          <dd className="mono">{pending.account}</dd>
        </dl>
        <p className="small">
          Nothing has been sent yet. Confirming submits exactly this transaction. If your wallet
          has already authorized this site it may not show its own approval prompt again — this
          review is the confirmation step either way, and Cancel sends nothing.
        </p>
        <div className="hero-cta" style={{ marginTop: "0.6rem" }}>
          <button type="button" className="btn btn-seal" onClick={onConfirm}>
            Confirm and send
          </button>
          <button type="button" className="btn" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </div>
    );
  }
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
