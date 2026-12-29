/** Wallet connect / account / disconnect, in the masthead. */

import { useWallet } from "../hooks/useWallet";
import { isAddress, shortHex } from "../lib/format";
import { CopyButton } from "./States";

export function ConnectButton() {
  const wallet = useWallet();

  if (!wallet.hasWallet) {
    return (
      <div className="wallet-box">
        <span className="wallet-state">
          No EVM wallet detected.
          <br />
          Reads are open to everyone; writes need a wallet.
        </span>
      </div>
    );
  }

  if (!isAddress(wallet.account)) {
    return (
      <div className="wallet-box">
        <button
          type="button"
          className="btn btn-seal"
          disabled={wallet.connecting}
          onClick={() => void wallet.connect()}
        >
          {wallet.connecting ? "Connecting…" : "Connect wallet"}
        </button>
        {wallet.error ? (
          <p className="field-error" role="alert">
            {wallet.error}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <div className="wallet-box">
      <span className="wallet-state">Sealed by</span>
      <br />
      <span className="wallet-addr" title={wallet.account}>
        {shortHex(wallet.account)}
      </span>
      <div className="wallet-actions">
        <CopyButton text={wallet.account} label="Copy address" />
        <button type="button" className="btn btn-small btn-quiet" onClick={wallet.disconnect}>
          Disconnect
        </button>
      </div>
      <span className="wallet-state">Disconnect is local to this page.</span>
      {wallet.error ? (
        <p className="field-error" role="alert">
          {wallet.error}
        </p>
      ) : null}
    </div>
  );
}
