"""E2E suite: numbered live guard scenarios on StudioNet.

One fresh deployment, two real wallets (owner + stranger). Where the
integration suite proves the judgment paths, this suite proves the
deterministic guard paths around the judgment -- every refusal is a real
transaction the committee agrees rolled back, with state verified unchanged
afterwards, not a direct-mode simulation:

  test_01 deploy + register 3 watches across 2 owners
  test_02 duplicate registration refused on-chain, state unchanged
  test_03 invalid URL (private IP literal) refused on-chain
  test_04 invalid URL (embedded credentials) refused on-chain
  test_05 invalid URL (fragment) refused on-chain
  test_06 non-owner baseline update refused on-chain
  test_07 non-owner pause refused on-chain
  test_08 owner pauses -> check on paused watch refused on-chain
  test_09 owner resumes -> check works, NONE verdict read by ID
  test_10 unknown watch/verdict IDs: views return explicit errors,
          writes refused on-chain
  test_11 short baseline refused on-chain
  test_12 empty watch name refused on-chain
  test_13 registry pagination + counts + views agree with the ledger

Every write asserts ACCEPTED -> FINALIZED; refusals assert execution
failure with the contract's [EXPECTED] reason.

Run: gltest tests/e2e/ -v -s --network studionet
  or: pytest tests/e2e/ -v -s
"""

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import live_support as ls  # noqa: E402
from live_support import (  # noqa: E402
    BASELINE,
    BASELINE_UPDATED,
    PAGE_URL,
    Live,
    assert_verdict_shape,
    check,
    deploy_fresh,
    read_int,
    read_json,
    scenario,
    write,
)

STATE = {}
RFC_URL = "https://www.rfc-editor.org/rfc/rfc2119.txt"
RFC_BASELINE = (
    "The document defines the key words MUST, MUST NOT, REQUIRED, SHALL, "
    "SHALL NOT, SHOULD, SHOULD NOT, RECOMMENDED, MAY and OPTIONAL for use "
    "in RFCs, with the interpretations described in the document itself."
)
EXAMPLE_URL = "https://www.example.com/"
EXAMPLE_BASELINE = (
    "The page states that the domain is for use in illustrative examples "
    "in documents, that it may be used without prior coordination, and "
    "that it is not available for registration."
)


@pytest.fixture(scope="module")
def live():
    ctx = Live("e2e")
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


def _counts(live):
    return (read_int(live, "get_watch_count"),
            read_int(live, "get_verdict_count"))


def test_01_deploy_register_three_watches_two_owners(live):
    deploy_fresh(live)
    write(live, live.owner, "register_watch",
          ["IANA reserved domains notice", PAGE_URL, BASELINE, ""],
          "REGISTER_A")
    write(live, live.owner, "register_watch",
          ["RFC 2119 key words", RFC_URL, RFC_BASELINE, ""], "REGISTER_C")
    write(live, live.stranger, "register_watch",
          ["Example domain notice", EXAMPLE_URL, EXAMPLE_BASELINE, ""],
          "REGISTER_D_STRANGER")
    assert _counts(live) == (3, 0)
    assert read_json(live, "list_watch_ids", []) == [1, 2, 3]
    owners = [read_json(live, "get_watch", [i])["owner"].lower()
              for i in (1, 2, 3)]
    assert owners == [live.owner.address.lower(),
                      live.owner.address.lower(),
                      live.stranger.address.lower()]
    STATE["watch_a"] = read_json(live, "get_watch", [1])


def test_02_duplicate_registration_refused(live):
    before = _counts(live)
    write(live, live.owner, "register_watch",
          ["IANA reserved domains notice", PAGE_URL, BASELINE, ""],
          "REGISTER_DUPLICATE", expect="refused", reason_contains="duplicate")
    assert _counts(live) == before
    assert read_json(live, "list_watch_ids", []) == [1, 2, 3]


def test_03_invalid_url_private_ip_refused(live):
    before = _counts(live)
    write(live, live.owner, "register_watch",
          ["Private IP policy", "https://192.168.1.10/privacy",
           BASELINE, ""],
          "REGISTER_PRIVATE_IP", expect="refused",
          reason_contains="url host is not allowed")
    assert _counts(live) == before


def test_04_invalid_url_credentials_refused(live):
    before = _counts(live)
    write(live, live.owner, "register_watch",
          ["Credential URL policy", "https://user:secret@example.com/privacy",
           BASELINE, ""],
          "REGISTER_CREDENTIALS", expect="refused",
          reason_contains="credentials")
    assert _counts(live) == before


def test_05_invalid_url_fragment_refused(live):
    before = _counts(live)
    write(live, live.stranger, "register_watch",
          ["Fragment URL policy", "https://example.com/privacy#section",
           BASELINE, ""],
          "REGISTER_FRAGMENT", expect="refused",
          reason_contains="fragment")
    assert _counts(live) == before


def test_06_non_owner_update_baseline_refused(live):
    before = read_json(live, "get_watch", [1])
    write(live, live.stranger, "update_baseline",
          [1, BASELINE_UPDATED, ""], "UPDATE_BY_STRANGER",
          expect="refused", reason_contains="only the watch owner")
    after = read_json(live, "get_watch", [1])
    assert after == before
    assert len(read_json(live, "get_baseline_revisions", [1])) == 1


def test_07_non_owner_pause_refused(live):
    write(live, live.stranger, "set_active", [1, False],
          "PAUSE_BY_STRANGER", expect="refused",
          reason_contains="only the watch owner")
    assert read_json(live, "get_watch", [1])["active"] is True
    # And the owner cannot pause the stranger's watch either.
    write(live, live.owner, "set_active", [3, False],
          "PAUSE_STRANGERS_WATCH", expect="refused",
          reason_contains="only the watch owner")
    assert read_json(live, "get_watch", [3])["active"] is True


def test_08_owner_pause_then_check_refused(live):
    write(live, live.owner, "set_active", [1, False], "PAUSE_A")
    assert read_json(live, "get_watch", [1])["active"] is False
    before = _counts(live)
    write(live, live.owner, "check_watch", [1], "CHECK_PAUSED",
          expect="refused", reason_contains="watch is paused")
    assert _counts(live) == before
    assert read_json(live, "get_latest_verdict", [1])["error"] == \
        "no verdicts yet"


def test_09_resume_then_check_none(live):
    write(live, live.owner, "set_active", [1, True], "RESUME_A")
    assert read_json(live, "get_watch", [1])["active"] is True
    verdict = check(live, live.owner, 1, "CHECK_A_AFTER_RESUME")
    assert_verdict_shape(
        verdict, watch_id=1, url=PAGE_URL,
        baseline_fingerprint=STATE["watch_a"]["baseline_fingerprint"],
        baseline_revision=1, checked_by=live.owner.address,
    )
    assert verdict["material_change"] is False
    assert verdict["severity"] == "NONE"
    STATE["verdict_a"] = verdict
    assert read_json(live, "get_latest_verdict", [1]) == verdict


def test_10_unknown_ids_views_error_writes_refused(live):
    # Views answer unknown IDs with explicit error records (never a
    # fabricated record, never another watch's data).
    assert read_json(live, "get_watch", [999])["error"] == "watch not found"
    assert read_json(live, "get_verdict_by_id", [999])["error"] == \
        "verdict not found"
    assert read_json(live, "get_latest_verdict", [999])["error"] == \
        "watch not found"
    assert read_json(live, "get_verdicts_for_watch", [999])["error"] == \
        "watch not found"
    assert read_json(live, "get_baseline_revisions", [999])["error"] == \
        "watch not found"
    # Writes against unknown IDs are refused on-chain.
    before = _counts(live)
    write(live, live.owner, "check_watch", [999], "CHECK_UNKNOWN",
          expect="refused", reason_contains="watch not found")
    write(live, live.owner, "update_baseline", [999, BASELINE_UPDATED, ""],
          "UPDATE_UNKNOWN", expect="refused",
          reason_contains="watch not found")
    write(live, live.owner, "set_active", [999, False], "PAUSE_UNKNOWN",
          expect="refused", reason_contains="watch not found")
    assert _counts(live) == before


def test_11_short_baseline_refused(live):
    before = _counts(live)
    write(live, live.owner, "register_watch",
          ["Short baseline policy", "https://example.org/terms",
           "Too short.", ""],
          "REGISTER_SHORT_BASELINE", expect="refused",
          reason_contains="baseline_summary")
    assert _counts(live) == before


def test_12_empty_name_refused(live):
    before = _counts(live)
    write(live, live.stranger, "register_watch",
          ["   ", "https://example.net/terms", BASELINE, ""],
          "REGISTER_EMPTY_NAME", expect="refused",
          reason_contains="name is required")
    assert _counts(live) == before


def test_13_registry_pagination_counts_views_agree(live):
    assert _counts(live) == (3, 1)
    all_watches = read_json(live, "get_all_watches", [])
    assert [w["id"] for w in all_watches] == [1, 2, 3]
    assert {w["owner"].lower() for w in all_watches} == {
        live.owner.address.lower(), live.stranger.address.lower()
    }
    assert read_json(live, "get_watches_range", [0, 2]) == all_watches[:2]
    assert read_json(live, "get_watches_range", [2, 2]) == all_watches[2:]
    assert read_json(live, "get_watches_range", [3, 10]) == []
    assert read_json(live, "get_watches_range", [0, 50]) == all_watches
    for watch in all_watches:
        assert read_json(live, "get_watch", [watch["id"]]) == watch

    all_verdicts = read_json(live, "get_all_verdicts", [])
    assert all_verdicts == [STATE["verdict_a"]]
    assert read_json(live, "get_verdicts_range", [0, 50]) == all_verdicts
    assert read_json(live, "get_verdicts_for_watch", [1]) == all_verdicts
    assert read_json(live, "get_verdicts_for_watch_range", [1, 0, 1]) == \
        all_verdicts
    assert read_json(live, "get_verdicts_for_watch", [2]) == []
    assert read_json(live, "get_latest_verdict", [2])["error"] == \
        "no verdicts yet"
    watch_a = read_json(live, "get_watch", [1])
    assert watch_a["checks"] == 1
    assert watch_a["active"] is True
    assert watch_a["last_severity"] == "NONE"
