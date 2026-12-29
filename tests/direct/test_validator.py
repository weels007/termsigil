"""Validator replay: the validator independently fetches the stored URL and
judges it; consensus binds material_change, exact severity, the exact
category set, and the evidence fingerprint. Summary is advisory."""

import json

from conftest import (
    PAGE_CHANGED,
    PAGE_MATCH,
    VERDICT_MATERIAL,
    VERDICT_NONE,
    mock_check,
    mock_page,
    mock_verdict,
    register,
    sha256_hex,
)


def _leader_check(contract, direct_vm, page=PAGE_MATCH, verdict=VERDICT_NONE):
    watch_id = register(contract)
    mock_check(direct_vm, page=page, verdict=verdict)
    contract.check_watch(watch_id)
    direct_vm.clear_mocks()
    return watch_id


def test_validator_agrees_on_same_evidence(contract, direct_vm):
    _leader_check(contract, direct_vm)
    mock_check(direct_vm)
    assert direct_vm.run_validator() is True


def test_validator_agrees_despite_summary_wording(contract, direct_vm):
    _leader_check(contract, direct_vm)
    other_summary = dict(VERDICT_NONE, summary="No material difference found at all.")
    mock_check(direct_vm, verdict=other_summary)
    assert direct_vm.run_validator() is True


def test_validator_agrees_despite_category_order(contract, direct_vm):
    _leader_check(contract, direct_vm, page=PAGE_CHANGED, verdict=VERDICT_MATERIAL)
    reordered = dict(
        VERDICT_MATERIAL, categories=["data_sharing", "data_retention"]
    )
    mock_check(direct_vm, page=PAGE_CHANGED, verdict=reordered)
    assert direct_vm.run_validator() is True


def test_validator_rejects_different_severity(contract, direct_vm):
    _leader_check(contract, direct_vm, page=PAGE_CHANGED, verdict=VERDICT_MATERIAL)
    mock_check(direct_vm, page=PAGE_CHANGED,
               verdict=dict(VERDICT_MATERIAL, severity="MEDIUM"))
    assert direct_vm.run_validator() is False


def test_validator_rejects_different_category_set(contract, direct_vm):
    _leader_check(contract, direct_vm, page=PAGE_CHANGED, verdict=VERDICT_MATERIAL)
    mock_check(direct_vm, page=PAGE_CHANGED,
               verdict=dict(VERDICT_MATERIAL, categories=["data_sharing"]))
    assert direct_vm.run_validator() is False


def test_validator_rejects_different_material_decision(contract, direct_vm):
    _leader_check(contract, direct_vm)
    mock_check(direct_vm, verdict=VERDICT_MATERIAL)
    assert direct_vm.run_validator() is False


def test_validator_rejects_different_evidence_fingerprint(contract, direct_vm):
    _leader_check(contract, direct_vm)
    # Same verdict, but the validator fetched different page text.
    mock_check(direct_vm, page=PAGE_MATCH + " Extra sentence appended later.")
    assert direct_vm.run_validator() is False


def test_validator_rejects_malformed_leader_result(contract, direct_vm):
    _leader_check(contract, direct_vm)
    mock_check(direct_vm)
    contradictory = {
        "material_change": False,
        "severity": "CRITICAL",
        "summary": "trust me",
        "categories": [],
        "evidence_fingerprint": sha256_hex(PAGE_MATCH),
    }
    assert direct_vm.run_validator(leader_result=contradictory) is False
    bogus_fingerprint = dict(VERDICT_NONE, evidence_fingerprint="not-a-hash")
    assert direct_vm.run_validator(leader_result=bogus_fingerprint) is False
    missing_field = {"material_change": False, "severity": "NONE"}
    assert direct_vm.run_validator(leader_result=missing_field) is False


def _user_error(message):
    # run_validator wraps leader_error as UserError(str(leader_error)), so
    # pass the raw message the leader would have raised with.
    return Exception(message)


def test_leader_transient_validator_transient_agrees(contract, direct_vm):
    _leader_check(contract, direct_vm)
    mock_check(direct_vm, page="")  # validator fetch also fails transiently
    err = _user_error("[TRANSIENT] policy page fetch failed; retry the check")
    assert direct_vm.run_validator(leader_error=err) is True


def test_leader_transient_validator_success_disagrees(contract, direct_vm):
    _leader_check(contract, direct_vm)
    mock_check(direct_vm)
    err = _user_error("[TRANSIENT] policy page fetch failed; retry the check")
    assert direct_vm.run_validator(leader_error=err) is False


def test_leader_external_truncated_validator_same_agrees(contract, direct_vm):
    _leader_check(contract, direct_vm)
    huge = (PAGE_MATCH + " ") * 80
    mock_check(direct_vm, page=huge)
    err = _user_error(
        "[EXTERNAL] fetched policy page exceeds the evidence cap and is "
        "truncated; no verdict"
    )
    assert direct_vm.run_validator(leader_error=err) is True


def test_leader_external_validator_success_disagrees(contract, direct_vm):
    _leader_check(contract, direct_vm)
    mock_check(direct_vm)
    err = _user_error(
        "[EXTERNAL] fetched policy page exceeds the evidence cap and is "
        "truncated; no verdict"
    )
    assert direct_vm.run_validator(leader_error=err) is False


def test_leader_llm_error_always_disagrees(contract, direct_vm):
    _leader_check(contract, direct_vm)
    mock_page(direct_vm)
    mock_verdict(direct_vm, {"bogus": True})  # validator LLM also misbehaves
    err = _user_error("[LLM_ERROR] verdict has missing or extra fields")
    assert direct_vm.run_validator(leader_error=err) is False
