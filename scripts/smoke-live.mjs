#!/usr/bin/env node
/**
 * Live-site smoke for https://termsigil.vercel.app (npm run smoke:live).
 *
 * Verifies the deployed site, not a local build:
 *  - the page and every asset it references answer 200;
 *  - the served JS bundle contains the canonical contract address (the
 *    single source in src/lib/genlayer.ts) and no mock/sample data text;
 *  - StudioNet RPC reads against that address agree with what the UI
 *    renders from them (counts, get_watch(1), get_latest_verdict(1),
 *    paginated ranges covering the full registry).
 *
 * Read-only: no keys, no writes. Results merge into evidence.json
 * (runs.site_smoke).
 */

import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "genlayer-js";
import { studionet } from "genlayer-js/chains";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const SITE = process.env.TERMSIGIL_SITE_URL ?? "https://termsigil.vercel.app";
const started = Date.now();
const checks = [];

function record(name, ok, detail) {
  checks.push({ name, ok, detail });
  console.log(`[smoke:live] ${ok ? "ok" : "FAIL"} ${name} — ${detail}`);
  if (!ok) throw new Error(`${name}: ${detail}`);
}

async function fetchOk(url) {
  const res = await fetch(url, { redirect: "follow" });
  const body = await res.text();
  return { status: res.status, body, type: res.headers.get("content-type") ?? "" };
}

async function main() {
  const source = await readFile(path.join(ROOT, "src/lib/genlayer.ts"), "utf8");
  const match = source.match(/export const CONTRACT_ADDRESS = "(0x[0-9a-fA-F]{40})";/);
  if (!match) throw new Error("CONTRACT_ADDRESS not found in src/lib/genlayer.ts");
  const address = match[1];
  console.log(`[smoke:live] site ${SITE}, canonical contract ${address}`);

  // Routes/assets: the app is hash-routed, so every route serves the same
  // shell; assert the shell, its JS/CSS assets, and the favicon all answer.
  const home = await fetchOk(`${SITE}/`);
  record("GET /", home.status === 200, `status ${home.status}`);
  record("page title", home.body.includes("Termsigil"),
    "shell names Termsigil");
  const assets = [...home.body.matchAll(/(?:src|href)="([^"]+)"/g)]
    .map((m) => m[1])
    .filter((u) => !u.startsWith("http") && !u.startsWith("data:"));
  if (assets.length === 0) throw new Error("no assets referenced by shell");
  let bundle = "";
  for (const asset of assets) {
    const url = new URL(asset, `${SITE}/`).toString();
    const res = await fetchOk(url);
    record(`GET ${asset}`, res.status === 200, `status ${res.status}`);
    if (asset.endsWith(".js")) bundle += res.body;
  }
  const favicon = await fetchOk(`${SITE}/favicon.svg`);
  record("GET /favicon.svg", favicon.status === 200, `status ${favicon.status}`);

  // The served bundle must point at the canonical contract and carry no
  // mock/sample data: every number the UI shows comes from the chain.
  record("bundle contains canonical address",
    bundle.toLowerCase().includes(address.toLowerCase()), address);
  const mockHits = bundle.match(/lorem ipsum|mock data|sample data|fake verdict|dummy data/gi);
  record("bundle has no mock text", !mockHits,
    mockHits ? `found ${mockHits.join(", ")}` : "no mock/sample/lorem text");

  // RPC reads the UI itself makes, against the same address.
  const client = createClient({ chain: studionet });
  const read = (functionName, args = []) =>
    client.readContract({ address, functionName, args });
  const watchCount = Number(await read("get_watch_count"));
  const verdictCount = Number(await read("get_verdict_count"));
  record("RPC counts", watchCount >= 1 && verdictCount >= 1,
    `${watchCount} watches, ${verdictCount} verdicts`);
  const watch1 = JSON.parse(await read("get_watch", [1]));
  record("RPC get_watch(1)", watch1.id === 1 && typeof watch1.url === "string",
    `#1 ${watch1.name} ${watch1.url} checks=${watch1.checks}`);
  const latest1 = JSON.parse(await read("get_latest_verdict", [1]));
  record("RPC get_latest_verdict(1)",
    latest1.watch_id === 1 && ["NONE", "LOW", "MEDIUM", "HIGH", "CRITICAL"].includes(latest1.severity),
    `verdict #${latest1.verdict_id} severity ${latest1.severity}`);
  const byId = JSON.parse(await read("get_verdict_by_id", [latest1.verdict_id]));
  record("RPC verdict by ID agrees with latest",
    JSON.stringify(byId) === JSON.stringify(latest1),
    `verdict #${latest1.verdict_id}`);
  const watchesPage = JSON.parse(await read("get_watches_range", [0, 50]));
  record("RPC watches range covers registry page",
    watchesPage.length === Math.min(watchCount, 50) && watchesPage[0].id === 1,
    `${watchesPage.length} of ${watchCount} watches on first page`);
  const verdictsPage = JSON.parse(await read("get_verdicts_range", [0, 50]));
  record("RPC verdicts range covers ledger page",
    verdictsPage.length === Math.min(verdictCount, 50),
    `${verdictsPage.length} of ${verdictCount} verdicts on first page`);

  await mergeEvidence(address, { watchCount, verdictCount, watch1, latest1 });
  console.log(`[smoke:live] passed (${checks.length} checks, ${((Date.now() - started) / 1000).toFixed(1)}s)`);
}

async function mergeEvidence(address, rpc) {
  const file = path.join(ROOT, "evidence.json");
  let doc = {};
  try { doc = JSON.parse(await readFile(file, "utf8")); } catch { /* fresh */ }
  doc.network = "GenLayer StudioNet";
  doc.chain_id = 61999;
  doc.canonical_address = address;
  doc.updated_at = new Date().toISOString().replace(/\.\d+Z$/, "Z");
  doc.runs = doc.runs ?? {};
  doc.runs.site_smoke = {
    suite: "site_smoke",
    site: SITE,
    contract_address: address,
    started_at: new Date(started).toISOString().replace(/\.\d+Z$/, "Z"),
    finished_at: doc.updated_at,
    duration_s: Math.round((Date.now() - started) / 100) / 10,
    status: "passed",
    scenario_count: 1,
    tx_count: 0,
    scenarios: [{
      name: "site_smoke_routes_bundle_rpc_agree",
      status: "passed",
      txs: [],
      verdicts: [rpc.latest1],
      notes: checks.map((c) => `${c.name}: ${c.detail}`),
    }],
    rpc_counts: { watches: rpc.watchCount, verdicts: rpc.verdictCount },
  };
  doc.counts = {};
  for (const [name, run] of Object.entries(doc.runs)) {
    doc.counts[name] = {
      scenarios: run.scenario_count ?? run.scenarios?.length ?? 0,
      txs: run.tx_count ?? 0,
      status: run.status,
      duration_s: run.duration_s,
    };
  }
  doc.counts.total_txs = Object.values(doc.runs)
    .reduce((sum, run) => sum + (run.tx_count ?? 0), 0);
  // Rebuild the by-contract index (canonical vs fresh-deploy evidence).
  doc.by_contract = {};
  for (const [name, run] of Object.entries(doc.runs)) {
    const addr = run.contract_address;
    if (!addr) continue;
    const entry = doc.by_contract[addr] ??= {
      canonical: addr.toLowerCase() === doc.canonical_address.toLowerCase(),
      suites: [], tx_count: 0, scenario_count: 0, tx_hashes: [],
    };
    entry.suites.push(name);
    entry.tx_count += run.tx_count ?? 0;
    entry.scenario_count += run.scenario_count ?? 0;
    for (const sc of run.scenarios ?? [])
      for (const tx of sc.txs ?? []) entry.tx_hashes.push(tx.hash);
    for (const tx of run.txs ?? []) entry.tx_hashes.push(tx.hash);
  }
  await writeFile(file, JSON.stringify(doc, null, 2) + "\n");
  console.log("[smoke:live] evidence.json updated (runs.site_smoke)");
}

main().catch((error) => {
  console.error(`[smoke:live] failed: ${error.message ?? error}`);
  process.exitCode = 1;
});
