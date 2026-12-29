/**
 * Pure rules: validation that mirrors contracts/termsigil.py exactly,
 * filtering over the full on-chain set, and transaction correlation.
 * No DOM, no network — unit-tested in frontend-tests/.
 * The contract remains the authority and re-validates everything on-chain.
 */

import { isSameAddress, normalizeSpace } from "./format.ts";
import type { Verdict, Watch } from "./types.ts";

export const LIMITS = {
  nameMax: 120,
  urlMax: 500,
  baselineMin: 40,
  baselineMax: 4000,
  hashMax: 128,
};

// --- URL validation: mirrors _validate_url in the contract ---------------

export function isPrivateIPv4(parts: number[]): boolean {
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 192 && b === 0) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a >= 224) return true;
  return false;
}

/** An error string, or null when the URL passes contract rules. */
export function validateUrl(raw: string): string | null {
  if (!raw) return "URL is required.";
  if (raw.length > LIMITS.urlMax) return "URL is too long (max 500 characters).";
  for (const ch of raw) {
    const code = ch.codePointAt(0) ?? 0;
    if (code <= 32 || code === 127 || ch === "\\" || ch === "#") {
      return "URL must not contain spaces, backslashes, or a # fragment.";
    }
  }
  const lower = raw.toLowerCase();
  let rest: string;
  if (lower.startsWith("https://")) rest = raw.slice(8);
  else if (lower.startsWith("http://")) rest = raw.slice(7);
  else return "URL must start with http:// or https://.";

  let authority = rest;
  for (const sep of ["/", "?"]) {
    const idx = authority.indexOf(sep);
    if (idx !== -1) authority = authority.slice(0, idx);
  }
  if (!authority) return "URL has no host.";
  if (authority.includes("@")) return "URL must not contain credentials.";

  let host = authority;
  if (authority.includes(":")) {
    const idx = authority.lastIndexOf(":");
    host = authority.slice(0, idx);
    const port = authority.slice(idx + 1);
    if (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
      return "URL has an invalid port.";
    }
  }
  if (!host || host.startsWith("[") || host.includes("%") || host.includes("_")) {
    return "URL host is not allowed.";
  }
  const hostLower = host.toLowerCase();
  if (hostLower === "localhost" || hostLower.endsWith(".localhost")) {
    return "URL host is not allowed (localhost).";
  }
  if (!hostLower.includes(".") || hostLower.endsWith(".") || hostLower.startsWith(".")) {
    return "URL host must contain a dot.";
  }
  const labels = hostLower.split(".");
  for (const label of labels) {
    if (!label || label.startsWith("-") || label.endsWith("-") || !/^[a-z0-9-]+$/.test(label)) {
      return "URL host is malformed.";
    }
  }
  if (labels.every((l) => /^\d+$/.test(l))) {
    if (labels.length !== 4) return "URL host is not allowed.";
    const parts: number[] = [];
    for (const label of labels) {
      if (label.length > 1 && label.startsWith("0")) return "URL host is not allowed.";
      const value = Number(label);
      if (value > 255) return "URL host is not allowed.";
      parts.push(value);
    }
    if (isPrivateIPv4(parts)) return "URL host is a private or reserved IP address.";
  } else if (/^\d+$/.test(labels[labels.length - 1])) {
    return "URL host is not allowed.";
  }
  return null;
}

export interface BaselineValue {
  baselineSummary: string;
  baselineHash: string;
}

export function validateBaseline(
  baselineSummary: string,
  baselineHash: string,
): { errors: Partial<Record<"baseline" | "hash", string>>; value: BaselineValue } {
  const errors: Partial<Record<"baseline" | "hash", string>> = {};
  const cleanBaseline = normalizeSpace(baselineSummary);
  const cleanHash = normalizeSpace(baselineHash);
  if (cleanBaseline.length < LIMITS.baselineMin) {
    errors.baseline =
      "Baseline must describe the terms as you accepted them, in at least 40 characters (currently " +
      cleanBaseline.length +
      ").";
  } else if (cleanBaseline.length > LIMITS.baselineMax) {
    errors.baseline = "Baseline is too long (max 4000 characters).";
  }
  if (cleanHash.length > LIMITS.hashMax) {
    errors.hash = "Baseline hash is too long (max 128 characters).";
  }
  return { errors, value: { baselineSummary: cleanBaseline, baselineHash: cleanHash } };
}

export interface WatchInput {
  name: string;
  url: string;
  baselineSummary: string;
  baselineHash: string;
}

/** Full register_watch validation; value holds the exact contract arguments. */
export function validateWatchInput(input: WatchInput): {
  errors: Partial<Record<"name" | "url" | "baseline" | "hash", string>>;
  value: WatchInput;
} {
  const errors: Partial<Record<"name" | "url" | "baseline" | "hash", string>> = {};
  const name = normalizeSpace(input.name);
  const url = input.url.trim();
  if (!name) errors.name = "Name is required.";
  else if (name.length > LIMITS.nameMax) errors.name = "Name is too long (max 120 characters).";
  const urlError = validateUrl(url);
  if (urlError) errors.url = urlError;
  const base = validateBaseline(input.baselineSummary, input.baselineHash);
  Object.assign(errors, base.errors);
  return {
    errors,
    value: { name, url, baselineSummary: base.value.baselineSummary, baselineHash: base.value.baselineHash },
  };
}

// --- Contract result parsing ---------------------------------------------

/** View methods return JSON strings; counts return u32 (number or bigint). */
export function parseContractJson(raw: unknown): unknown {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    return JSON.parse(trimmed) as unknown;
  }
  return raw;
}

export function toCount(raw: unknown): number {
  if (typeof raw === "bigint") return Number(raw);
  const n = Number(raw);
  return Number.isFinite(n) ? n : NaN;
}

/** Accept categories as a JSON array or the stored comma-joined string. */
export function normalizeCategories(raw: string[] | string | undefined): string[] {
  if (Array.isArray(raw)) return raw.filter((c) => typeof c === "string" && c.length > 0);
  if (typeof raw === "string") return raw.split(",").map((c) => c.trim()).filter(Boolean);
  return [];
}

/**
 * Aggregate ALL records through a range view: page until a short page
 * returns. There is no display cap; the iteration guard only stops a
 * pathological endpoint that never returns a short page, and it throws
 * loudly instead of silently truncating the ledger.
 */
export async function collectAllPages<T>(
  fetchPage: (offset: number, limit: number) => Promise<T[]>,
  pageSize = 50,
): Promise<T[]> {
  const all: T[] = [];
  let offset = 0;
  for (let page = 0; page < 10000; page += 1) {
    const batch = await fetchPage(offset, pageSize);
    if (!Array.isArray(batch)) throw new Error("Range view did not return an array.");
    all.push(...batch);
    if (batch.length < pageSize) return all;
    offset += pageSize;
  }
  throw new Error("Pagination did not terminate; refusing to show a truncated ledger.");
}

// --- Filtering (client-side over the full on-chain set) -------------------

export interface WatchFilters {
  query: string;
  severity: string;
  status: string;
  mine: boolean;
}

export function filterWatches(
  watches: Watch[],
  filters: WatchFilters,
  myAddress: string | null,
): Watch[] {
  const q = normalizeSpace(filters.query).toLowerCase();
  return watches.filter((w) => {
    if (filters.severity && w.last_severity !== filters.severity) return false;
    if (filters.status === "active" && !w.active) return false;
    if (filters.status === "paused" && w.active) return false;
    if (filters.mine && !isSameAddress(w.owner, myAddress)) return false;
    if (q) {
      const hay = `${w.name} ${w.url} ${w.owner} #${w.id}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export interface VerdictFilters {
  query: string;
  severity: string;
  material: string;
}

export function filterVerdicts(verdicts: Verdict[], filters: VerdictFilters): Verdict[] {
  const q = normalizeSpace(filters.query).toLowerCase();
  return verdicts.filter((v) => {
    if (filters.severity && v.severity !== filters.severity) return false;
    if (filters.material === "material" && !v.material_change) return false;
    if (filters.material === "none" && v.material_change) return false;
    if (q) {
      const hay =
        `#${v.verdict_id} watch ${v.watch_id} ${v.url} ` +
        `${normalizeCategories(v.categories).join(" ")} ${v.checked_by}`;
      if (!hay.toLowerCase().includes(q)) return false;
    }
    return true;
  });
}

// --- Transaction correlation ----------------------------------------------
/**
 * Correlate a write to the exact record it created, never to "latest".
 * The frontend snapshots the relevant ID set BEFORE sending, then after
 * finalization selects the record whose ID was not in the snapshot. When
 * the receipt itself carries the returned verdict_id, that exact ID wins
 * and is read back by ID.
 */

export function extractVerdictIdFromReceipt(receipt: unknown): number | null {
  if (receipt === null || typeof receipt !== "object") return null;
  const record = receipt as Record<string, unknown>;
  const candidates: string[] = [];
  const consensus = record.consensus_data as Record<string, unknown> | undefined;
  const leaderReceipts = Array.isArray(consensus?.leader_receipt)
    ? (consensus.leader_receipt as Array<Record<string, unknown>>)
    : [];
  for (const lr of leaderReceipts) {
    if (typeof lr.result === "string") candidates.push(lr.result);
  }
  if (typeof record.result === "string") candidates.push(record.result);
  if (record.data !== null && typeof record.data === "object") {
    candidates.push(JSON.stringify(record.data));
  }
  for (const text of candidates) {
    const match = text.match(/"verdict_id"\s*:\s*(\d+)/);
    if (match) return Number(match[1]);
  }
  return null;
}

export interface Correlation<T> {
  record: T | null;
  method: string;
  ambiguous?: boolean;
}

export function correlateVerdict(input: {
  receiptVerdictId: number | null;
  verdictsForWatch: Verdict[];
  preVerdictIds: Set<number>;
}): Correlation<Verdict> {
  const list = input.verdictsForWatch;
  if (input.receiptVerdictId !== null) {
    const exact = list.find((v) => Number(v.verdict_id) === input.receiptVerdictId);
    if (exact) return { record: exact, method: "the verdict_id returned in the receipt" };
  }
  const fresh = list.filter((v) => !input.preVerdictIds.has(Number(v.verdict_id)));
  if (fresh.length === 1) return { record: fresh[0], method: "new ID after the pre-transaction snapshot" };
  if (fresh.length > 1) {
    const newest = fresh.reduce((a, b) => (Number(b.verdict_id) > Number(a.verdict_id) ? b : a));
    return {
      record: newest,
      method: `newest of ${fresh.length} new IDs (concurrent checks)`,
      ambiguous: true,
    };
  }
  return { record: null, method: "no new verdict found" };
}

export function correlateWatch(input: {
  watches: Watch[];
  preWatchIds: Set<number>;
  owner: string | null;
  url: string;
}): Correlation<Watch> {
  const fresh = input.watches.filter((w) => !input.preWatchIds.has(Number(w.id)));
  const mine = fresh.filter((w) => isSameAddress(w.owner, input.owner) && w.url === input.url);
  if (mine.length === 1) {
    return { record: mine[0], method: "new ID after the pre-transaction snapshot, owner and URL matching" };
  }
  if (mine.length > 1) {
    const newest = mine.reduce((a, b) => (Number(b.id) > Number(a.id) ? b : a));
    return { record: newest, method: "newest matching new ID (concurrent registrations)", ambiguous: true };
  }
  if (fresh.length === 1) return { record: fresh[0], method: "the single new ID after the pre-transaction snapshot" };
  return { record: null, method: "no new watch found" };
}

/**
 * A receipt error must stay failed or pending, never success. Reads the
 * fields genlayer-js exposes on a GenLayerTransaction receipt.
 */
export function receiptExecutionState(receipt: unknown): { failed: boolean; reason: string } {
  if (receipt === null || typeof receipt !== "object") return { failed: false, reason: "" };
  const record = receipt as Record<string, unknown>;
  const status = String(record.statusName ?? record.status ?? "");
  if (status === "UNDETERMINED") {
    return {
      failed: true,
      reason: "Validators did not reach a decision (UNDETERMINED). State is unchanged; the action can be retried.",
    };
  }
  if (status === "CANCELED") return { failed: true, reason: "Transaction was canceled." };
  const exec = String(record.txExecutionResultName ?? "");
  if (exec === "FINISHED_WITH_ERROR" || exec === "TIMEOUT" || exec === "DETERMINISTIC_VIOLATION") {
    return { failed: true, reason: `Execution finished with error (${exec}). State is unchanged.` };
  }
  const consensus = record.consensus_data as Record<string, unknown> | undefined;
  const leaderReceipts = Array.isArray(consensus?.leader_receipt)
    ? (consensus.leader_receipt as Array<Record<string, unknown>>)
    : [];
  for (const lr of leaderReceipts) {
    if (typeof lr.execution_result === "string" && lr.execution_result.toUpperCase().includes("ERROR")) {
      const detail = typeof lr.error === "string" && lr.error ? `: ${lr.error.slice(0, 300)}` : "";
      return { failed: true, reason: `Execution finished with error${detail}. State is unchanged.` };
    }
  }
  return { failed: false, reason: "" };
}

export function parsePositiveId(value: string): number | null {
  if (!/^\d+$/.test(value)) return null;
  const n = Number(value);
  return Number.isSafeInteger(n) && n >= 1 ? n : null;
}

// --- Write confirmation gate ---------------------------------------------
// A write may only be sent after (1) a wallet was explicitly connected via
// the Connect Wallet button and (2) the user confirmed an in-page review
// of exactly what will be sent. Submitting while disconnected never
// auto-connects; cancelling the review sends nothing; confirming sends
// exactly once. Pure logic, unit-tested in frontend-tests/.

export interface WriteReview {
  /** Account that was connected when the review was opened. */
  account: string;
  /** Set once the review is resolved; a resolved review cannot write again. */
  resolved: "confirmed" | "cancelled" | null;
}

export type WriteGateOutcome =
  | { decision: "connect-required"; review: null }
  | { decision: "review"; review: WriteReview };

/** Open a review only for an explicitly connected account. */
export function beginWriteReview(account: string | null | undefined): WriteGateOutcome {
  if (!account || !/^0x[0-9a-fA-F]{40}$/.test(account)) {
    return { decision: "connect-required", review: null };
  }
  return { decision: "review", review: { account, resolved: null } };
}

/**
 * Resolve a review. Returns true only for the first confirmation of an
 * unresolved review whose account is still the connected account.
 */
export function resolveWriteReview(
  review: WriteReview | null,
  action: "confirm" | "cancel",
  currentAccount: string | null | undefined,
): boolean {
  if (review === null || review.resolved !== null) return false;
  review.resolved = action === "confirm" ? "confirmed" : "cancelled";
  if (action === "cancel") return false;
  return (
    typeof currentAccount === "string" &&
    currentAccount.toLowerCase() === review.account.toLowerCase()
  );
}

/** Run `write` only if the gate allows it; returns whether it was sent. */
export async function executeGatedWrite(
  review: WriteReview | null,
  action: "confirm" | "cancel",
  currentAccount: string | null | undefined,
  write: () => Promise<void>,
): Promise<boolean> {
  if (!resolveWriteReview(review, action, currentAccount)) return false;
  await write();
  return true;
}
