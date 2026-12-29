/**
 * Wallet session: explicit connect only. The account is never restored
 * silently on load and a write never auto-connects — `eth_accounts` on an
 * already-authorized site returns the account with no prompt, which made
 * a form submit look like it signed by itself. Connecting happens only
 * from the Connect Wallet button; disconnecting is local to this page
 * (the wallet extension may still authorize the site).
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  STUDIONET_CHAIN_ID,
  currentChainId,
  hasWallet,
  requestAccount,
  switchToStudionet,
  watchWallet,
} from "../lib/wallet";

export interface WalletState {
  account: string | null;
  chainId: string | null;
  hasWallet: boolean;
  connecting: boolean;
  error: string | null;
  wrongChain: boolean;
  connect: () => Promise<string | null>;
  disconnect: () => void;
  switchChain: () => Promise<boolean>;
}

const WalletContext = createContext<WalletState | null>(null);

export function WalletProvider({ children }: { children: ReactNode }) {
  const [account, setAccount] = useState<string | null>(null);
  const [chainId, setChainId] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // True only after the user clicks Connect Wallet in this page session.
  const explicitlyConnected = useRef(false);
  const walletPresent = hasWallet();

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const chain = await currentChainId();
      if (!cancelled) setChainId(chain);
    })();
    const unwatch = watchWallet({
      onAccounts: (accounts) => {
        // Ignore account events until the user connects explicitly, and
        // after a local disconnect. While connected, follow switches.
        if (!explicitlyConnected.current) return;
        if (accounts.length === 0) {
          explicitlyConnected.current = false;
          setAccount(null);
        } else {
          setAccount(accounts[0]);
        }
      },
      onChain: (next) => setChainId(next || null),
    });
    return () => {
      cancelled = true;
      unwatch();
    };
  }, []);

  const switchChain = useCallback(async (): Promise<boolean> => {
    const ok = await switchToStudionet();
    setChainId(await currentChainId());
    if (!ok) {
      setError("The wallet did not switch to GenLayer Studionet (chain 61999).");
    } else {
      setError(null);
    }
    return ok;
  }, []);

  const connect = useCallback(async (): Promise<string | null> => {
    if (!hasWallet()) {
      setError(
        "No EVM wallet found in this browser. Install a wallet extension (for example MetaMask), then reload this page. Reads stay open to everyone.",
      );
      return null;
    }
    setConnecting(true);
    setError(null);
    try {
      const next = await requestAccount();
      if (next === null) {
        setError("Connection was rejected in the wallet, or no account was returned.");
        return null;
      }
      explicitlyConnected.current = true;
      setAccount(next);
      const chain = await currentChainId();
      setChainId(chain);
      if (chain !== null && chain !== STUDIONET_CHAIN_ID) {
        await switchChain();
      }
      return next;
    } finally {
      setConnecting(false);
    }
  }, [switchChain]);

  const disconnect = useCallback(() => {
    explicitlyConnected.current = false;
    setAccount(null);
    setError(null);
  }, []);

  const value = useMemo<WalletState>(
    () => ({
      account,
      chainId,
      hasWallet: walletPresent,
      connecting,
      error,
      wrongChain: account !== null && chainId !== null && chainId !== STUDIONET_CHAIN_ID,
      connect,
      disconnect,
      switchChain,
    }),
    [account, chainId, walletPresent, connecting, error, connect, disconnect, switchChain],
  );

  return <WalletContext.Provider value={value}>{children}</WalletContext.Provider>;
}

export function useWallet(): WalletState {
  const ctx = useContext(WalletContext);
  if (ctx === null) {
    throw new Error("useWallet must be used inside WalletProvider.");
  }
  return ctx;
}
