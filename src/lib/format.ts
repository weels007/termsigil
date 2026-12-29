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
