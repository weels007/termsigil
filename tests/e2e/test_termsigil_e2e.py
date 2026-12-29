"""E2E suite: the full Termsigil user journey, live on StudioNet.

Deploy fresh -> register a watch on a real policy page (IANA reserved
domains) -> check -> verdict FINALIZED -> guard read path
(get_latest_verdict + get_verdict_by_id, as the frontend Guard Check
does) -> owner accepts updated terms via update_baseline (prior baseline
archived as a revision) -> re-check -> second verdict read by ID, with
the first verdict's history untouched. Every write asserts execution
success and the ACCEPTED -> FINALIZED lifecycle.

Signing: the dedicated funded StudioNet test wallet when its key file is
present outside the repo (see tests/live_support.py), else a throwaway
gltest account. Minimal transactions: deploy + register + check +
update_baseline + check.

Run: gltest tests/e2e/ -v -s --network studionet
"""

import json

from live_support import (
    BASELINE,
    BASELINE_UPDATED,
    PAGE_URL,
    assert_verdict_shape,
    deploy_fresh,
    load_account,
    read_int,
    read_json,
    write,
)


def test_termsigil_user_journey(gl_client, default_account):
    account = load_account(default_account)
    contract = deploy_fresh(gl_client, account)

    # 1. Register the watch with the baseline the user accepted.
    write(
        gl_client, contract, account, "register_watch",
        ["IANA reserved domains notice", PAGE_URL, BASELINE, ""],
        "REGISTER",
    )
    watch = read_json(contract, "get_watch", [1])
    assert watch["baseline_revision"] == 1
    fingerprint_v1 = watch["baseline_fingerprint"]

    # Guard Check before any check: explicitly no verdict yet.
    assert read_json(contract, "get_latest_verdict", [1])["error"] == (
        "no verdicts yet"
    )

    # 2. Check: validators fetch the live page and judge material change.
    write(gl_client, contract, account, "check_watch", [1], "CHECK_1")
    verdict_1 = read_json(contract, "get_verdict_by_id", [1])
    assert_verdict_shape(
        verdict_1,
        verdict_id=1,
        watch_id=1,
        url=PAGE_URL,
        baseline_fingerprint=fingerprint_v1,
        baseline_revision=1,
    )
    print("VERDICT_1", json.dumps(verdict_1))

    # 3. Guard read path, exactly as the frontend does it: latest verdict
    # for the watch, correlated with the by-ID record.
    latest = read_json(contract, "get_latest_verdict", [1])
    assert latest == verdict_1

    # 4. Owner accepts the current terms as the new baseline; the prior
    # baseline is archived, never rewritten.
    write(
        gl_client, contract, account, "update_baseline",
        [1, BASELINE_UPDATED, ""],
        "UPDATE_BASELINE",
    )
    watch = read_json(contract, "get_watch", [1])
    assert watch["baseline_revision"] == 2
    fingerprint_v2 = watch["baseline_fingerprint"]
    assert fingerprint_v2 != fingerprint_v1

    revisions = read_json(contract, "get_baseline_revisions", [1])
    assert len(revisions) == 2
    assert revisions[0]["revision"] == 1
    assert revisions[0]["current"] is False
    assert revisions[0]["baseline_fingerprint"] == fingerprint_v1
    assert revisions[1]["revision"] == 2
    assert revisions[1]["current"] is True
    assert revisions[1]["baseline_fingerprint"] == fingerprint_v2

    # 5. Re-check against the new baseline; second verdict by ID.
    write(gl_client, contract, account, "check_watch", [1], "CHECK_2")
    assert read_int(contract, "get_verdict_count") == 2
    verdict_2 = read_json(contract, "get_verdict_by_id", [2])
    assert_verdict_shape(
        verdict_2,
        verdict_id=2,
        watch_id=1,
        url=PAGE_URL,
        baseline_fingerprint=fingerprint_v2,
        baseline_revision=2,
    )
    print("VERDICT_2", json.dumps(verdict_2))

    # History preserved and correlation exact: verdict 1 still cites
    # revision 1, latest is verdict 2, per-watch index is chronological.
    assert read_json(contract, "get_verdict_by_id", [1]) == verdict_1
    assert read_json(contract, "get_latest_verdict", [1]) == verdict_2
    per_watch = read_json(contract, "get_verdicts_for_watch", [1])
    assert [v["verdict_id"] for v in per_watch] == [1, 2]

    watch = read_json(contract, "get_watch", [1])
    assert watch["checks"] == 2
    assert watch["baseline_revision"] == 2
