#!/usr/bin/env node
/**
 * Real-wallet StudioNet e2e for Termsigil (+ one LinguaVerdict cycle).
 *
 * Creates (once) a dedicated EVM test wallet, funds it from the official
 * StudioNet faucet (sim_fundAccount), deploys Termsigil through the same
 * genlayer-js account-signing write path the frontend uses, registers a real
 * watch, runs check_watch, verifies every read the UI makes, and runs one
 * LinguaVerdict submit_evaluation against its recorded deployment.
 *
 * The private key lives ONLY in ../.private/test-wallet.json relative to the
 * genlayer-builder root (outside this repo; override with TERMSIGIL_WALLET_FILE).
 * It is never printed, logged, or written into the artifact. The artifact
 * (artifacts/real-wallet-e2e.json) carries public evidence only.
 *
 * Re-runnable: completed phases recorded in the artifact are reused (tx
 * hashes are saved before waiting, so an interrupted run resumes waiting
 * instead of resubmitting). Pass --redeploy to force a fresh Termsigil
 * deployment + watch + check cycle.
 *
 * Boundary: this exercises genlayer-js account signing. Browser-extension
 * signing in the frontend cannot be automated here.
 *
 * Usage: node scripts/real-wallet-e2e.mjs [--redeploy]
 */

import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createAccount, createClient, generatePrivateKey } from "genlayer-js";
import { studionet } from "genlayer-js/chains";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const BUILDER_ROOT = path.resolve(ROOT, "..");
const WALLET_FILE =
  process.env.TERMSIGIL_WALLET_FILE ??
  path.join(BUILDER_ROOT, ".private", "test-wallet.json");
const ARTIFACT_FILE = path.join(ROOT, "artifacts", "real-wallet-e2e.json");
const CONTRACT_FILE = path.join(ROOT, "contracts", "termsigil.py");
const LINGUA_DEPLOYMENT = path.join(BUILDER_ROOT, "linguaverdict", "deployment.json");
const RPC_URL = "https://studio.genlayer.com/api";
const FAUCET_WEI = 100_000_000_000_000_000_000n; // 100 GEN
const REDEPLOY = process.argv.includes("--redeploy");

// Clarion fee posture: light writes vs heavy nondet judgment writes.
const LIGHT = { leaderTimeunitsAllocation: 125, validatorTimeunitsAllocation: 250 };
const HEAVY = { leaderTimeunitsAllocation: 600, validatorTimeunitsAllocation: 600 };

const WATCH = {
  name: "IANA reserved domains notice",
  url: "https://www.iana.org/domains/reserved",
  baseline:
    "The page states that example.com, example.net, example.org and " +
    "example.edu are reserved for documentation and illustrative examples, " +
    "are not available for registration or transfer, and that special-use " +
    "domain names are documented in RFC 6761. It charges no fees, collects " +
    "no personal data for this notice, and has no arbitration clause.",
  baselineHash: "",
};

const LINGUA_SAMPLE = [
  "Penyewa wajib membayar sewa paling lambat tanggal 5 setiap bulan dan tidak boleh menyewakan kembali unit tanpa izin tertulis pemilik.",
  "The tenant must pay rent no later than the 5th of each month and must not sublet the unit without the owner's written permission.",
  "Indonesian",
  "English",
  "legal",
  "",
];

const log = (msg) => console.log(`[real-wallet-e2e] ${msg}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function loadOrCreateWallet() {
  if (existsSync(WALLET_FILE)) {
    const data = JSON.parse(await readFile(WALLET_FILE, "utf8"));
    const account = createAccount(data.privateKey);
    log(`reusing dedicated test wallet ${account.address}`);
    return account;
  }
  const privateKey = generatePrivateKey();
  const account = createAccount(privateKey);
  await mkdir(path.dirname(WALLET_FILE), { recursive: true, mode: 0o700 });
  await chmod(path.dirname(WALLET_FILE), 0o700);
  await writeFile(
    WALLET_FILE,
    JSON.stringify(
      { address: account.address, privateKey, purpose: "genlayer-builder StudioNet test wallet", createdAt: new Date().toISOString() },
      null,
      2,
    ) + "\n",
    { mode: 0o600 },
  );
  await chmod(WALLET_FILE, 0o600);
  log(`created dedicated test wallet ${account.address} (key stored outside repo, mode 600)`);
  return account;
}

async function rpc(method, params) {
  const res = await fetch(RPC_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const body = await res.json();
  if (body.error) throw new Error(`${method} failed: ${JSON.stringify(body.error)}`);
  return body.result;
}

const balanceWei = async (address) => BigInt(await rpc("eth_getBalance", [address, "latest"]));

let artifact = {};
async function saveArtifact() {
  artifact.updatedAt = new Date().toISOString();
  await mkdir(path.dirname(ARTIFACT_FILE), { recursive: true });
  await writeFile(ARTIFACT_FILE, JSON.stringify(artifact, null, 2) + "\n");
}

function feesFromEstimate(estimate) {
  if (!estimate?.policy?.enabled) return undefined;
  const fees = { distribution: estimate.distribution, feeValue: estimate.feeValue };
  if (estimate.messageAllocations) fees.messageAllocations = estimate.messageAllocations;
  return fees;
}

const feeEvidence = (estimate) => ({
  policyEnabled: Boolean(estimate?.policy?.enabled),
  feeValueWei: estimate?.feeValue?.toString() ?? null,
  leaderTimeunitsAllocation: estimate?.distribution?.leaderTimeunitsAllocation?.toString() ?? null,
  validatorTimeunitsAllocation: estimate?.distribution?.validatorTimeunitsAllocation?.toString() ?? null,
});

const STATUS_NAMES = { 5: "ACCEPTED", 7: "FINALIZED" };
const statusLabel = (receipt) =>
  receipt.statusName ?? STATUS_NAMES[receipt.status] ?? String(receipt.status);

async function waitWithRetry(client, hash, status, label) {
  // Studio RPC occasionally returns a transient non-JSON error page while
  // polling; retry the wait (never resubmit the transaction).
  let lastErr;
  for (let attempt = 0; attempt < 10; attempt++) {
    try {
      return await client.waitForTransactionReceipt({
        hash, status, interval: 5000, retries: 240,
      });
    } catch (err) {
      lastErr = err;
      log(`${label}: wait ${status} transient error (${err?.message ?? err}); retrying wait`);
      await sleep(15000);
    }
  }
  throw lastErr;
}

async function waitAcceptedThenFinalized(client, hash, label) {
  log(`${label}: waiting ACCEPTED for ${hash}`);
  const accepted = await waitWithRetry(client, hash, "ACCEPTED", label);
  log(`${label}: ACCEPTED (status=${statusLabel(accepted)}, execution=${accepted.txExecutionResultName ?? "?"})`);
  log(`${label}: waiting FINALIZED`);
  const finalized = await waitWithRetry(client, hash, "FINALIZED", label);
  log(`${label}: FINALIZED (status=${statusLabel(finalized)}, execution=${finalized.txExecutionResultName ?? "?"})`);
  if (finalized.txExecutionResultName && finalized.txExecutionResultName !== "FINISHED_WITH_RETURN") {
    throw new Error(`${label} execution did not finish with return: ${finalized.txExecutionResultName}`);
  }
  return finalized;
}

async function readRetry(client, address, functionName, args = []) {
  let lastErr;
  for (let i = 0; i < 8; i++) {
    try {
      return await client.readContract({ address, functionName, args });
    } catch (err) {
      lastErr = err;
      await sleep(10000);
    }
  }
  throw lastErr;
}

async function main() {
  if (existsSync(ARTIFACT_FILE) && !REDEPLOY) {
    artifact = JSON.parse(await readFile(ARTIFACT_FILE, "utf8"));
    log("resuming from existing artifact (pass --redeploy for a fresh Termsigil cycle)");
  }
  for (const section of [artifact.termsigil, artifact.linguaverdict]) {
    if (!section) continue;
    for (const [k, v] of Object.entries(section)) {
      if (k.endsWith("Status") && STATUS_NAMES[v]) section[k] = STATUS_NAMES[v];
    }
  }
  const account = await loadOrCreateWallet();
  artifact.network = "GenLayer StudioNet (chain 61999)";
  artifact.rpc = RPC_URL;
  artifact.walletAddress = account.address;
  artifact.signingBoundary =
    "genlayer-js account signing (same SDK write path as frontend); browser-extension signing cannot be automated";
  await saveArtifact();

  const client = createClient({ chain: studionet, account });

  // --- Faucet -------------------------------------------------------------
  if (!artifact.faucet) {
    const before = await balanceWei(account.address);
    log(`balance before faucet: ${before} wei`);
    // Checksummed EIP-55 address required; lowercase is silently ignored.
    const fundResult = await rpc("sim_fundAccount", [account.address, Number(FAUCET_WEI)]);
    log(`sim_fundAccount result: ${JSON.stringify(fundResult)}`);
    let after = before;
    for (let i = 0; i < 12 && after <= before; i++) {
      await sleep(3000);
      after = await balanceWei(account.address);
    }
    log(`balance after faucet: ${after} wei`);
    if (after <= before) throw new Error("faucet did not increase balance");
    artifact.faucet = {
      method: "sim_fundAccount",
      amountWei: FAUCET_WEI.toString(),
      balanceBeforeWei: before.toString(),
      balanceAfterWei: after.toString(),
    };
    await saveArtifact();
  } else {
    log(`faucet already recorded: ${artifact.faucet.amountWei} wei, balance after ${artifact.faucet.balanceAfterWei} wei`);
  }

  // --- Deploy Termsigil ---------------------------------------------------
  if (REDEPLOY) {
    delete artifact.termsigil;
    delete artifact.frontendReads;
    await saveArtifact();
  }
  artifact.termsigil ??= {};
  const ts = artifact.termsigil;

  if (!ts.contractAddress) {
    if (!ts.deployTxHash) {
      const code = await readFile(CONTRACT_FILE, "utf8");
      const estimate = await client.estimateTransactionFees({ ...LIGHT });
      ts.deployFees = feeEvidence(estimate);
      const hash = await client.deployContract({ code, args: [], fees: feesFromEstimate(estimate) });
      ts.deployTxHash = hash;
      await saveArtifact();
      log(`deploy submitted: ${hash}`);
    }
    const receipt = await waitAcceptedThenFinalized(client, ts.deployTxHash, "deploy");
    const address =
      receipt.txDataDecoded?.contractAddress ?? receipt.recipient ?? receipt.to_address;
    if (!address) throw new Error("could not extract contract address from deploy receipt");
    ts.contractAddress = address;
    ts.deployStatus = statusLabel(receipt);
    ts.deployExecution = receipt.txExecutionResultName ?? null;
    await saveArtifact();
    log(`Termsigil deployed at ${address}`);
  } else {
    log(`reusing Termsigil deployment ${ts.contractAddress} (deploy tx ${ts.deployTxHash})`);
  }
  const contractAddress = ts.contractAddress;
  const watchCountAtDeploy = Number(await readRetry(client, contractAddress, "get_watch_count"));
  log(`get_watch_count after deploy/resume: ${watchCountAtDeploy}`);
  if (ts.watchCountAfterDeploy === undefined) ts.watchCountAfterDeploy = watchCountAtDeploy;
  await saveArtifact();

  // --- Register watch -----------------------------------------------------
  if (!ts.watchId) {
    if (!ts.registerTxHash) {
      ts.watchCountBeforeRegister = Number(await readRetry(client, contractAddress, "get_watch_count"));
      const args = [WATCH.name, WATCH.url, WATCH.baseline, WATCH.baselineHash];
      const estimate = await client.estimateTransactionFeesForWrite({
        account, address: contractAddress, functionName: "register_watch", args, ...LIGHT,
      });
      ts.registerFees = feeEvidence(estimate);
      const hash = await client.writeContract({
        address: contractAddress, functionName: "register_watch", args,
        fees: feesFromEstimate(estimate),
      });
      ts.registerTxHash = hash;
      await saveArtifact();
      log(`register_watch submitted: ${hash}`);
    }
    const receipt = await waitAcceptedThenFinalized(client, ts.registerTxHash, "register_watch");
    ts.registerStatus = statusLabel(receipt);
    ts.registerExecution = receipt.txExecutionResultName ?? null;
    // Correlate: pre-tx count snapshot + 1 is the new watch id; verify by read-back.
    const countAfter = Number(await readRetry(client, contractAddress, "get_watch_count"));
    const watchId = (ts.watchCountBeforeRegister ?? 0) + 1;
    if (countAfter < watchId) throw new Error(`watch count ${countAfter} < expected new id ${watchId}`);
    const watch = JSON.parse(await readRetry(client, contractAddress, "get_watch", [watchId]));
    if (watch.url !== WATCH.url || watch.error) throw new Error(`watch read-back mismatch: ${JSON.stringify(watch)}`);
    ts.watchId = watchId;
    ts.watch = watch;
    await saveArtifact();
    log(`watch #${watchId} registered and read back: ${watch.name} ${watch.url}`);
  }

  // --- Check watch --------------------------------------------------------
  if (!ts.verdict) {
    if (!ts.checkTxHash) {
      ts.verdictCountBeforeCheck = Number(await readRetry(client, contractAddress, "get_verdict_count"));
      const estimate = await client.estimateTransactionFeesForWrite({
        account, address: contractAddress, functionName: "check_watch", args: [ts.watchId], ...HEAVY,
      });
      ts.checkFees = feeEvidence(estimate);
      const hash = await client.writeContract({
        address: contractAddress, functionName: "check_watch", args: [ts.watchId],
        fees: feesFromEstimate(estimate),
      });
      ts.checkTxHash = hash;
      await saveArtifact();
      log(`check_watch submitted: ${hash}`);
    }
    const receipt = await waitAcceptedThenFinalized(client, ts.checkTxHash, "check_watch");
    ts.checkStatus = statusLabel(receipt);
    ts.checkExecution = receipt.txExecutionResultName ?? null;
    const verdictId = (ts.verdictCountBeforeCheck ?? 0) + 1;
    const verdict = JSON.parse(await readRetry(client, contractAddress, "get_verdict_by_id", [verdictId]));
    if (verdict.error || verdict.verdict_id !== verdictId || verdict.watch_id !== ts.watchId) {
      throw new Error(`verdict read-back mismatch: ${JSON.stringify(verdict)}`);
    }
    const perWatch = JSON.parse(await readRetry(client, contractAddress, "get_verdicts_for_watch", [ts.watchId]));
    ts.verdictId = verdictId;
    ts.verdict = verdict;
    ts.verdictIdsForWatch = perWatch.map((v) => v.verdict_id);
    await saveArtifact();
    log(`verdict #${verdictId}: material=${verdict.material_change} severity=${verdict.severity} categories=${JSON.stringify(verdict.categories)} evidence=${verdict.evidence_fingerprint}`);
  }

  // --- Frontend-read verification (exactly the reads the UI makes) --------
  const reads = {};
  reads.get_watch_count = Number(await readRetry(client, contractAddress, "get_watch_count"));
  reads.get_verdict_count = Number(await readRetry(client, contractAddress, "get_verdict_count"));
  reads.get_watches_range_0_50 = JSON.parse(await readRetry(client, contractAddress, "get_watches_range", [0, 50]));
  reads.get_verdicts_range_0_50 = JSON.parse(await readRetry(client, contractAddress, "get_verdicts_range", [0, 50]));
  reads.get_watch_1 = JSON.parse(await readRetry(client, contractAddress, "get_watch", [1]));
  reads.get_verdict_by_id_1 = JSON.parse(await readRetry(client, contractAddress, "get_verdict_by_id", [1]));
  reads.get_latest_verdict_1 = JSON.parse(await readRetry(client, contractAddress, "get_latest_verdict", [1]));
  const frontendOk =
    reads.get_watch_count >= 1 &&
    reads.get_verdict_count >= 1 &&
    reads.get_watches_range_0_50.some((w) => w.id === ts.watchId && w.url === WATCH.url) &&
    reads.get_verdicts_range_0_50.some((v) => v.verdict_id === ts.verdictId) &&
    reads.get_watch_1.id === 1 &&
    reads.get_verdict_by_id_1.verdict_id === 1 &&
    reads.get_latest_verdict_1.verdict_id === ts.verdictId;
  artifact.frontendReads = { ok: frontendOk, ...reads };
  await saveArtifact();
  log(`frontend reads ok=${frontendOk}: watches=${reads.get_watch_count} verdicts=${reads.get_verdict_count}`);
  if (!frontendOk) throw new Error("frontend-read verification failed");

  // --- LinguaVerdict one real cycle ---------------------------------------
  const linguaDeployment = JSON.parse(await readFile(LINGUA_DEPLOYMENT, "utf8"));
  artifact.linguaverdict ??= {};
  const lv = artifact.linguaverdict;
  lv.contractAddress = linguaDeployment.address;
  if (!lv.evaluation) {
    const countBefore = Number(await readRetry(client, lv.contractAddress, "get_evaluation_count"));
    log(`LinguaVerdict ${lv.contractAddress} evaluations before: ${countBefore}`);
    if (!lv.submitTxHash) {
      lv.evaluationCountBefore = countBefore;
      const estimate = await client.estimateTransactionFeesForWrite({
        account, address: lv.contractAddress, functionName: "submit_evaluation",
        args: LINGUA_SAMPLE, ...HEAVY,
      });
      lv.submitFees = feeEvidence(estimate);
      const hash = await client.writeContract({
        address: lv.contractAddress, functionName: "submit_evaluation", args: LINGUA_SAMPLE,
        fees: feesFromEstimate(estimate),
      });
      lv.submitTxHash = hash;
      await saveArtifact();
      log(`submit_evaluation submitted: ${hash}`);
    }
    const receipt = await waitAcceptedThenFinalized(client, lv.submitTxHash, "submit_evaluation");
    lv.submitStatus = statusLabel(receipt);
    lv.submitExecution = receipt.txExecutionResultName ?? null;
    const evaluationId = (lv.evaluationCountBefore ?? countBefore) + 1;
    const evaluation = JSON.parse(await readRetry(client, lv.contractAddress, "get_evaluation", [evaluationId]));
    if (evaluation.error || evaluation.evaluation_id !== evaluationId) {
      throw new Error(`evaluation read-back mismatch: ${JSON.stringify(evaluation)}`);
    }
    lv.evaluationId = evaluationId;
    lv.evaluation = evaluation;
    await saveArtifact();
    log(`evaluation #${evaluationId}: verdict=${evaluation.verdict} score=${evaluation.score} critical=${evaluation.has_critical_error}`);
  } else {
    log(`LinguaVerdict cycle already recorded: evaluation #${lv.evaluationId} tx ${lv.submitTxHash}`);
  }

  artifact.finalWalletBalanceWei = (await balanceWei(account.address)).toString();
  await saveArtifact();
  log(`final wallet balance: ${artifact.finalWalletBalanceWei} wei`);
  log(`artifact written: ${ARTIFACT_FILE}`);
}

main().catch((err) => {
  console.error(`[real-wallet-e2e] failed: ${err?.message ?? err}`);
  process.exitCode = 1;
});
