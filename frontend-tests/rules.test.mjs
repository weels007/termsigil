// Node tests for the Termsigil frontend pure rules (src/lib/rules.ts).
// Run: npm run test:frontend   (Node's type stripping imports the TS source)
import assert from "node:assert/strict";
import {
  beginWriteReview,
  collectAllPages,
  correlateVerdict,
  correlateWatch,
  executeGatedWrite,
  extractVerdictIdFromReceipt,
  filterVerdicts,
  filterWatches,
  normalizeCategories,
  parseContractJson,
  parsePositiveId,
  receiptExecutionState,
  toCount,
  validateBaseline,
  validateUrl,
  validateWatchInput,
} from "../src/lib/rules.ts";
import { formatDateUtc, shortHex } from "../src/lib/format.ts";

let passed = 0;
function check(name, fn) {
  return Promise.resolve()
    .then(fn)
    .then(() => { passed += 1; console.log("ok - " + name); });
}

const goodBaseline =
  "No sale of personal data. Fees fixed at signup. Data deleted on request within 30 days. No arbitration clause.";

await check("valid watch input passes and normalizes", () => {
  const { errors, value } = validateWatchInput({
    name: "  Example   Terms ",
    url: "https://example.com/legal/terms",
    baselineSummary: "  " + goodBaseline + "  ",
    baselineHash: " abc123 ",
  });
  assert.deepEqual(errors, {});
  assert.equal(value.name, "Example Terms");
  assert.equal(value.baselineHash, "abc123");
});

await check("name rules mirror contract", () => {
  assert.ok(validateWatchInput({ name: "", url: "https://example.com/t", baselineSummary: goodBaseline, baselineHash: "" }).errors.name);
  assert.ok(validateWatchInput({ name: "x".repeat(121), url: "https://example.com/t", baselineSummary: goodBaseline, baselineHash: "" }).errors.name);
  assert.equal(validateWatchInput({ name: "x".repeat(120), url: "https://example.com/t", baselineSummary: goodBaseline, baselineHash: "" }).errors.name, undefined);
});

await check("URL rules mirror contract", () => {
  const bad = [
    "ftp://example.com/terms",
    "https://user:pass@example.com/terms",
    "https://example.com/terms#section",
    "https://localhost/terms",
    "https://app.localhost/terms",
    "https://127.0.0.1/terms",
    "https://192.168.1.1/terms",
    "https://10.0.0.5/terms",
    "https://172.16.0.1/terms",
    "https://[::1]/terms",
    "https://example/terms",
    "https://exa mple.com/terms",
    "https://example.com:99999/terms",
    "https://0177.0.0.1/terms",
    "https://example.123/terms",
    "https://-bad.example.com/terms",
    "https://example.com/" + "a".repeat(500),
  ];
  for (const url of bad) assert.ok(validateUrl(url), "should reject " + url);
  const good = [
    "https://example.com/legal/terms",
    "http://sub.example.co.uk/privacy?lang=en",
    "https://8.8.8.8/policy",
    "https://example.com:8443/terms",
  ];
  for (const url of good) assert.equal(validateUrl(url), null, "should accept " + url);
});

await check("baseline rules mirror contract", () => {
  assert.ok(validateBaseline("too short", "").errors.baseline);
  assert.ok(validateBaseline("x".repeat(4001), "").errors.baseline);
  assert.equal(validateBaseline("x".repeat(40), "").errors.baseline, undefined);
  assert.ok(validateBaseline(goodBaseline, "h".repeat(129)).errors.hash);
  assert.equal(validateBaseline(goodBaseline, "h".repeat(128)).errors.hash, undefined);
});

await check("masking", () => {
  assert.equal(shortHex("0xB35cD589E70fCa1c8e3dB3ecDf57f71Fbc55E8D6"), "0xB35c…E8D6");
});

await check("contract result parsing", () => {
  assert.deepEqual(parseContractJson('{"id":1}'), { id: 1 });
  assert.deepEqual(parseContractJson({ id: 2 }), { id: 2 });
  assert.equal(toCount(7n), 7);
  assert.equal(toCount("3"), 3);
  assert.deepEqual(normalizeCategories(["data_sharing", "fees_pricing"]), ["data_sharing", "fees_pricing"]);
  assert.deepEqual(normalizeCategories("data_sharing,fees_pricing"), ["data_sharing", "fees_pricing"]);
  assert.deepEqual(normalizeCategories(""), []);
});

await check("collectAllPages aggregates every page, no cap", async () => {
  const total = 123;
  const all = await collectAllPages(async (offset, limit) => {
    const out = [];
    for (let i = offset; i < Math.min(offset + limit, total); i += 1) out.push(i);
    return out;
  }, 50);
  assert.equal(all.length, total);
  assert.equal(all[122], 122);
  assert.deepEqual(await collectAllPages(async () => [], 50), []);
  const exactMultiple = await collectAllPages(async (offset, limit) =>
    offset >= 100 ? [] : Array.from({ length: limit }, (_, i) => offset + i), 50);
  assert.equal(exactMultiple.length, 100);
  await assert.rejects(() => collectAllPages(async () => ({ error: "nope" }), 50));
});

await check("filters run over the full set", () => {
  const watches = [
    { id: 1, name: "Alpha Terms", url: "https://alpha.example/terms", owner: "0x" + "a".repeat(40), active: true, last_severity: "HIGH" },
    { id: 2, name: "Beta Privacy", url: "https://beta.example/privacy", owner: "0x" + "b".repeat(40), active: false, last_severity: "NONE" },
  ];
  assert.equal(filterWatches(watches, { query: "alpha", severity: "", status: "", mine: false }, null).length, 1);
  assert.equal(filterWatches(watches, { query: "", severity: "HIGH", status: "", mine: false }, null)[0].id, 1);
  assert.equal(filterWatches(watches, { query: "", severity: "", status: "paused", mine: false }, null)[0].id, 2);
  assert.equal(filterWatches(watches, { query: "", severity: "", status: "", mine: true }, "0x" + "B".repeat(40))[0].id, 2);

  const verdicts = [
    { verdict_id: 1, watch_id: 1, url: "https://alpha.example/terms", severity: "HIGH", material_change: true, categories: ["data_sharing"], checked_by: "0x" + "c".repeat(40) },
    { verdict_id: 2, watch_id: 2, url: "https://beta.example/privacy", severity: "NONE", material_change: false, categories: [], checked_by: "0x" + "c".repeat(40) },
  ];
  assert.equal(filterVerdicts(verdicts, { query: "", severity: "", material: "material" }).length, 1);
  assert.equal(filterVerdicts(verdicts, { query: "data_sharing", severity: "", material: "" })[0].verdict_id, 1);
});

await check("verdict correlation prefers receipt ID, then new-ID snapshot", () => {
  const verdicts = [{ verdict_id: 5 }, { verdict_id: 6 }, { verdict_id: 7 }];
  const pre = new Set([5, 6]);
  assert.equal(correlateVerdict({ receiptVerdictId: 6, verdictsForWatch: verdicts, preVerdictIds: pre }).record.verdict_id, 6);
  const fresh = correlateVerdict({ receiptVerdictId: null, verdictsForWatch: verdicts, preVerdictIds: pre });
  assert.equal(fresh.record.verdict_id, 7);
  assert.equal(fresh.ambiguous, undefined);
  const concurrent = correlateVerdict({ receiptVerdictId: null, verdictsForWatch: verdicts, preVerdictIds: new Set([5]) });
  assert.equal(concurrent.record.verdict_id, 7);
  assert.equal(concurrent.ambiguous, true);
  assert.equal(correlateVerdict({ receiptVerdictId: null, verdictsForWatch: verdicts, preVerdictIds: new Set([5, 6, 7]) }).record, null);
});

await check("watch correlation matches fresh ID + owner + URL", () => {
  const me = "0x" + "a".repeat(40);
  const watches = [
    { id: 1, owner: me, url: "https://alpha.example/terms" },
    { id: 2, owner: "0x" + "b".repeat(40), url: "https://alpha.example/terms" },
    { id: 3, owner: me, url: "https://alpha.example/terms" },
  ];
  const got = correlateWatch({ watches, preWatchIds: new Set([1, 2]), owner: me, url: "https://alpha.example/terms" });
  assert.equal(got.record.id, 3);
  assert.equal(correlateWatch({ watches, preWatchIds: new Set([1, 2, 3]), owner: me, url: "https://alpha.example/terms" }).record, null);
});

await check("receipt verdict_id extraction", () => {
  assert.equal(extractVerdictIdFromReceipt({
    consensus_data: { leader_receipt: [{ result: '{"verdict_id": 42, "severity": "HIGH"}' }] },
  }), 42);
  assert.equal(extractVerdictIdFromReceipt({ consensus_data: { leader_receipt: [{ result: "ok" }] } }), null);
  assert.equal(extractVerdictIdFromReceipt(null), null);
});

await check("receipt execution errors stay failed", () => {
  assert.equal(receiptExecutionState({ statusName: "FINALIZED", txExecutionResultName: "FINISHED_WITH_RETURN" }).failed, false);
  assert.equal(receiptExecutionState({ statusName: "FINALIZED", txExecutionResultName: "FINISHED_WITH_ERROR" }).failed, true);
  assert.equal(receiptExecutionState({ statusName: "UNDETERMINED" }).failed, true);
  assert.equal(receiptExecutionState({ statusName: "CANCELED" }).failed, true);
  assert.equal(receiptExecutionState({
    consensus_data: { leader_receipt: [{ execution_result: "FINISHED_WITH_ERROR", error: "[EXPECTED] watch is paused" }] },
  }).failed, true);
});

await check("positive IDs", () => {
  assert.equal(parsePositiveId("3"), 3);
  assert.equal(parsePositiveId("0"), null);
  assert.equal(parsePositiveId("-1"), null);
  assert.equal(parsePositiveId("1.5"), null);
  assert.equal(parsePositiveId("abc"), null);
});

await check("write gate: disconnected submit never writes or auto-connects", async () => {
  for (const account of [null, undefined, "", "not-an-address"]) {
    const gate = beginWriteReview(account);
    assert.equal(gate.decision, "connect-required");
    assert.equal(gate.review, null);
    let writes = 0;
    const sent = await executeGatedWrite(gate.review, "confirm", account, async () => { writes += 1; });
    assert.equal(sent, false);
    assert.equal(writes, 0);
  }
});

await check("write gate: cancel sends nothing", async () => {
  const me = "0x" + "a".repeat(40);
  const gate = beginWriteReview(me);
  assert.equal(gate.decision, "review");
  let writes = 0;
  const sent = await executeGatedWrite(gate.review, "cancel", me, async () => { writes += 1; });
  assert.equal(sent, false);
  assert.equal(writes, 0);
  // A cancelled review cannot be confirmed afterwards.
  assert.equal(await executeGatedWrite(gate.review, "confirm", me, async () => { writes += 1; }), false);
  assert.equal(writes, 0);
});

await check("write gate: confirm writes exactly once", async () => {
  const me = "0x" + "a".repeat(40);
  const gate = beginWriteReview(me);
  let writes = 0;
  const write = async () => { writes += 1; };
  assert.equal(await executeGatedWrite(gate.review, "confirm", me, write), true);
  assert.equal(writes, 1);
  assert.equal(await executeGatedWrite(gate.review, "confirm", me, write), false);
  assert.equal(writes, 1);
});

await check("write gate: account change before confirm sends nothing", async () => {
  const me = "0x" + "a".repeat(40);
  const other = "0x" + "b".repeat(40);
  const gate = beginWriteReview(me);
  let writes = 0;
  assert.equal(await executeGatedWrite(gate.review, "confirm", other, async () => { writes += 1; }), false);
  assert.equal(await executeGatedWrite(beginWriteReview(me).review, "confirm", null, async () => { writes += 1; }), false);
  assert.equal(writes, 0);
});

await check("dates are unambiguous UTC with month name", () => {
  assert.equal(formatDateUtc(new Date(Date.UTC(2026, 10, 7, 4, 12))), "7 Nov 2026, 04:12 UTC");
  assert.equal(formatDateUtc("2026-12-29T06:38:00Z"), "29 Dec 2026, 06:38 UTC");
  assert.equal(formatDateUtc("not a date"), "date unknown");
});

console.log("\n" + passed + " frontend rule tests passed.");
