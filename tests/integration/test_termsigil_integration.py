"""Integration suite: numbered live judgment scenarios on StudioNet.

One fresh deployment for the whole module, two real wallets (owner +
stranger), live web fetch + live LLM consensus on every check. Scenarios run
in order against shared state, like Bolt's mature live suites:

  test_01 deploy, empty registry
  test_02 register watch A (baseline matches live page) -> check -> NONE
  test_03 register watch B (baseline contradicts live page) -> check ->
          material change, severity >= LOW, categories non-empty
  test_04 owner updates B's baseline to match -> re-check -> NONE at
          revision 2, revision 1 archived, material verdict history intact
  test_05 stranger checks A (anyone may check), verdict attributed to stranger
  test_06 guard/pagination reads agree (latest, per-watch index, ranges)
  test_07 concurrent checks from two wallets on two watches, no
          cross-selection of verdict records

Every verdict is read back by its own verdict_id; every write asserts
ACCEPTED -> FINALIZED. UNDETERMINED checks are retried with a fresh
transaction and recorded in evidence.json.

Run: gltest tests/integration/ -v -s --network studionet
  or: pytest tests/integration/ -v -s
"""

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import live_support as ls  # noqa: E402
from live_support import (  # noqa: E402
    BASELINE,
    BASELINE_CONTRADICTING,
    BASELINE_MATERIAL_MATCHING,
    MATERIAL_URL,
    PAGE_URL,
    Live,
    assert_verdict_shape,
    check,
    deploy_fresh,
    read_int,
    read_json,
    scenario,
    submit_write,
    finish_write,
    write,
)

STATE = {}


@pytest.fixture(scope="module")
def live():
    ctx = Live("integration")
    yield ctx
    run = ls._RUN
    ok = run is not None and all(
        s["status"] == "passed" for s in run.data["scenarios"]
    )
    ctx.finish("passed" if ok else "failed")


@pytest.fixture(autouse=True)
def _scenario(request):
    with scenario(request.node.name):
        yield


def test_01_deploy_empty_registry(live):
    deploy_fresh(live)
    assert read_int(live, "get_watch_count") == 0
    assert read_int(live, "get_verdict_count") == 0
    assert read_json(live, "list_watch_ids", []) == []
    assert read_json(live, "get_all_watches", []) == []
    assert read_json(live, "get_all_verdicts", []) == []
    assert read_json(live, "get_latest_verdict", [1])["error"] == "watch not found"


def test_02_register_watch_a_check_none(live):
    write(live, live.owner, "register_watch",
          ["IANA reserved domains notice", PAGE_URL, BASELINE, ""],
          "REGISTER_A")
    watch = read_json(live, "get_watch", [1])
    assert watch["id"] == 1
    assert watch["owner"].lower() == live.owner.address.lower()
    assert watch["url"] == PAGE_URL
    assert watch["baseline_revision"] == 1
    assert watch["active"] is True
    assert watch["checks"] == 0
    assert read_json(live, "get_latest_verdict", [1])["error"] == "no verdicts yet"
    STATE["watch_a"] = watch

    verdict = check(live, live.owner, 1, "CHECK_A")
    assert_verdict_shape(
        verdict, watch_id=1, url=PAGE_URL,
        baseline_fingerprint=watch["baseline_fingerprint"],
        baseline_revision=1, checked_by=live.owner.address,
    )
    # The baseline faithfully describes the live page: no material change.
    assert verdict["material_change"] is False
    assert verdict["severity"] == "NONE"
    assert verdict["categories"] == []
    STATE["verdict_a1"] = verdict
    assert read_json(live, "get_latest_verdict", [1]) == verdict
    watch_after = read_json(live, "get_watch", [1])
    assert watch_after["checks"] == 1
    assert watch_after["last_severity"] == "NONE"
    assert watch_after["last_material_change"] is False


def test_03_register_watch_b_contradicting_baseline_material(live):
    write(live, live.owner, "register_watch",
          ["EFF privacy policy (contradicted baseline)", MATERIAL_URL,
           BASELINE_CONTRADICTING, ""],
          "REGISTER_B")
    watch = read_json(live, "get_watch", [2])
    assert watch["baseline_revision"] == 1
    STATE["watch_b"] = watch

    verdict = check(live, live.owner, 2, "CHECK_B_MATERIAL", attempts=6)
    assert_verdict_shape(
        verdict, watch_id=2, url=MATERIAL_URL,
        baseline_fingerprint=watch["baseline_fingerprint"],
        baseline_revision=1, checked_by=live.owner.address,
    )
    # The committed baseline says EFF sells/rents visitor information and
    # shares it with government entities on request; the live policy
    # explicitly states the opposite: consensus must call this material,
    # at some severity, with categories named.
    assert verdict["material_change"] is True
    assert verdict["severity"] in ("LOW", "MEDIUM", "HIGH", "CRITICAL")
    assert verdict["categories"]
    STATE["verdict_b1"] = verdict
    watch_after = read_json(live, "get_watch", [2])
    assert watch_after["checks"] == 1
    assert watch_after["last_material_change"] is True
    assert watch_after["last_severity"] == verdict["severity"]


def test_04_baseline_update_recheck_none_rev2_archived(live):
    write(live, live.owner, "update_baseline",
          [2, BASELINE_MATERIAL_MATCHING, ""],
          "UPDATE_BASELINE_B")
    watch = read_json(live, "get_watch", [2])
    assert watch["baseline_revision"] == 2
    assert watch["baseline_fingerprint"] != STATE["watch_b"]["baseline_fingerprint"]
    STATE["watch_b_rev2"] = watch

    revisions = read_json(live, "get_baseline_revisions", [2])
    assert len(revisions) == 2
    assert revisions[0]["revision"] == 1
    assert revisions[0]["current"] is False
    assert revisions[0]["baseline_fingerprint"] == \
        STATE["watch_b"]["baseline_fingerprint"]
    assert revisions[0]["replaced_by"].lower() == live.owner.address.lower()
    assert revisions[1]["revision"] == 2
    assert revisions[1]["current"] is True
    assert revisions[1]["baseline_fingerprint"] == watch["baseline_fingerprint"]

    verdict = check(live, live.owner, 2, "CHECK_B_REV2")
    assert_verdict_shape(
        verdict, watch_id=2, url=MATERIAL_URL,
        baseline_fingerprint=watch["baseline_fingerprint"],
        baseline_revision=2, checked_by=live.owner.address,
    )
    assert verdict["material_change"] is False
    assert verdict["severity"] == "NONE"
    STATE["verdict_b2"] = verdict

    # History is never rewritten: the material verdict still cites rev 1.
    assert read_json(live, "get_verdict_by_id",
                     [STATE["verdict_b1"]["verdict_id"]]) == STATE["verdict_b1"]
    per_watch = read_json(live, "get_verdicts_for_watch", [2])
    assert [v["verdict_id"] for v in per_watch] == [
        STATE["verdict_b1"]["verdict_id"], verdict["verdict_id"]
    ]


def test_05_stranger_check_allowed_attributed(live):
    verdict = check(live, live.stranger, 1, "CHECK_A_BY_STRANGER")
    assert_verdict_shape(
        verdict, watch_id=1, url=PAGE_URL,
        baseline_fingerprint=STATE["watch_a"]["baseline_fingerprint"],
        baseline_revision=1, checked_by=live.stranger.address,
    )
    assert verdict["material_change"] is False
    assert verdict["severity"] == "NONE"
    STATE["verdict_a2"] = verdict
    # The stranger gained no ownership by checking.
    watch = read_json(live, "get_watch", [1])
    assert watch["owner"].lower() == live.owner.address.lower()
    assert watch["checks"] == 2


def test_06_guard_pagination_reads_agree(live):
    assert read_int(live, "get_watch_count") == 2
    assert read_int(live, "get_verdict_count") == 4
    assert read_json(live, "list_watch_ids", []) == [1, 2]

    all_watches = read_json(live, "get_all_watches", [])
    assert [w["id"] for w in all_watches] == [1, 2]
    assert read_json(live, "get_watches_range", [0, 1]) == all_watches[:1]
    assert read_json(live, "get_watches_range", [1, 1]) == all_watches[1:]
    assert read_json(live, "get_watches_range", [2, 10]) == []
    assert read_json(live, "get_watches_range", [0, 50]) == all_watches

    all_verdicts = read_json(live, "get_all_verdicts", [])
    assert [v["verdict_id"] for v in all_verdicts] == [1, 2, 3, 4]
    assert read_json(live, "get_verdicts_range", [0, 2]) == all_verdicts[:2]
    assert read_json(live, "get_verdicts_range", [2, 2]) == all_verdicts[2:]
    assert read_json(live, "get_verdicts_range", [4, 10]) == []

    for watch_id, expected_ids in ((1, [1, 4]), (2, [2, 3])):
        per_watch = read_json(live, "get_verdicts_for_watch", [watch_id])
        assert [v["verdict_id"] for v in per_watch] == expected_ids
        ranged = read_json(live, "get_verdicts_for_watch_range",
                           [watch_id, 1, 1])
        assert ranged == per_watch[1:]
        latest = read_json(live, "get_latest_verdict", [watch_id])
        assert latest == per_watch[-1]
        assert latest == read_json(live, "get_verdict_by_id",
                                   [expected_ids[-1]])


def test_07_concurrent_checks_two_wallets_no_cross_selection(live):
    before = read_int(live, "get_verdict_count")
    # Submit both checks before waiting on either: owner on watch A,
    # stranger on watch B, genuinely in flight at the same time.
    pending_a = submit_write(live, live.owner, "check_watch", [1],
                             "CHECK_A_CONCURRENT")
    pending_b = submit_write(live, live.stranger, "check_watch", [2],
                             "CHECK_B_CONCURRENT")
    record_a = finish_write(live, pending_a, expect="check")
    record_b = finish_write(live, pending_b, expect="check")
    record_a.pop("receipt", None)
    record_b.pop("receipt", None)

    # An undetermined leg is retried sequentially; the other leg's verdict
    # must still be exactly its own record.
    verdicts = {}
    for pending, record, account, watch_id in (
        (pending_a, record_a, live.owner, 1),
        (pending_b, record_b, live.stranger, 2),
    ):
        if record.get("undetermined"):
            ls.note(f"concurrent check on watch {watch_id} undetermined; "
                    f"retrying sequentially")
            verdicts[watch_id] = check(live, account, watch_id,
                                       f"CHECK_W{watch_id}_RETRY")
    new_ids = list(range(before + 1, read_int(live, "get_verdict_count") + 1))
    assert len(new_ids) == 2, f"expected 2 new verdicts, got {new_ids}"
    for verdict_id in new_ids:
        verdict = read_json(live, "get_verdict_by_id", [verdict_id])
        if verdict["watch_id"] not in verdicts:
            verdicts[verdict["watch_id"]] = verdict
            if ls._RUN is not None:
                ls._RUN.record_verdict(verdict)

    va, vb = verdicts[1], verdicts[2]
    assert va["verdict_id"] != vb["verdict_id"]
    assert_verdict_shape(
        va, watch_id=1, url=PAGE_URL,
        baseline_fingerprint=STATE["watch_a"]["baseline_fingerprint"],
        baseline_revision=1, checked_by=live.owner.address,
    )
    assert_verdict_shape(
        vb, watch_id=2, url=MATERIAL_URL,
        baseline_fingerprint=STATE["watch_b_rev2"]["baseline_fingerprint"],
        baseline_revision=2, checked_by=live.stranger.address,
    )
    assert va["material_change"] is False and va["severity"] == "NONE"
    assert vb["material_change"] is False and vb["severity"] == "NONE"
    # Per-watch indexes contain exactly their own verdicts, in order.
    assert [v["verdict_id"] for v in
            read_json(live, "get_verdicts_for_watch", [1])] == \
        [1, 4, va["verdict_id"]]
    assert [v["verdict_id"] for v in
            read_json(live, "get_verdicts_for_watch", [2])] == \
        [2, 3, vb["verdict_id"]]
    assert read_json(live, "get_latest_verdict", [1]) == va
    assert read_json(live, "get_latest_verdict", [2]) == vb
