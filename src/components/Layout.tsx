/** Gazette masthead, ledger-tab navigation, and footer. */

import type { ReactNode } from "react";
import { useWallet } from "../hooks/useWallet";
import { CONTRACT_ADDRESS, DEPLOYMENT_LABEL } from "../lib/genlayer";
import { href, type Route } from "../lib/router";
import { formatDateUtc } from "../lib/format";
import { explorerAddress } from "../lib/wallet";
import { ConnectButton } from "./ConnectButton";
import { SealMark } from "./SealMark";
import { CopyButton } from "./States";

const NAV: Array<{ name: Route["name"][]; path: string; label: string }> = [
  { name: ["landing"], path: "", label: "Front Page" },
  { name: ["registry", "watch"], path: "registry", label: "Watch Registry" },
  { name: ["ledger", "verdict"], path: "ledger", label: "Verdict Ledger" },
  { name: ["register"], path: "register", label: "Register a Watch" },
  { name: ["guard"], path: "guard", label: "Guard Check" },
  { name: ["consensus"], path: "consensus", label: "How Consensus Works" },
];

export function Layout({ route, children }: { route: Route; children: ReactNode }) {
  const wallet = useWallet();
  return (
    <>
      <a className="skip-link" href="#main">
        Skip to main content
      </a>
      <header className="masthead">
        <div className="wrap">
          <div className="masthead-top">
            <span>Public verdict ledger · {formatDateUtc(new Date())}</span>
            <span>GenLayer Studionet · {DEPLOYMENT_LABEL}</span>
            <span>No funds held — verdicts only</span>
          </div>
          <div className="masthead-main">
            <span className="seal-mark" aria-hidden="true">
              <SealMark size={64} />
            </span>
            <div>
              <p className="wordmark">
                <a href={href("")}>Termsigil</a>
              </p>
              <p className="tagline">The seal on the terms you accepted.</p>
            </div>
            <div className="masthead-wallet" aria-live="polite">
              <ConnectButton />
            </div>
          </div>
          <nav className="main-nav" aria-label="Termsigil pages">
            {NAV.map((item) => (
              <a
                key={item.path}
                href={href(item.path)}
                aria-current={item.name.includes(route.name) ? "page" : undefined}
              >
                {item.label}
              </a>
            ))}
          </nav>
          {wallet.wrongChain ? (
            <div className="chain-warning" role="alert">
              <span>
                Your wallet is on chain {wallet.chainId}; Termsigil writes need GenLayer
                Studionet (chain 61999).
              </span>
              <button
                type="button"
                className="btn btn-small"
                onClick={() => void wallet.switchChain()}
              >
                Switch to Studionet
              </button>
            </div>
          ) : null}
        </div>
      </header>

      <main id="main" className="wrap" tabIndex={-1}>
        {children}
      </main>

      <footer>
        <div className="wrap">
          <p>
            <strong>Termsigil</strong> — a terms-change guard for wallet, dApp, and SaaS users.
            Validators fetch the live terms or privacy page and judge material change against the
            baseline the watch owner committed when they accepted those terms. The verdict —
            material change, exact severity, exact category set, and the fingerprint of the
            fetched page — is sealed on-chain for anyone to check before a signature.
          </p>
          <p>
            Contract ({DEPLOYMENT_LABEL}):{" "}
            <a className="mono" href={explorerAddress(CONTRACT_ADDRESS)} target="_blank" rel="noopener noreferrer">
              {CONTRACT_ADDRESS}
            </a>{" "}
            <CopyButton text={CONTRACT_ADDRESS} />
          </p>
          <p>
            Source and tests:{" "}
            <a href="https://github.com/weels007/termsigil" target="_blank" rel="noopener noreferrer">
              github.com/weels007/termsigil
            </a>
          </p>
          <p>
            This contract holds no funds, escrows nothing, and pays nothing out. It records
            verdicts only. The one-sentence summary on each verdict is advisory explanatory text;
            the consensus-bound fields are material change, severity, categories, and the
            evidence fingerprint.
          </p>
        </div>
      </footer>
    </>
  );
}
