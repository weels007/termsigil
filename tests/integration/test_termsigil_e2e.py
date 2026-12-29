"""StudioNet/GLSim end-to-end: deploy + register + check + read by verdict_id.

Fee-aware per the official integration-tests skill: quote fees from the
network and pass distribution/messageAllocations/feeValue through; decide
from estimate["policy"]["enabled"], not the network name. Minimal
transactions: one deploy, one register_watch, one check_watch; reads are
view calls. Every write asserts tx_execution_succeeded - ACCEPTED or
FINALIZED alone is not proof of successful execution.

The check targets a short, stable public page (IANA reserved domains) whose text fits
the contract's 40,000-character evidence cap, with a baseline describing it
as accepted. The exact verdict is the validators' judgment, so assertions
pin the record's shape and internal consistency, not a specific severity.
"""

import json
import time
from pathlib import Path

from gltest import get_contract_factory
from gltest.assertions import tx_execution_succeeded

CONTRACT_PATH = (
    Path(__file__).resolve().parents[2] / "contracts" / "termsigil.py"
)

FEE_KEYS = ("distribution", "messageAllocations", "feeValue")


def _call_retry(fn, attempts=8):
    """Studio read calls can hit transient server-busy; retry reads only."""
    for i in range(attempts):
        try:
            return fn()
        except Exception:
            if i == attempts - 1:
                raise
            time.sleep(15)

BASELINE = (
    "The page states that example.com, example.net, example.org and "
    "example.edu are reserved for documentation and illustrative examples, "
    "are not available for registration or transfer, and that special-use "
    "domain names are documented in RFC 6761. It charges no fees, collects "
    "no personal data for this notice, and has no arbitration clause."
)


def _fees(estimate):
    if not estimate.get("policy", {}).get("enabled"):
        return {}
    return {key: estimate[key] for key in FEE_KEYS if key in estimate}


def _write_fees(gl_client, contract, default_account, function_name, args):
    estimate = gl_client.estimate_transaction_fees_for_write(
        address=contract.address,
        function_name=function_name,
        account=default_account,
        args=args,
    )
    return _fees(estimate)


def test_termsigil_e2e(gl_client, default_account):
    factory = get_contract_factory(contract_file_path=str(CONTRACT_PATH))
    contract = factory.deploy(
        args=[], fees=_fees(gl_client.estimate_transaction_fees())
    )
    assert contract.address
    print("CONTRACT_ADDRESS", contract.address)

    register_args = [
        "IANA reserved domains notice",
        "https://www.iana.org/domains/reserved",
        BASELINE,
        "",
    ]
    receipt = contract.register_watch(args=register_args).transact(
        fees=_write_fees(
            gl_client, contract, default_account, "register_watch", register_args
        )
    )
    assert tx_execution_succeeded(receipt)
    print("TX_REGISTER", receipt.get("hash"))

    watch = json.loads(_call_retry(lambda: contract.get_watch(args=[1]).call()))
    assert watch["url"] == "https://www.iana.org/domains/reserved"
    assert watch["baseline_revision"] == 1
    assert len(watch["baseline_fingerprint"]) == 64

    receipt = contract.check_watch(args=[1]).transact(
        fees=_write_fees(gl_client, contract, default_account, "check_watch", [1])
    )
    assert tx_execution_succeeded(receipt)

    print("TX_CHECK", receipt.get("hash"))
    # Fresh deployment: the first check's returned verdict_id is 1. Correlate
    # by that id, never by "latest".
    assert int(_call_retry(lambda: contract.get_verdict_count(args=[]).call())) == 1
    verdict = json.loads(_call_retry(lambda: contract.get_verdict_by_id(args=[1]).call()))
    assert verdict["verdict_id"] == 1
    assert verdict["watch_id"] == 1
    assert verdict["url"] == "https://www.iana.org/domains/reserved"
    assert verdict["baseline_fingerprint"] == watch["baseline_fingerprint"]
    assert verdict["baseline_revision"] == 1
    assert len(verdict["evidence_fingerprint"]) == 64
    assert verdict["summary_is_advisory"] is True
    assert verdict["severity"] in ("NONE", "LOW", "MEDIUM", "HIGH", "CRITICAL")
    if verdict["material_change"]:
        assert verdict["severity"] != "NONE"
        assert verdict["categories"]
    else:
        assert verdict["severity"] == "NONE"
        assert verdict["categories"] == []

    print("VERDICT", json.dumps(verdict))
    per_watch = json.loads(_call_retry(lambda: contract.get_verdicts_for_watch(args=[1]).call()))
    assert [v["verdict_id"] for v in per_watch] == [1]
