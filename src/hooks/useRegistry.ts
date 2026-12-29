/**
 * Data hooks over the contract views. Every hook reads live from chain;
 * there is no local or placeholder data anywhere in the app. `reload`
 * re-reads fresh, bypassing the short read cache in lib/genlayer.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import {
  fetchAllVerdicts,
  fetchAllWatches,
  fetchBaselineRevisions,
  fetchLatestVerdict,
  fetchVerdictById,
  fetchVerdictCount,
  fetchVerdictsForWatch,
  fetchWatch,
  fetchWatchCount,
} from "../lib/genlayer";
import { isContractError, type BaselineRevision, type Verdict, type Watch } from "../lib/types";

export interface AsyncState<T> {
  data: T | null;
  loading: boolean;
  error: unknown;
  reload: () => void;
}

function useAsync<T>(load: (fresh: boolean) => Promise<T>, deps: unknown[]): AsyncState<T> {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [nonce, setNonce] = useState(0);
  const loadRef = useRef(load);
  loadRef.current = load;

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    loadRef
      .current(nonce > 0)
      .then((value) => {
        if (cancelled) return;
        setData(value);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err);
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, nonce]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);
  return { data, loading, error, reload };
}

export function useWatches(): AsyncState<Watch[]> {
  return useAsync((fresh) => fetchAllWatches(fresh), []);
}

export function useVerdicts(): AsyncState<Verdict[]> {
  return useAsync((fresh) => fetchAllVerdicts(fresh), []);
}

export interface LedgerStats {
  watchCount: number;
  verdictCount: number;
  materialCount: number;
  severeCount: number;
  latestVerdicts: Verdict[];
}

export function useLedgerStats(): AsyncState<LedgerStats> {
  return useAsync(async (fresh) => {
    const [watchCount, verdictCount, verdicts] = await Promise.all([
      fetchWatchCount(fresh),
      fetchVerdictCount(fresh),
      fetchAllVerdicts(fresh),
    ]);
    return {
      watchCount,
      verdictCount,
      materialCount: verdicts.filter((v) => v.material_change).length,
      severeCount: verdicts.filter((v) => v.severity === "HIGH" || v.severity === "CRITICAL").length,
      latestVerdicts: verdicts.slice(-6).reverse(),
    };
  }, []);
}

export interface WatchDetail {
  watch: Watch | null;
  revisions: BaselineRevision[];
  verdicts: Verdict[];
  latest: Verdict | null;
}

export function useWatchDetail(watchId: number): AsyncState<WatchDetail> {
  return useAsync(
    async (fresh) => {
      const watch = await fetchWatch(watchId, fresh);
      if (isContractError(watch)) {
        return { watch: null, revisions: [], verdicts: [], latest: null };
      }
      const [revisions, verdicts] = await Promise.all([
        fetchBaselineRevisions(watchId, fresh),
        fetchVerdictsForWatch(watchId, fresh),
      ]);
      return {
        watch,
        revisions: Array.isArray(revisions) ? revisions : [],
        verdicts,
        latest: verdicts.length > 0 ? verdicts[verdicts.length - 1] : null,
      };
    },
    [watchId],
  );
}

export function useVerdictDetail(verdictId: number): AsyncState<Verdict | null> {
  return useAsync(
    async (fresh) => {
      const verdict = await fetchVerdictById(verdictId, fresh);
      return isContractError(verdict) ? null : verdict;
    },
    [verdictId],
  );
}

export async function fetchLatestVerdictOrNull(watchId: number): Promise<Verdict | null> {
  const latest = await fetchLatestVerdict(watchId);
  return isContractError(latest) ? null : latest;
}
