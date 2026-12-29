/** Honest loading, empty, and error states. Nothing is ever pre-filled. */

import type { ReactNode } from "react";
import { explainError } from "../lib/errors";

export function LoadingState({ what }: { what: string }) {
  return (
    <div className="state-box" role="status">
      <p className="state-title">
        <span className="loading-seal" aria-hidden="true">
          ◉
        </span>{" "}
        Reading the ledger…
      </p>
      <p>{what}</p>
    </div>
  );
}

export function ErrorState({
  title,
  error,
  onRetry,
}: {
  title: string;
  error: unknown;
  onRetry?: () => void;
}) {
  return (
    <div className="state-box state-error" role="alert">
      <p className="state-title">{title}</p>
      <p>{explainError(error)}</p>
      <p>
        The contract could not be read, so nothing is shown rather than something invented.
        {onRetry ? (
          <>
            {" "}
            <button type="button" className="btn btn-small" onClick={onRetry}>
              Try again
            </button>
          </>
        ) : null}
      </p>
    </div>
  );
}

export function EmptyState({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="state-box">
      <p className="state-title">{title}</p>
      {children}
    </div>
  );
}

export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  return (
    <button
      type="button"
      className="btn btn-small btn-quiet"
      onClick={(event) => {
        const button = event.currentTarget;
        void navigator.clipboard
          .writeText(text)
          .then(() => {
            button.textContent = "Copied";
            window.setTimeout(() => {
              button.textContent = label;
            }, 1600);
          })
          .catch(() => {
            button.textContent = "Copy failed";
          });
      }}
    >
      {label}
    </button>
  );
}
