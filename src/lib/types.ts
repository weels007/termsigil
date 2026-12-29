/** The shapes contracts/termsigil.py returns. Views answer JSON strings. */

export type Severity = "NONE" | "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

export const SEVERITIES: Severity[] = ["NONE", "LOW", "MEDIUM", "HIGH", "CRITICAL"];

export interface Watch {
  id: number;
  owner: string;
  name: string;
  url: string;
  baseline_summary: string;
  baseline_hash: string;
  baseline_fingerprint: string;
  baseline_revision: number;
  active: boolean;
  checks: number;
  last_material_change: boolean;
  last_severity: Severity;
  /** Advisory only: not consensus-bound, never consequential. */
  last_summary: string;
  summary_is_advisory?: boolean;
}

export interface Verdict {
  verdict_id: number;
  watch_id: number;
  checked_by: string;
  material_change: boolean;
  severity: Severity;
  /** Advisory only: not consensus-bound, never consequential. */
  summary: string;
  summary_is_advisory?: boolean;
  /** The contract stores these comma-joined and returns a JSON array. */
  categories: string[] | string;
  url: string;
  baseline_hash: string;
  baseline_fingerprint: string;
  evidence_fingerprint: string;
  baseline_revision: number;
}

export interface BaselineRevision {
  watch_id: number;
  revision: number;
  baseline_summary: string;
  baseline_hash: string;
  baseline_fingerprint: string;
  replaced_by: string;
  current: boolean;
}

export interface ContractError {
  error: string;
  watch_id?: number;
  verdict_id?: number;
}

export function isContractError<T>(value: T | ContractError): value is ContractError {
  return (
    value !== null &&
    typeof value === "object" &&
    typeof (value as ContractError).error === "string"
  );
}
