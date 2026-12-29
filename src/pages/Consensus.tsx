/** How consensus works: rubric, exact-bound fields, trust limits. */

import { CONTRACT_ADDRESS, DEPLOYMENT_LABEL } from "../lib/genlayer";

export function ConsensusPage() {
  return (
    <>
      <p className="kicker">How consensus works</p>
      <h1 className="page-title">What the seal actually binds</h1>
      <p className="plain-lede">
        A Termsigil verdict is not one model's opinion and not a text diff. It is a judgment every
        validator independently re-derives from evidence it fetched itself, under a rubric fixed in
        the contract.
      </p>

      <h2 className="section-title">The rubric</h2>
      <p>
        <strong>Material</strong> means the live policy changed in a way that touches money, data,
        or rights: new kinds of personal data collected; data shared or sold to new parties; longer
        retention; weaker access, deletion, opt-out, or portability rights; new or higher fees;
        broader liability limits; new arbitration or class-action waiver; easier termination; a new
        governing law; weaker security commitments; new subprocessors handling user data.
      </p>
      <p>
        <strong>Not material:</strong> formatting, layout, ordering, headings, rewording with the
        same meaning, a new “last updated” date by itself, typo fixes, added examples of existing
        terms, marketing copy.
      </p>
      <p>
        Severity runs <strong>NONE</strong> (not material) through <strong>LOW</strong>,{" "}
        <strong>MEDIUM</strong>, <strong>HIGH</strong>, and <strong>CRITICAL</strong> — reserved
        for rights or money impact a user would urgently want to know about. Categories are drawn
        from a fixed list: data collection, data sharing, data retention, user rights, fees &amp;
        pricing, liability, arbitration &amp; disputes, termination, governing law, security,
        subprocessors, other.
      </p>

      <h2 className="section-title">Exact-bound fields</h2>
      <p>
        Consensus binds <strong>exactly</strong>: whether the change is material, the exact
        severity, the exact category set (order-insensitive), and the sha256 fingerprint of the
        normalized page text each validator fetched. There is no “severity within one level”
        tolerance — a validator that judges HIGH does not validate a leader that judged MEDIUM. The
        leader and every validator fetch the stored URL contract-side; nobody can substitute a
        friendlier copy of the page, because the URL is the one committed at registration and the
        fetched-evidence fingerprint must match.
      </p>
      <p>
        Model output is validated deterministically: missing or extra fields, off-enum severity or
        categories, duplicates, or a contradictory combination (not material, yet severity set) are
        rejected outright and consensus rotates. Nothing is silently repaired into a verdict.
      </p>

      <h2 className="section-title">The advisory summary, honestly</h2>
      <p>
        Each verdict carries a one-to-three-sentence summary naming the clause-level change. It is{" "}
        <strong>advisory, non-consequential text</strong>: stored for humans, not consensus-bound,
        and no wallet or dApp should act on the summary alone. Act on material change, severity,
        categories, and fingerprints — those are what the seal binds.
      </p>

      <h2 className="section-title">Evidence and failure</h2>
      <p>
        A verdict record preserves the original registered URL, the baseline fingerprint and
        revision it was judged against, and the fingerprint of the fetched page, under its own
        verdict ID. If the page cannot be fetched, is empty or too short, or exceeds the evidence
        cap and would be truncated, the check fails explicitly, state is unchanged, and it can
        simply be retried — a partial page never produces a verdict. Baseline updates are
        owner-only, archive the prior baseline as a revision, and never rewrite verdict history.
      </p>

      <h2 className="section-title">What Termsigil is not</h2>
      <p>
        Termsigil is <strong>accepted-baseline materiality infrastructure</strong>: it compares a
        live policy page against the terms a specific user accepted and seals whether the change
        matters. It does not assess whether a transaction complies with a policy, it releases no
        escrow, and it unlocks no vault when a web-page condition is met. There are no funds in
        this system at all — only verdicts other software can read.
      </p>

      <h2 className="section-title">Trust limits, stated plainly</h2>
      <p>
        The live page is fetched independently by validators; the{" "}
        <strong>baseline is owner-supplied</strong> — the watch owner's own summary of the terms
        they accepted, committed by fingerprint at registration. Termsigil proves the live page
        was judged against that committed baseline; it cannot prove the owner summarized the
        original terms faithfully. Judge a watch by who owns it and how specific its baseline is.
      </p>
      <div className="no-funds">
        <strong>No funds.</strong> This contract holds no funds, escrows nothing, and pays nothing
        out, so there is no settlement, refund, or locked-balance path. A failed check leaves no
        stuck state — only the absence of a new verdict.
      </div>
      <p>
        Contract: <span className="mono">{CONTRACT_ADDRESS}</span> ({DEPLOYMENT_LABEL}, GenLayer
        Studionet). Every figure and record on this site is read from that contract; if a read
        fails, the page says so instead of showing anything invented.
      </p>
    </>
  );
}
