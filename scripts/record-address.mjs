#!/usr/bin/env node
/**
 * Record a deployed Termsigil address in the three places that carry it:
 *
 *   - src/lib/genlayer.ts  (CONTRACT_ADDRESS, hard-set, never from env)
 *   - README.md            (the "Deployed contract address:" line)
 *   - SUBMISSION.md        (the "Explorer:" line)
 *
 * Usage:
 *   node scripts/record-address.mjs 0xabc...
 *   node scripts/record-address.mjs            # reads artifacts/studionet.json
 *
 * The genlayer.ts line is required and rewritten strictly. The README and
 * SUBMISSION lines are rewritten when present and reported when absent, so
 * this can run before those documents are finalized.
 */

import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const ADDRESS = /^0x[0-9a-fA-F]{40}$/;

const TARGETS = [
  {
    file: "src/lib/genlayer.ts",
    required: true,
    matches: (line) => line.startsWith("export const CONTRACT_ADDRESS"),
    rewrite: (_line, address) => `export const CONTRACT_ADDRESS = "${address}";`,
  },
  {
    file: "README.md",
    required: false,
    matches: (line) => line.startsWith("Deployed contract address:"),
    rewrite: (_line, address) =>
      `Deployed contract address: \`${address}\` on Studionet (chain 61999).`,
  },
  {
    file: "SUBMISSION.md",
    required: false,
    matches: (line) => line.startsWith("Explorer:"),
    rewrite: (_line, address) =>
      `Explorer: https://explorer-studio.genlayer.com/address/${address}`,
  },
];

async function resolveAddress() {
  const fromArgv = process.argv[2];
  if (typeof fromArgv === "string" && fromArgv.length > 0) {
    return fromArgv;
  }
  const artifactPath = path.join(ROOT, "artifacts", "studionet.json");
  const raw = await readFile(artifactPath, "utf8");
  const parsed = JSON.parse(raw);
  const address = parsed.address;
  if (typeof address !== "string") {
    throw new Error(`${artifactPath} has no address field`);
  }
  return address;
}

async function rewriteTarget(target, address) {
  const filePath = path.join(ROOT, target.file);
  let original;
  try {
    original = await readFile(filePath, "utf8");
  } catch {
    if (target.required) throw new Error(`${target.file} does not exist`);
    console.log(`[record-address] ${target.file}: absent, skipped`);
    return false;
  }
  const lines = original.split("\n");
  let hits = 0;
  const next = lines.map((line) => {
    if (!target.matches(line)) {
      return line;
    }
    hits += 1;
    return target.rewrite(line, address);
  });

  if (hits === 0) {
    if (target.required) {
      throw new Error(
        `${target.file} has no line to rewrite; the file drifted from the recorder`,
      );
    }
    console.log(`[record-address] ${target.file}: no matching line yet, skipped`);
    return false;
  }
  if (hits > 1) {
    throw new Error(`${target.file} has ${hits} matching lines; expected exactly one`);
  }

  const updated = next.join("\n");
  if (updated === original) {
    console.log(`[record-address] ${target.file}: already at ${address}`);
    return false;
  }
  await writeFile(filePath, updated, "utf8");
  console.log(`[record-address] ${target.file}: wrote ${address}`);
  return true;
}

async function main() {
  // Keep the casing the node reported: the contract is looked up by the
  // address the node wrote, and a lowercased form of it can miss.
  const address = (await resolveAddress()).trim();
  if (!ADDRESS.test(address)) {
    throw new Error(`Not a 20-byte hex address: ${address}`);
  }
  console.log(`[record-address] recording ${address}`);

  let changed = 0;
  for (const target of TARGETS) {
    if (await rewriteTarget(target, address)) {
      changed += 1;
    }
  }
  console.log(
    changed === 0
      ? "[record-address] nothing to commit"
      : `[record-address] ${changed} file(s) updated`,
  );
}

main().catch((error) => {
  console.error(`[record-address] failed: ${error.message}`);
  process.exitCode = 1;
});
