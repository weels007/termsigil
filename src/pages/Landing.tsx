/** Front page: the case for the seal, live ledger figures, latest verdicts. */

import { LedgerTable, VerdictRow } from "../components/Records";
import { SealMark } from "../components/SealMark";
import { EmptyState, ErrorState, LoadingState } from "../components/States";
import { useLedgerStats } from "../hooks/useRegistry";
import { CONTRACT_ADDRESS, DEPLOYMENT_LABEL } from "../lib/genlayer";
import { href } from "../lib/router";

function Stat({ num, label }: { num: number; label: string }) {
  return (
    <div className="stat">
      <div className="stat-num">{num}</div>
      <div className="stat-label">{label}</div>
    </div>
  );
}

export function LandingPage() {
  const stats = useLedgerStats();
  return (
    <>
      <section className="hero">
        <div>
          <p className="kicker">Terms-change guard · public verdict infrastructure</p>
          <h1 className="page-title">
            You accepted the terms.
            <br />
            Who sealed them?
          </h1>
          <p className="lede">
            Every wallet, dApp, and SaaS account rests on terms you clicked through once — fees,
            data sharing, retention, arbitration. When those terms quietly change, a text diff
            cannot tell you whether it matters. Termsigil can: register the terms as you accepted
            them, and GenLayer validators independently fetch the live page and judge, under
            consensus, whether the change is material — sealing the verdict on-chain where any
            wallet or dApp can check it before you sign.
          </p>
          <div className="hero-cta">
            <a className="btn btn-seal" href={href("register")}>
              Register a watch
            </a>
            <a className="btn" href={href("guard")}>
              Run a guard check
            </a>
            <a className="btn" href={href("consensus")}>
              How consensus works
            </a>
            <a
              className="btn"
              href="https://github.com/weels007/termsigil"
              target="_blank"
              rel="noopener noreferrer"
            >
              GitHub repository
            </a>
          </div>
        </div>
        <div className="hero-seal" aria-hidden="true">
          <SealMark size={190} ring />
        </div>
      </section>

      <div className="no-funds">
        <strong>Plainly stated:</strong> this contract holds no funds, escrows nothing, and pays
        nothing out. It is verdict infrastructure — a public seal other software can read before
        asking you for a signature. It is not a compliance check on your transactions, and it
        unlocks no vault: it answers one question, whether the terms you accepted have materially
        changed.
      </div>

      <h2 className="section-title">The ledger, live from chain</h2>
      {stats.loading ? (
        <LoadingState what="Counting watches and verdicts on the contract…" />
      ) : stats.error ? (
        <ErrorState title="The ledger could not be read" error={stats.error} onRetry={stats.reload} />
      ) : stats.data ? (
        <>
          <div className="stats">
            <Stat num={stats.data.watchCount} label="Watches registered" />
            <Stat num={stats.data.verdictCount} label="Verdicts sealed" />
            <Stat num={stats.data.materialCount} label="Material changes found" />
            <Stat num={stats.data.severeCount} label="High / critical verdicts" />
          </div>
          <p className="small">
            Counted just now from <span className="mono">{CONTRACT_ADDRESS}</span> (
            {DEPLOYMENT_LABEL}), aggregating every verdict record on the contract.
          </p>
        </>
      ) : null}

      <h2 className="section-title">The problem with silent edits</h2>
      <p className="plain-lede">
        Change-alert tools tell you a page changed; they cannot tell you whether the change touches
        your money, your data, or your rights — and their answer is one company's say-so.
        Termsigil binds the judgment itself: the baseline you accepted is committed by fingerprint
        at registration, validators fetch the live page themselves, and consensus fixes the exact
        severity, the exact category set, and the fingerprint of the page they judged. A verdict
        you can audit, not an alert you must trust.
      </p>

      <h2 className="section-title">How it works</h2>
      <div className="columns">
        <div className="sheet step-card">
          <div className="step-num">I</div>
          <h3>Commit your baseline</h3>
          <p>
            Register a terms or privacy URL with a plain-language summary of the terms as you
            accepted them. The baseline is fingerprinted on-chain; only you can replace it, and
            every prior baseline is archived.
          </p>
        </div>
        <div className="sheet step-card">
          <div className="step-num">II</div>
          <h3>Validators fetch &amp; judge</h3>
          <p>
            Anyone can trigger a check. The leader and every validator fetch the stored URL
            contract-side and judge material change against your baseline under a fixed rubric.
            Malformed or contradictory model output is rejected deterministically, never repaired
            into a verdict.
          </p>
        </div>
        <div className="sheet step-card">
          <div className="step-num">III</div>
          <h3>Check the seal before signing</h3>
          <p>
            The verdict is an append-only on-chain record with its own ID. Wallets and dApps read
            the latest verdict for a watch and warn before a signature if fees, data sharing,
            rights, or arbitration moved.
          </p>
        </div>
      </div>

      <h2 className="section-title">Latest verdicts sealed</h2>
      {stats.loading ? (
        <LoadingState what="Reading the most recent verdicts…" />
      ) : stats.error ? null : stats.data && stats.data.latestVerdicts.length > 0 ? (
        <>
          <LedgerTable headers={["Verdict", "Severity", "Categories", "Advisory summary"]}>
            {stats.data.latestVerdicts.map((v) => (
              <VerdictRow key={v.verdict_id} verdict={v} />
            ))}
          </LedgerTable>
          <p>
            <a href={href("ledger")}>Read the full verdict ledger →</a>
          </p>
        </>
      ) : (
        <EmptyState title="No verdicts sealed yet">
          <p>The ledger is empty on this deployment. Register the first watch and run its first check.</p>
          <p>
            <a className="btn btn-seal" href={href("register")}>
              Register a watch
            </a>
          </p>
        </EmptyState>
      )}
    </>
  );
}
