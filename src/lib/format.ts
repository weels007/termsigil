/** Formatting for a printed ledger: addresses, hashes, category names. */

export const CATEGORY_LABELS: Record<string, string> = {
  data_collection: "Data collection",
  data_sharing: "Data sharing",
  data_retention: "Data retention",
  user_rights: "User rights",
  fees_pricing: "Fees & pricing",
  liability: "Liability",
  arbitration_disputes: "Arbitration & disputes",
  termination: "Termination",
  governing_law: "Governing law",
  security: "Security",
  subprocessors: "Subprocessors",
  other: "Other",
};

export function categoryLabel(key: string): string {
  return CATEGORY_LABELS[key] ?? key;
}

export function shortHex(value: string, head = 6, tail = 4): string {
  if (value.length <= head + tail + 1) {
    return value;
  }
  return `${value.slice(0, head)}…${value.slice(-tail)}`;
}

export function isAddress(value: string | null | undefined): value is string {
  return typeof value === "string" && /^0x[0-9a-fA-F]{40}$/.test(value);
}

export function isSameAddress(
  left: string | null | undefined,
  right: string | null | undefined,
): boolean {
  if (!isAddress(left) || !isAddress(right)) {
    return false;
  }
  return left.toLowerCase() === right.toLowerCase();
}

export function normalizeSpace(value: string): string {
  return value.split(/\s+/).filter(Boolean).join(" ");
}

const MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

/** Unambiguous UTC date, e.g. "7 Nov 2026, 04:12 UTC". Never locale order. */
export function formatDateUtc(value: Date | number | string): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "date unknown";
  const day = date.getUTCDate();
  const month = MONTHS[date.getUTCMonth()];
  const year = date.getUTCFullYear();
  const hh = String(date.getUTCHours()).padStart(2, "0");
  const mm = String(date.getUTCMinutes()).padStart(2, "0");
  return `${day} ${month} ${year}, ${hh}:${mm} UTC`;
}
