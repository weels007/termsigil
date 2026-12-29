import json

import pytest

from conftest import (
    BASELINE,
    BASELINE_2,
    PAGE_CHANGED,
    PAGE_MATCH,
    URL,
    URL_2,
    VERDICT_MATERIAL,
    VERDICT_NONE,
    baseline_fingerprint,
    llm_json,
    llm_text,
    mock_check,
    mock_page,
    mock_verdict,
    register,
    sha256_hex,
)


def test_check_no_material_change(contract, direct_vm, direct_alice):
    watch_id = register(contract)
    mock_check(direct_vm)
    result = json.loads(contract.check_watch(watch_id))
    assert result["verdict_id"] == 1
    assert result["watch_id"] == 1
    assert result["material_change"] is False
    assert result["severity"] == "NONE"
    assert result["categories"] == []
    assert result["url"] == URL
    assert result["baseline_fingerprint"] == baseline_fingerprint(BASELINE)
    assert result["baseline_revision"] == 1
    assert result["evidence_fingerprint"] == sha256_hex(PAGE_MATCH)
    assert result["summary_is_advisory"] is True
    # Correlated read by returned verdict_id returns the same record.
    assert json.loads(contract.get_verdict_by_id(result["verdict_id"])) == result
    watch = json.loads(contract.get_watch(watch_id))
    assert watch["checks"] == 1
    assert watch["last_severity"] == "NONE"
    assert int(contract.get_verdict_count()) == 1


def test_check_material_change(contract, direct_vm, direct_bob):
    watch_id = register(contract)
    mock_check(direct_vm, page=PAGE_CHANGED, verdict=VERDICT_MATERIAL)
    # Anyone may trigger a check; the caller is recorded.
    with direct_vm.prank(direct_bob):
        result = json.loads(contract.check_watch(watch_id))
    assert result["material_change"] is True
    assert result["severity"] == "HIGH"
    assert result["categories"] == ["data_retention", "data_sharing"]
    assert result["evidence_fingerprint"] == sha256_hex(PAGE_CHANGED)
    assert json.loads(contract.get_latest_verdict(watch_id))["verdict_id"] == 1


def test_verdicts_indexed_per_watch_no_cross_selection(contract, direct_vm):
    first = register(contract)
    second = register(contract, name="Terms", url=URL_2, baseline=BASELINE_2)
    mock_check(direct_vm)  # privacy page, NONE
    r1 = json.loads(contract.check_watch(first))
    direct_vm.clear_mocks()
    mock_check(direct_vm, page=PAGE_CHANGED, verdict=VERDICT_MATERIAL,
               url_pattern=r".*example\.com/terms.*")
    r2 = json.loads(contract.check_watch(second))
    direct_vm.clear_mocks()
    mock_check(direct_vm)
    r3 = json.loads(contract.check_watch(first))

    assert (r1["verdict_id"], r2["verdict_id"], r3["verdict_id"]) == (1, 2, 3)
    first_verdicts = json.loads(contract.get_verdicts_for_watch(first))
    second_verdicts = json.loads(contract.get_verdicts_for_watch(second))
    assert [v["verdict_id"] for v in first_verdicts] == [1, 3]
    assert [v["verdict_id"] for v in second_verdicts] == [2]
    assert all(v["watch_id"] == 1 and v["url"] == URL for v in first_verdicts)
    assert second_verdicts[0]["url"] == URL_2
    # Wrong-record receipt guard: verdict 1 is still verdict 1 after later
    # checks on other watches; correlation is by returned id, not latest.
    assert json.loads(contract.get_verdict_by_id(1)) == r1
    assert json.loads(contract.get_verdict_by_id(2)) == r2
    assert [v["verdict_id"] for v in json.loads(contract.get_all_verdicts())] == [1, 2, 3]
    ranged = json.loads(contract.get_verdicts_for_watch_range(first, 1, 1))
    assert [v["verdict_id"] for v in ranged] == [3]
    assert [v["verdict_id"] for v in json.loads(contract.get_verdicts_range(1, 2))] == [2, 3]


def test_check_after_baseline_update_uses_new_revision(contract, direct_vm):
    watch_id = register(contract)
    mock_check(direct_vm)
    first = json.loads(contract.check_watch(watch_id))
    contract.update_baseline(watch_id, BASELINE_2, "")
    direct_vm.clear_mocks()
    mock_check(direct_vm, page=PAGE_CHANGED, verdict=VERDICT_NONE)
    second = json.loads(contract.check_watch(watch_id))
    assert first["baseline_revision"] == 1
    assert second["baseline_revision"] == 2
    assert second["baseline_fingerprint"] == baseline_fingerprint(BASELINE_2)
    # History preserved: the first verdict still cites revision 1.
    assert json.loads(contract.get_verdict_by_id(1))["baseline_revision"] == 1
    assert len(json.loads(contract.get_verdicts_for_watch(watch_id))) == 2


@pytest.mark.parametrize(
    "bad_verdict",
    [
        # Contradictory: not material but severity set.
        {"material_change": False, "severity": "HIGH", "summary": "x", "categories": []},
        # Contradictory: not material but categories set.
        {"material_change": False, "severity": "NONE", "summary": "x",
         "categories": ["data_sharing"]},
        # Contradictory: material but severity NONE.
        {"material_change": True, "severity": "NONE", "summary": "x",
         "categories": ["data_sharing"]},
        # Contradictory: material but no categories.
        {"material_change": True, "severity": "LOW", "summary": "x", "categories": []},
        # Off-enum severity / category.
        {"material_change": True, "severity": "SEVERE", "summary": "x",
         "categories": ["data_sharing"]},
        {"material_change": True, "severity": "high", "summary": "x",
         "categories": ["data_sharing"]},
        {"material_change": True, "severity": "HIGH", "summary": "x",
         "categories": ["vibes"]},
        # Missing / extra fields.
        {"material_change": False, "severity": "NONE", "summary": "x"},
        {"material_change": False, "severity": "NONE", "summary": "x",
         "categories": [], "confidence": 0.9},
        # Wrong types, no coercion.
        {"material_change": "false", "severity": "NONE", "summary": "x", "categories": []},
        {"material_change": 0, "severity": "NONE", "summary": "x", "categories": []},
        {"material_change": False, "severity": "NONE", "summary": "", "categories": []},
        {"material_change": False, "severity": "NONE", "summary": "x" * 601,
         "categories": []},
        {"material_change": True, "severity": "HIGH", "summary": "x",
         "categories": ["data_sharing", "data_sharing"]},
        {"material_change": True, "severity": "HIGH", "summary": "x",
         "categories": "data_sharing"},
    ],
)
def test_malformed_or_contradictory_llm_rejected(contract, direct_vm, bad_verdict):
    watch_id = register(contract)
    mock_page(direct_vm)
    mock_verdict(direct_vm, bad_verdict)
    with direct_vm.expect_revert("[LLM_ERROR]"):
        contract.check_watch(watch_id)
    assert int(contract.get_verdict_count()) == 0
    assert json.loads(contract.get_watch(watch_id))["checks"] == 0


def test_non_object_llm_answer_rejected(contract, direct_vm):
    watch_id = register(contract)
    mock_page(direct_vm)
    direct_vm.mock_llm(r".*Termsigil.*", llm_text("I cannot decide."))
    with direct_vm.expect_revert("[LLM_ERROR]"):
        contract.check_watch(watch_id)
    assert int(contract.get_verdict_count()) == 0


def test_fetch_failures_leave_state_unchanged_then_retry_succeeds(contract, direct_vm):
    watch_id = register(contract)
    # Empty page.
    mock_check(direct_vm, page="")
    with direct_vm.expect_revert("[TRANSIENT]"):
        contract.check_watch(watch_id)
    # Short page.
    direct_vm.clear_mocks()
    mock_check(direct_vm, page="Privacy policy. Short.")
    with direct_vm.expect_revert("[TRANSIENT]"):
        contract.check_watch(watch_id)
    # HTML-only page renders to nothing.
    direct_vm.clear_mocks()
    mock_check(direct_vm, page="<html><head><title>x</title></head>"
                               "<body><div class='a'></div></body></html>" * 10)
    with direct_vm.expect_revert("[TRANSIENT]"):
        contract.check_watch(watch_id)
    # State untouched by every failure.
    assert int(contract.get_verdict_count()) == 0
    watch = json.loads(contract.get_watch(watch_id))
    assert watch["checks"] == 0
    assert watch["last_severity"] == "NONE"
    # Undetermined-then-retry: a later good check succeeds with verdict_id 1.
    direct_vm.clear_mocks()
    mock_check(direct_vm)
    result = json.loads(contract.check_watch(watch_id))
    assert result["verdict_id"] == 1
    assert int(contract.get_verdict_count()) == 1


def test_truncated_page_cannot_yield_verdict(contract, direct_vm):
    watch_id = register(contract)
    huge = (PAGE_MATCH + " ") * 80  # well over the 40,000-char evidence cap
    assert len(" ".join(huge.split())) > 40000
    mock_check(direct_vm, page=huge)
    with direct_vm.expect_revert("[EXTERNAL]"):
        contract.check_watch(watch_id)
    assert int(contract.get_verdict_count()) == 0
    assert json.loads(contract.get_watch(watch_id))["checks"] == 0


def test_page_at_cap_boundary(contract, direct_vm):
    watch_id = register(contract)
    base = " ".join(PAGE_MATCH.split())
    filler = " filler"
    page = base
    while len(page) + len(filler) <= 40000:
        page += filler
    assert len(page) <= 40000
    mock_check(direct_vm, page=page)
    result = json.loads(contract.check_watch(watch_id))
    assert result["evidence_fingerprint"] == sha256_hex(page)
