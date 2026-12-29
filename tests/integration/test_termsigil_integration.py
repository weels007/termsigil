"""Integration suite: method-level live StudioNet checks via gltest.

Deploys a FRESH Termsigil (proving the deploy path, not just the canonical
deployment), then exercises each method against real GenVM consensus:
register_watch, check_watch, and the views get_watch_count / get_watch /
get_verdict_by_id / get_latest_verdict / get_verdicts_for_watch, with
read-back by verdict_id and ACCEPTED -> FINALIZED asserted on every write.
Minimal transactions: one deploy, one register, one check; reads are views.

The check targets a short, stable public page (IANA reserved domains)
whose text fits the contract's 40,000-character evidence cap.

Run: gltest tests/integration/ -v -s --network studionet
"""

import json

from live_support import (
    BASELINE,
    PAGE_URL,
    assert_verdict_shape,
    deploy_fresh,
    load_account,
    read_int,
    read_json,
    write,
)


def test_termsigil_integration(gl_client, default_account):
    account = load_account(default_account)
    contract = deploy_fresh(gl_client, account)

    # Fresh deployment: empty registry views.
    assert read_int(contract, "get_watch_count") == 0
    assert read_int(contract, "get_verdict_count") == 0
    assert read_json(contract, "list_watch_ids", []) == []

    register_args = ["IANA reserved domains notice", PAGE_URL, BASELINE, ""]
    write(gl_client, contract, account, "register_watch", register_args,
          "REGISTER")

    assert read_int(contract, "get_watch_count") == 1
    watch = read_json(contract, "get_watch", [1])
    assert watch["id"] == 1
    assert watch["owner"].lower() == account.address.lower()
    assert watch["url"] == PAGE_URL
    assert watch["baseline_revision"] == 1
    assert len(watch["baseline_fingerprint"]) == 64
    assert watch["active"] is True
    assert watch["checks"] == 0
    # No verdict yet: the guard read path says so explicitly.
    assert read_json(contract, "get_latest_verdict", [1])["error"] == (
        "no verdicts yet"
    )

    write(gl_client, contract, account, "check_watch", [1], "CHECK")

    # Fresh deployment: the first check's verdict_id is 1. Correlate by
    # that id, never by "latest".
    assert read_int(contract, "get_verdict_count") == 1
    verdict = read_json(contract, "get_verdict_by_id", [1])
    assert_verdict_shape(
        verdict,
        verdict_id=1,
        watch_id=1,
        url=PAGE_URL,
        baseline_fingerprint=watch["baseline_fingerprint"],
        baseline_revision=1,
    )
    print("VERDICT", json.dumps(verdict))

    # Latest (feed convenience) and per-watch index agree with by-id.
    assert read_json(contract, "get_latest_verdict", [1]) == verdict
    per_watch = read_json(contract, "get_verdicts_for_watch", [1])
    assert [v["verdict_id"] for v in per_watch] == [1]

    watch_after = read_json(contract, "get_watch", [1])
    assert watch_after["checks"] == 1
    assert watch_after["last_severity"] == verdict["severity"]
    assert watch_after["last_material_change"] == verdict["material_change"]
