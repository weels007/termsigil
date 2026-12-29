#!/usr/bin/env python3
"""Canonical live suite: numbered scenarios on the PINNED deployment.

The integration/e2e suites deploy fresh contracts for isolation; this suite
drives the canonical contract the frontend points at (CONTRACT_ADDRESS in
src/lib/genlayer.ts, the address in the explorer) with the two dedicated
test wallets, so its on-chain history shows the full method surface, not
just deploy + one check. Existing watches owned by others are never
touched; every scenario uses new watches created by this run, and the
run's watches are paused at the end.

  smoke_01 register owner watch A (IANA notice, matching baseline)
  smoke_02 check A -> NONE, read by ID
  smoke_03 register stranger watch B (EFF policy, contradicting baseline)
  smoke_04 check B -> material HIGH, categories set, read by ID
  smoke_05 stranger (B owner) updates B baseline to match, rev 1 archived
  smoke_06 re-check B -> NONE at revision 2
  smoke_07 register owner watch C (example domain notice)
  smoke_08 duplicate registration of A refused on canonical
  smoke_09 invalid URL (private IP) refused on canonical
  smoke_10 non-owner baseline update of A refused on canonical
  smoke_11 non-owner pause of A refused on canonical
  smoke_12 owner pauses A -> check on paused A refused on canonical
  smoke_13 owner resumes A -> stranger checks A -> NONE, attributed
  smoke_14 guard reads agree (counts, pagination, latest, by-ID)
  smoke_15 pause this run's watches (A, B, C)

~18 transactions on the canonical address. Every write asserts
ACCEPTED -> FINALIZED; refusals assert execution failure with the
contract's [EXPECTED] reason; every verdict is read back by verdict_id.
Hashes and verdicts are recorded in evidence.json under runs.smoke and
indexed by contract address in by_contract (canonical vs fresh-deploy).

    python scripts/smoke.py            # canonical address from the frontend
    python scripts/smoke.py 0x...      # or an explicit contract address

Wallet keys live outside the repo (see tests/live_support.py); never printed.
"""

import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tests"))

from live_support import (  # noqa: E402
    BASELINE,
    BASELINE_CONTRADICTING,
    BASELINE_MATERIAL_MATCHING,
    MATERIAL_URL,
    PAGE_URL,
    Live,
    assert_verdict_shape,
    canonical_address,
    check,
    read_int,
    read_json,
    scenario,
    write,
)

EXAMPLE_URL = "https://www.example.com/"
EXAMPLE_BASELINE = (
    "The page states that the domain is for use in illustrative examples "
    "in documents, that it may be used without prior coordination, and "
    "that it is not available for registration."
)


def main() -> int:
    address = sys.argv[1].strip() if len(sys.argv) > 1 else canonical_address()
    live = Live("smoke", address)
    print(f"[smoke] canonical contract {address}")
    stamp = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    state = {}
    try:
        watches_before = read_int(live, "get_watch_count")
        verdicts_before = read_int(live, "get_verdict_count")
        print(f"[smoke] before: {watches_before} watches, "
              f"{verdicts_before} verdicts (existing watches untouched)")

        with scenario("smoke_01_register_owner_watch_a"):
            baseline_a = BASELINE + f" Canonical smoke baseline {stamp}."
            state["baseline_a"] = baseline_a
            write(live, live.owner, "register_watch",
                  [f"Canonical smoke A {stamp}", PAGE_URL, baseline_a, ""],
                  "SMOKE_REGISTER_A")
            state["a"] = watches_before + 1
            watch = read_json(live, "get_watch", [state["a"]])
            assert watch["owner"].lower() == live.owner.address.lower()
            assert watch["active"] is True
            state["watch_a"] = watch
            print(f"[smoke] watch A = #{state['a']}")

        with scenario("smoke_02_check_a_none"):
            verdict = check(live, live.owner, state["a"], "SMOKE_CHECK_A")
            assert_verdict_shape(
                verdict, watch_id=state["a"], url=PAGE_URL,
                baseline_fingerprint=state["watch_a"]["baseline_fingerprint"],
                baseline_revision=1, checked_by=live.owner.address)
            assert verdict["material_change"] is False
            assert verdict["severity"] == "NONE"
            state["verdict_a1"] = verdict

        with scenario("smoke_03_register_stranger_watch_b"):
            baseline_b = BASELINE_CONTRADICTING + f" Recorded {stamp}."
            write(live, live.stranger, "register_watch",
                  [f"Canonical smoke B {stamp}", MATERIAL_URL, baseline_b, ""],
                  "SMOKE_REGISTER_B")
            state["b"] = watches_before + 2
            watch = read_json(live, "get_watch", [state["b"]])
            assert watch["owner"].lower() == live.stranger.address.lower()
            state["watch_b"] = watch
            print(f"[smoke] watch B = #{state['b']} (stranger-owned)")

        with scenario("smoke_04_check_b_material"):
            verdict = check(live, live.stranger, state["b"],
                            "SMOKE_CHECK_B_MATERIAL", attempts=6)
            assert_verdict_shape(
                verdict, watch_id=state["b"], url=MATERIAL_URL,
                baseline_fingerprint=state["watch_b"]["baseline_fingerprint"],
                baseline_revision=1, checked_by=live.stranger.address)
            assert verdict["material_change"] is True
            assert verdict["severity"] in ("LOW", "MEDIUM", "HIGH", "CRITICAL")
            assert verdict["categories"]
            state["verdict_b1"] = verdict
            print(f"[smoke] material verdict #{verdict['verdict_id']} "
                  f"{verdict['severity']} {verdict['categories']}")

        with scenario("smoke_05_update_baseline_b"):
            write(live, live.stranger, "update_baseline",
                  [state["b"],
                   BASELINE_MATERIAL_MATCHING + f" Recorded {stamp}.", ""],
                  "SMOKE_UPDATE_B")
            watch = read_json(live, "get_watch", [state["b"]])
            assert watch["baseline_revision"] == 2
            revisions = read_json(live, "get_baseline_revisions", [state["b"]])
            assert len(revisions) == 2
            assert revisions[0]["current"] is False
            assert revisions[0]["baseline_fingerprint"] == \
                state["watch_b"]["baseline_fingerprint"]
            assert revisions[1]["current"] is True
            state["watch_b_rev2"] = watch

        with scenario("smoke_06_recheck_b_none_rev2"):
            verdict = check(live, live.owner, state["b"], "SMOKE_CHECK_B_REV2")
            assert_verdict_shape(
                verdict, watch_id=state["b"], url=MATERIAL_URL,
                baseline_fingerprint=state["watch_b_rev2"]["baseline_fingerprint"],
                baseline_revision=2, checked_by=live.owner.address)
            assert verdict["material_change"] is False
            assert verdict["severity"] == "NONE"
            state["verdict_b2"] = verdict
            # Material history intact, still citing revision 1.
            assert read_json(live, "get_verdict_by_id",
                             [state["verdict_b1"]["verdict_id"]]) == \
                state["verdict_b1"]

        with scenario("smoke_07_register_owner_watch_c"):
            write(live, live.owner, "register_watch",
                  [f"Canonical smoke C {stamp}", EXAMPLE_URL,
                   EXAMPLE_BASELINE + f" Canonical smoke baseline {stamp}.",
                   ""],
                  "SMOKE_REGISTER_C")
            state["c"] = watches_before + 3
            watch = read_json(live, "get_watch", [state["c"]])
            assert watch["owner"].lower() == live.owner.address.lower()
            print(f"[smoke] watch C = #{state['c']}")

        with scenario("smoke_08_duplicate_refused"):
            before = read_int(live, "get_watch_count")
            write(live, live.owner, "register_watch",
                  [f"Canonical smoke A {stamp}", PAGE_URL,
                   state["baseline_a"], ""],
                  "SMOKE_DUPLICATE", expect="refused",
                  reason_contains="duplicate")
            assert read_int(live, "get_watch_count") == before

        with scenario("smoke_09_invalid_url_refused"):
            before = read_int(live, "get_watch_count")
            write(live, live.owner, "register_watch",
                  ["Canonical smoke private IP", "https://192.168.1.10/privacy",
                   BASELINE, ""],
                  "SMOKE_PRIVATE_IP", expect="refused",
                  reason_contains="url host is not allowed")
            assert read_int(live, "get_watch_count") == before

        with scenario("smoke_10_non_owner_update_refused"):
            before = read_json(live, "get_watch", [state["a"]])
            write(live, live.stranger, "update_baseline",
                  [state["a"], BASELINE_MATERIAL_MATCHING, ""],
                  "SMOKE_UPDATE_BY_STRANGER", expect="refused",
                  reason_contains="only the watch owner")
            assert read_json(live, "get_watch", [state["a"]]) == before

        with scenario("smoke_11_non_owner_pause_refused"):
            write(live, live.stranger, "set_active", [state["a"], False],
                  "SMOKE_PAUSE_BY_STRANGER", expect="refused",
                  reason_contains="only the watch owner")
            assert read_json(live, "get_watch", [state["a"]])["active"] is True

        with scenario("smoke_12_pause_then_check_refused"):
            write(live, live.owner, "set_active", [state["a"], False],
                  "SMOKE_PAUSE_A")
            assert read_json(live, "get_watch", [state["a"]])["active"] is False
            before = read_int(live, "get_verdict_count")
            write(live, live.owner, "check_watch", [state["a"]],
                  "SMOKE_CHECK_PAUSED", expect="refused",
                  reason_contains="watch is paused")
            assert read_int(live, "get_verdict_count") == before

        with scenario("smoke_13_resume_stranger_check_none"):
            write(live, live.owner, "set_active", [state["a"], True],
                  "SMOKE_RESUME_A")
            verdict = check(live, live.stranger, state["a"],
                            "SMOKE_CHECK_A_BY_STRANGER")
            assert_verdict_shape(
                verdict, watch_id=state["a"], url=PAGE_URL,
                baseline_fingerprint=state["watch_a"]["baseline_fingerprint"],
                baseline_revision=1, checked_by=live.stranger.address)
            assert verdict["material_change"] is False
            assert verdict["severity"] == "NONE"
            state["verdict_a2"] = verdict

        with scenario("smoke_14_guard_reads_agree"):
            watch_count = read_int(live, "get_watch_count")
            verdict_count = read_int(live, "get_verdict_count")
            assert watch_count == watches_before + 3
            assert verdict_count == verdicts_before + 4
            ids = read_json(live, "list_watch_ids", [])
            assert ids[-3:] == [state["a"], state["b"], state["c"]]
            page = read_json(live, "get_watches_range",
                             [watches_before, 3])
            assert [w["id"] for w in page] == [state["a"], state["b"],
                                               state["c"]]
            for watch_id, verdict in ((state["a"], state["verdict_a2"]),
                                      (state["b"], state["verdict_b2"])):
                assert read_json(live, "get_latest_verdict", [watch_id]) == verdict
                assert read_json(live, "get_verdict_by_id",
                                 [verdict["verdict_id"]]) == verdict
            per_b = read_json(live, "get_verdicts_for_watch", [state["b"]])
            assert [v["verdict_id"] for v in per_b] == [
                state["verdict_b1"]["verdict_id"],
                state["verdict_b2"]["verdict_id"]]
            print(f"[smoke] canonical registry: {watch_count} watches, "
                  f"{verdict_count} verdicts")

        with scenario("smoke_15_pause_smoke_watches"):
            write(live, live.owner, "set_active", [state["a"], False],
                  "SMOKE_FINAL_PAUSE_A")
            write(live, live.stranger, "set_active", [state["b"], False],
                  "SMOKE_FINAL_PAUSE_B")
            write(live, live.owner, "set_active", [state["c"], False],
                  "SMOKE_FINAL_PAUSE_C")
            for watch_id in (state["a"], state["b"], state["c"]):
                assert read_json(live, "get_watch", [watch_id])["active"] is False
            print("[smoke] this run's watches paused; others untouched")
    except BaseException:
        live.finish("failed")
        raise
    live.finish("passed")
    print("[smoke] canonical live suite passed")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
