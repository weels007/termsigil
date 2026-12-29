"""Shared direct-mode fixtures/helpers for tests/direct/ and
tests/adversarial/ (both suites run standalone against this conftest).
Live suites use tests/live_support.py instead."""

import hashlib
import json
import os

import pytest

# Reproducible GenVM bundle for direct mode (official direct-tests skill).
os.environ.setdefault("GENVM_VERSION", "v0.6.0-rc14")

CONTRACT = "contracts/termsigil.py"

BASELINE = (
    "No sale or sharing of personal data for advertising. Account data is "
    "erased within 30 days of deletion. No arbitration clause. Fees are "
    "fixed for the subscription term. EU governing law."
)
BASELINE_2 = (
    "Usage data may be shared with advertising partners. Account data is "
    "retained for 24 months after deletion. Binding arbitration applies. "
    "Fees may change with 14 days notice. US governing law."
)
URL = "https://example.com/privacy"
URL_2 = "https://example.com/terms"

PAGE_MATCH = (
    "Privacy Policy. We do not sell or share personal data for advertising. "
    "When you delete your account, your account data is erased within 30 days. "
    "Disputes are resolved by the courts; there is no arbitration clause. "
    "Subscription fees are fixed for the subscription term. This policy is "
    "governed by the law of the European Union. Contact our privacy team with "
    "any questions about access, deletion, or portability of your data. "
) * 2

PAGE_CHANGED = (
    "Privacy Policy. We now share usage and contact data with advertising "
    "partners for targeted advertising. When you delete your account, your "
    "data is retained for 24 months for product improvement. All disputes "
    "must be resolved by binding arbitration and you waive class actions. "
    "Subscription fees may change with 14 days notice. This policy is "
    "governed by the law of the United States. Contact our privacy team. "
) * 2

VERDICT_NONE = {
    "material_change": False,
    "severity": "NONE",
    "summary": "The live policy still matches the baseline.",
    "categories": [],
}
VERDICT_MATERIAL = {
    "material_change": True,
    "severity": "HIGH",
    "summary": "Data is now shared with advertising partners and retention "
    "extended to 24 months, contrary to the baseline.",
    "categories": ["data_retention", "data_sharing"],
}


def llm_json(obj) -> str:
    """Double-wrapped mock string per the direct-tests skill: genlayer-test
    json.loads()es string mocks once, the SDK parses JSON itself."""
    return json.dumps(json.dumps(obj))


def llm_text(text: str) -> str:
    return json.dumps(text)


def sha256_hex(text: str) -> str:
    return hashlib.sha256(" ".join(text.split()).encode("utf-8")).hexdigest()


def baseline_fingerprint(summary: str, baseline_hash: str = "") -> str:
    payload = " ".join(summary.split()) + "\n" + " ".join(baseline_hash.split())
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


@pytest.fixture()
def contract(direct_vm, direct_deploy, direct_alice):
    deployed = direct_deploy(CONTRACT)
    direct_vm.sender = direct_alice
    return deployed


def register(contract, name="Example Privacy", url=URL, baseline=BASELINE, baseline_hash=""):
    return contract.register_watch(name, url, baseline, baseline_hash)


def mock_page(direct_vm, page=PAGE_MATCH, url_pattern=r".*example\.com/privacy.*"):
    direct_vm.mock_web(url_pattern, {"status": 200, "body": page})


def mock_verdict(direct_vm, verdict=VERDICT_NONE):
    direct_vm.mock_llm(r".*Termsigil.*", llm_json(verdict))


def mock_check(direct_vm, page=PAGE_MATCH, verdict=VERDICT_NONE,
               url_pattern=r".*example\.com/privacy.*"):
    mock_page(direct_vm, page, url_pattern)
    mock_verdict(direct_vm, verdict)
