#!/usr/bin/env node
/**
 * Read-only Studionet check for the deployed Termsigil contract.
 *
 * Reads CONTRACT_ADDRESS from src/lib/genlayer.ts (the single source) and
 * verifies, against real Studionet state, that the contract answers its
 * views: watch and verdict counts, the first watch, and the first verdict.
 * No keys, no writes, nothing signed — deployment itself is a separate,
 * deliberate step (see DEPLOY.md).
 *
 * Usage: npm run studionet
 */

import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "genlayer-js";
import { studionet } from "genlayer-js/chains";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");

async function contractAddress() {
  const source = await readFile(path.join(ROOT, "src/lib/genlayer.ts"), "utf8");
  const match = source.match(/export const CONTRACT_ADDRESS = "(0x[0-9a-fA-F]{40})";/);
  if (!match) {
    throw new Error("CONTRACT_ADDRESS not found in src/lib/genlayer.ts");
  }
  return match[1];
}

async function main() {
  const address = await contractAddress();
  console.log(`[studionet] Termsigil at ${address}`);
  const client = createClient({ chain: studionet });
  const read = (functionName, args = []) =>
    client.readContract({ address, functionName, args });

  const watchCount = Number(await read("get_watch_count"));
  const verdictCount = Number(await read("get_verdict_count"));
  console.log(`[studionet] watches: ${watchCount}, verdicts: ${verdictCount}`);

  if (watchCount > 0) {
    const watch = JSON.parse(await read("get_watch", [1]));
    console.log(
      `[studionet] watch #1: ${watch.name} — ${watch.url} (active=${watch.active}, checks=${watch.checks}, last_severity=${watch.last_severity})`,
    );
  }
  if (verdictCount > 0) {
    const verdict = JSON.parse(await read("get_verdict_by_id", [1]));
    console.log(
      `[studionet] verdict #1: watch #${verdict.watch_id}, material_change=${verdict.material_change}, severity=${verdict.severity}, evidence=${verdict.evidence_fingerprint}`,
    );
  }
  console.log("[studionet] read-only check passed");
}

main().catch((error) => {
  console.error(`[studionet] failed: ${error.message ?? error}`);
  process.exitCode = 1;
});
