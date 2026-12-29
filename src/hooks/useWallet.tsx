/**
 * Wallet session: silent restore on load, explicit connect, wrong-chain
 * detection, and a local disconnect. Disconnecting only stops this page
 * using the account; the wallet extension may still authorize the site.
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
  listAccounts,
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
  /** Connect if needed, switch chain if needed; returns the account or null. */
  ensureReady: () => Promise<string | null>;
}

const WalletContext = createContext<WalletState | null>(null);

const DISCONNECTED_KEY = "termsigil-disconnected";

export function WalletProvider({ children }: { children: ReactNode }) {
  const [account, setAccount] = useState<string | null>(null);
  const [chainId, setChainId] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const locallyDisconnected = useRef(
    typeof sessionStorage !== "undefined" &&
      sessionStorage.getItem(DISCONNECTED_KEY) === "1",
  );
  const walletPresent = hasWallet();

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (locallyDisconnected.current) return;
      const accounts = await listAccounts();
      if (cancelled) return;
      if (accounts.length > 0) setAccount(accounts[0]);
      setChainId(await currentChainId());
    })();
    const unwatch = watchWallet({
      onAccounts: (accounts) => {
        if (locallyDisconnected.current) return;
        setAccount(accounts.length > 0 ? accounts[0] : null);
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
      locallyDisconnected.current = false;
      sessionStorage.removeItem(DISCONNECTED_KEY);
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
    locallyDisconnected.current = true;
    sessionStorage.setItem(DISCONNECTED_KEY, "1");
    setAccount(null);
    setError(null);
  }, []);

  const ensureReady = useCallback(async (): Promise<string | null> => {
    let current = account;
    if (current === null) {
      current = await connect();
      if (current === null) return null;
    }
    const chain = await currentChainId();
    setChainId(chain);
    if (chain !== STUDIONET_CHAIN_ID) {
      const ok = await switchChain();
      if (!ok) return null;
    }
    return current;
  }, [account, connect, switchChain]);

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
      ensureReady,
    }),
    [account, chainId, walletPresent, connecting, error, connect, disconnect, switchChain, ensureReady],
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
