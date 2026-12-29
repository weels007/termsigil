/** Register a watch: contract-mirroring validation, then a wallet write. */

import { useRef, useState } from "react";
import { TxPanel, useTxRunner } from "../components/TxPanel";
import { useWallet } from "../hooks/useWallet";
import { normalizeSpace, shortHex } from "../lib/format";
import { fetchAllWatches, fetchWatch } from "../lib/genlayer";
import { correlateWatch, validateWatchInput } from "../lib/rules";
import { watchHref } from "../lib/router";
import { isContractError } from "../lib/types";

interface FieldErrors {
  name?: string;
  url?: string;
  baseline?: string;
  hash?: string;
}

export function RegisterPage() {
  const wallet = useWallet();
  const { tx, pending, run, confirm, cancel, running } = useTxRunner();
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [baseline, setBaseline] = useState("");
  const [hash, setHash] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const formRef = useRef<HTMLFormElement>(null);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const { errors: nextErrors, value } = validateWatchInput({
      name,
      url,
      baselineSummary: baseline,
      baselineHash: hash,
    });
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      const first = formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
      first?.focus();
      return;
    }
    run({
      title: `Registering watch “${value.name}”`,
      review: {
        action: "Register a new watch",
        rows: [
          ["Watch name", value.name],
          ["Policy URL", value.url],
          ["Accepted baseline summary", value.baselineSummary],
          ["Baseline hash", value.baselineHash || "none supplied"],
        ],
      },
      functionName: "register_watch",
      args: [value.name, value.url, value.baselineSummary, value.baselineHash],
      // Snapshot every existing watch ID before sending; the new watch is
      // the fresh ID owned by this wallet for this URL.
      snapshot: async () => {
        const before = await fetchAllWatches(true);
        return { preWatchIds: new Set(before.map((w) => Number(w.id))) };
      },
      correlate: async (_receipt, snap, account) => {
        const after = await fetchAllWatches(true);
        const { record, method, ambiguous } = correlateWatch({
          watches: after,
          preWatchIds: snap.preWatchIds,
          owner: account,
          url: value.url,
        });
        if (record === null) return { ok: false, body: null };
        const exact = await fetchWatch(record.id, true);
        const watch = isContractError(exact) ? record : exact;
        return {
          ok: true,
          body: (
            <>
              <p>
                <strong>
                  <a href={watchHref(watch.id)}>
                    Watch #{watch.id} — {watch.name}
                  </a>
                </strong>{" "}
                is registered and read back from chain ({method}
                {ambiguous ? " — verify this is yours" : ""}).
              </p>
              <p className="small">
                Baseline fingerprint{" "}
                <span className="mono">{shortHex(watch.baseline_fingerprint, 16, 8)}</span>. Run
                its first check from the watch page whenever you like.
              </p>
            </>
          ),
        };
      },
    });
  };

  return (
    <>
      <p className="kicker">Register a watch</p>
      <h1 className="page-title">Seal the terms you accepted</h1>
      <p className="plain-lede">
        Commit a policy URL and a plain-language baseline of the terms as you accepted them. The
        baseline is fingerprinted on-chain at registration; from then on, anyone can ask validators
        whether the live page still matches it. Validation below mirrors the contract exactly — the
        contract re-checks everything and has the final word.
      </p>
      <div className="sheet">
        <form ref={formRef} onSubmit={submit} noValidate>
          <div className="field">
            <label htmlFor="r-name">Watch name</label>
            <input
              type="text"
              id="r-name"
              maxLength={160}
              autoComplete="off"
              placeholder="e.g. Example Exchange — Terms of Service"
              value={name}
              aria-invalid={errors.name ? "true" : "false"}
              onChange={(e) => setName(e.target.value)}
            />
            <p className="hint">Required, at most 120 characters.</p>
            {errors.name ? (
              <p className="field-error" role="alert">
                {errors.name}
              </p>
            ) : null}
          </div>
          <div className="field">
            <label htmlFor="r-url">Policy URL</label>
            <input
              type="url"
              id="r-url"
              maxLength={600}
              autoComplete="off"
              placeholder="https://example.com/legal/terms"
              value={url}
              aria-invalid={errors.url ? "true" : "false"}
              onChange={(e) => setUrl(e.target.value)}
            />
            <p className="hint">
              Public http(s) page, at most 500 characters. No credentials, no # fragment, no
              localhost or private IPs — validators must be able to fetch it.
            </p>
            {errors.url ? (
              <p className="field-error" role="alert">
                {errors.url}
              </p>
            ) : null}
          </div>
          <div className="field">
            <label htmlFor="r-baseline">Accepted baseline summary</label>
            <textarea
              id="r-baseline"
              rows={6}
              maxLength={4200}
              placeholder="Describe the terms as you accepted them: what data is collected and shared, retention, your rights, fees, liability, arbitration…"
              value={baseline}
              aria-invalid={errors.baseline ? "true" : "false"}
              onChange={(e) => setBaseline(e.target.value)}
            />
            <p className="hint">
              40–4000 characters. Be specific about money, data, and rights — this is what every
              future verdict is judged against.{" "}
              <span className="count">
                {normalizeSpace(baseline).length} / 4000 characters (minimum 40).
              </span>
            </p>
            {errors.baseline ? (
              <p className="field-error" role="alert">
                {errors.baseline}
              </p>
            ) : null}
          </div>
          <div className="field">
            <label htmlFor="r-hash">Baseline hash (optional)</label>
            <input
              type="text"
              id="r-hash"
              maxLength={160}
              autoComplete="off"
              placeholder="sha256 of the document you accepted"
              value={hash}
              aria-invalid={errors.hash ? "true" : "false"}
              onChange={(e) => setHash(e.target.value)}
            />
            <p className="hint">
              At most 128 characters. Binds your off-chain copy of the accepted document to the
              watch.
            </p>
            {errors.hash ? (
              <p className="field-error" role="alert">
                {errors.hash}
              </p>
            ) : null}
          </div>
          <button type="submit" className="btn btn-seal" disabled={running}>
            Register watch
          </button>
          <p className="small">
            {wallet.account
              ? `Connected as ${shortHex(wallet.account)} on GenLayer Studionet. Submitting opens a review step; nothing is sent until you confirm it.`
              : "Connect your wallet with the Connect Wallet button above before submitting. Submitting never connects or signs by itself."}
          </p>
        </form>
        <TxPanel tx={tx} pending={pending} onConfirm={confirm} onCancel={cancel} />
      </div>
    </>
  );
}
