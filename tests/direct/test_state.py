import json

import pytest

from conftest import (
    BASELINE,
    BASELINE_2,
    URL,
    URL_2,
    baseline_fingerprint,
    register,
)


def test_register_commits_baseline_fingerprint(contract, direct_alice):
    watch_id = register(contract, baseline_hash="abc123")
    assert int(watch_id) == 1
    watch = json.loads(contract.get_watch(watch_id))
    assert watch["id"] == 1
    assert watch["url"] == URL
    assert watch["baseline_fingerprint"] == baseline_fingerprint(BASELINE, "abc123")
    assert watch["baseline_revision"] == 1
    assert watch["active"] is True
    assert watch["checks"] == 0
    assert watch["last_severity"] == "NONE"
    assert int(contract.get_watch_count()) == 1
    assert int(contract.get_verdict_count()) == 0
    assert json.loads(contract.list_watch_ids()) == [1]


def test_register_validation_boundaries(contract, direct_vm):
    with direct_vm.expect_revert("[EXPECTED] name is required"):
        register(contract, name="   ")
    with direct_vm.expect_revert("[EXPECTED] name is too long"):
        register(contract, name="x" * 121)
    with direct_vm.expect_revert("baseline_summary must describe"):
        register(contract, baseline="too short")
    with direct_vm.expect_revert("[EXPECTED] baseline_summary is too long"):
        register(contract, baseline="word " * 900)
    with direct_vm.expect_revert("[EXPECTED] baseline_hash is too long"):
        register(contract, baseline_hash="h" * 129)
    # Boundary values that must pass.
    register(contract, name="x" * 120, baseline="a" * 40)
    assert int(contract.get_watch_count()) == 1


@pytest.mark.parametrize(
    "bad_url",
    [
        "ftp://example.com/privacy",
        "example.com/privacy",
        "https://user:pass@example.com/privacy",
        "https://user@example.com/privacy",
        "https://localhost/privacy",
        "https://foo.localhost/privacy",
        "https://127.0.0.1/privacy",
        "https://10.0.0.5/privacy",
        "https://192.168.1.1/privacy",
        "https://172.16.0.9/privacy",
        "https://169.254.1.1/privacy",
        "https://[::1]/privacy",
        "https://example.com/privacy#section",
        "https://example .com/privacy",
        "https://example.com/pri vacy",
        "https://example.com/\x01privacy",
        "https://intranet/privacy",
        "https://example.com./privacy",
        "https://0x7f000001/privacy",
        "https://2130706433/privacy",
        "https://0177.0.0.1/privacy",
        "https://example.123/privacy",
        "https://exam_ple.com/privacy",
        "https://example.com:99999/privacy",
        "https:\\\\example.com\\privacy",
        "",
    ],
)
def test_url_tricks_rejected(contract, direct_vm, bad_url):
    with direct_vm.expect_revert("[EXPECTED]"):
        register(contract, url=bad_url)
    assert int(contract.get_watch_count()) == 0


def test_public_ip_and_port_urls_allowed(contract):
    register(contract, url="https://93.184.216.34/privacy")
    register(contract, name="Port", url="https://example.com:8443/terms",
             baseline=BASELINE_2)
    assert int(contract.get_watch_count()) == 2


def test_duplicate_registration_reverts(contract, direct_vm, direct_bob):
    register(contract)
    with direct_vm.expect_revert("[EXPECTED] duplicate watch"):
        register(contract, name="Same again")
    # Different owner, same URL and baseline: allowed.
    with direct_vm.prank(direct_bob):
        register(contract, name="Bob's copy")
    # Same owner and URL, different baseline: allowed.
    register(contract, name="Other baseline", baseline=BASELINE_2)
    assert int(contract.get_watch_count()) == 3


def test_update_baseline_archives_prior_and_preserves_history(contract, direct_vm):
    watch_id = register(contract)
    new_revision = contract.update_baseline(watch_id, BASELINE_2, "hash2")
    assert int(new_revision) == 2
    watch = json.loads(contract.get_watch(watch_id))
    assert watch["baseline_revision"] == 2
    assert watch["baseline_fingerprint"] == baseline_fingerprint(BASELINE_2, "hash2")
    revisions = json.loads(contract.get_baseline_revisions(watch_id))
    assert len(revisions) == 2
    assert revisions[0]["revision"] == 1
    assert revisions[0]["current"] is False
    assert revisions[0]["baseline_summary"] == " ".join(BASELINE.split())
    assert revisions[0]["baseline_fingerprint"] == baseline_fingerprint(BASELINE)
    assert revisions[1]["revision"] == 2
    assert revisions[1]["current"] is True
    # Identical re-update is rejected deterministically.
    with direct_vm.expect_revert("identical to the current baseline"):
        contract.update_baseline(watch_id, BASELINE_2, "hash2")
    # The freed old baseline can be registered again as its own watch.
    register(contract, name="Old baseline again")
    assert int(contract.get_watch_count()) == 2


def test_unauthorized_mutation_reverts(contract, direct_vm, direct_bob):
    watch_id = register(contract)
    with direct_vm.prank(direct_bob):
        with direct_vm.expect_revert("only the watch owner can update"):
            contract.update_baseline(watch_id, BASELINE_2, "")
        with direct_vm.expect_revert("only the watch owner can pause"):
            contract.set_active(watch_id, False)
    watch = json.loads(contract.get_watch(watch_id))
    assert watch["baseline_fingerprint"] == baseline_fingerprint(BASELINE)
    assert watch["active"] is True


def test_no_poisoning_another_watch(contract, direct_vm, direct_bob):
    alice_watch = register(contract)
    with direct_vm.prank(direct_bob):
        bob_watch = register(contract, name="Bob", url=URL_2, baseline=BASELINE_2)
        with direct_vm.expect_revert("only the watch owner"):
            contract.update_baseline(alice_watch, BASELINE_2, "")
    assert json.loads(contract.get_watch(alice_watch))["baseline_revision"] == 1
    assert json.loads(contract.get_watch(bob_watch))["baseline_revision"] == 1


def test_pause_resume_and_nonexistent(contract, direct_vm):
    watch_id = register(contract)
    contract.set_active(watch_id, False)
    assert json.loads(contract.get_watch(watch_id))["active"] is False
    with direct_vm.expect_revert("[EXPECTED] watch is paused"):
        contract.check_watch(watch_id)
    contract.set_active(watch_id, True)
    with direct_vm.expect_revert("[EXPECTED] watch not found"):
        contract.check_watch(999)
    with direct_vm.expect_revert("[EXPECTED] watch not found"):
        contract.update_baseline(999, BASELINE_2, "")
    with direct_vm.expect_revert("[EXPECTED] watch not found"):
        contract.set_active(999, False)


def test_views_for_missing_records(contract):
    assert json.loads(contract.get_watch(42))["error"] == "watch not found"
    assert json.loads(contract.get_verdict_by_id(1))["error"] == "verdict not found"
    assert json.loads(contract.get_verdict_by_id(0))["error"] == "verdict not found"
    watch_id = register(contract)
    assert json.loads(contract.get_latest_verdict(watch_id))["error"] == "no verdicts yet"
    assert json.loads(contract.get_verdicts_for_watch(watch_id)) == []
    assert json.loads(contract.get_verdicts_for_watch(42))["error"] == "watch not found"
    assert json.loads(contract.get_baseline_revisions(42))["error"] == "watch not found"


def test_aggregate_views_cover_all_watches(contract):
    for i in range(5):
        register(contract, name=f"W{i}", url=f"https://example.com/p{i}",
                 baseline=BASELINE + f" Variant {i}.")
    all_watches = json.loads(contract.get_all_watches())
    assert [w["id"] for w in all_watches] == [1, 2, 3, 4, 5]
    page = json.loads(contract.get_watches_range(2, 2))
    assert [w["id"] for w in page] == [3, 4]
    assert json.loads(contract.get_watches_range(10, 5)) == []
