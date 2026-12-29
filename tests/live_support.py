"""Shared helpers for the live StudioNet suites (integration + e2e).

Fee-aware per the official integration-tests skill: quote fees from the
network and pass distribution/messageAllocations/feeValue through; decide
from estimate["policy"]["enabled"], not the network name. Every write
asserts tx_execution_succeeded and the ACCEPTED -> FINALIZED lifecycle;
ACCEPTED or FINALIZED alone is not proof of successful execution.

Signing account: if a dedicated test-wallet key file exists OUTSIDE the
repo (env TERMSIGIL_TEST_WALLET_FILE, else ../.private/test-wallet.json
relative to the repo root, JSON with a "privateKey" field), that funded
StudioNet test wallet signs. The key is never printed or committed.
Otherwise gltest's throwaway default_account signs.
"""

import json
import os
import time
from pathlib import Path

from gltest import get_contract_factory
from gltest.assertions import tx_execution_succeeded
from gltest.utils import extract_contract_address

REPO_ROOT = Path(__file__).resolve().parents[1]
CONTRACT_PATH = REPO_ROOT / "contracts" / "termsigil.py"

PAGE_URL = "https://www.iana.org/domains/reserved"
BASELINE = (
    "The page states that example.com, example.net, example.org and "
    "example.edu are reserved for documentation and illustrative examples, "
    "are not available for registration or transfer, and that special-use "
    "domain names are documented in RFC 6761. It charges no fees, collects "
    "no personal data for this notice, and has no arbitration clause."
)
BASELINE_UPDATED = (
    "Accepted update: example.com, example.net, example.org and "
    "example.edu remain reserved for documentation and illustrative "
    "examples and are not available for registration or transfer; "
    "special-use domain names are documented in RFC 6761. No fees are "
    "charged for this notice, no personal data is collected by it, and "
    "there is no arbitration clause."
)

FEE_KEYS = ("distribution", "messageAllocations", "feeValue")
SEVERITIES = ("NONE", "LOW", "MEDIUM", "HIGH", "CRITICAL")


def load_account(default_account):
    """Dedicated test wallet from outside the repo, else throwaway."""
    key_file = os.environ.get("TERMSIGIL_TEST_WALLET_FILE")
    path = (
        Path(key_file)
        if key_file
        else REPO_ROOT.parent / ".private" / "test-wallet.json"
    )
    if path.is_file():
        from genlayer_py import create_account

        data = json.loads(path.read_text())
        account = create_account(data["privateKey"])
        print("SIGNING_ACCOUNT", account.address, "(dedicated test wallet)")
        return account
    print("SIGNING_ACCOUNT", default_account.address, "(throwaway)")
    return default_account


def call_retry(fn, attempts=8):
    """Studio read calls can hit transient server-busy; retry reads only."""
    for i in range(attempts):
        try:
            return fn()
        except Exception:
            if i == attempts - 1:
                raise
            time.sleep(15)


def _fees(estimate):
    if not estimate.get("policy", {}).get("enabled"):
        return {}
    return {key: estimate[key] for key in FEE_KEYS if key in estimate}


def receipt_status(receipt):
    """Normalize receipt status across SDK receipt shapes."""
    lifecycle = receipt.get("lifecycle")
    if isinstance(lifecycle, dict) and lifecycle.get("state"):
        state = str(lifecycle["state"]).lower()
        if state == "finalized":
            return "FINALIZED"
        if state == "decided":
            return "ACCEPTED"
        return state.upper()
    raw = receipt.get("status_name", receipt.get("status"))
    value = getattr(raw, "value", raw)
    return str(value).upper() if value is not None else "UNKNOWN"


def assert_accepted_then_finalized(gl_client, receipt, label):
    """Write executed, was ACCEPTED (decided), then reaches FINALIZED."""
    assert tx_execution_succeeded(receipt), f"{label} execution failed"
    tx_hash = receipt.get("hash")
    assert tx_hash, f"{label} receipt has no hash"
    first_status = receipt_status(receipt)
    assert first_status in ("ACCEPTED", "FINALIZED"), (
        f"{label} unexpected first status {first_status}"
    )
    finalized = gl_client.wait_for_transaction_receipt(
        transaction_hash=tx_hash,
        wait_until="finalized",
        interval=5000,
        retries=72,
        full_transaction=True,
    )
    final_status = receipt_status(finalized)
    assert final_status == "FINALIZED", f"{label} not finalized: {final_status}"
    assert tx_execution_succeeded(finalized), f"{label} finalized execution failed"
    print(f"TX_{label}", tx_hash, first_status, "->", final_status)
    return finalized


def _send_with_nonce_retry(send, attempts=4):
    """Retry a send that lost a nonce race (NonceTooLow = never accepted,
    so resending cannot double-execute). The dedicated test wallet may be
    shared by parallel test runs."""
    for i in range(attempts):
        try:
            return send()
        except Exception as exc:
            if "NonceTooLow" not in str(exc) or i == attempts - 1:
                raise
            print("NONCE_RACE retry", i + 1)
            time.sleep(10)


def deploy_fresh(gl_client, account):
    """Deploy a fresh Termsigil and wait for finalization."""
    factory = get_contract_factory(contract_file_path=str(CONTRACT_PATH))
    receipt = _send_with_nonce_retry(
        lambda: factory.deploy_contract_tx(
            args=[],
            account=account,
            fees=_fees(gl_client.estimate_transaction_fees()),
        )
    )
    assert_accepted_then_finalized(gl_client, receipt, "DEPLOY")
    address = extract_contract_address(receipt)
    assert address
    print("CONTRACT_ADDRESS", address)
    return factory.build_contract(contract_address=address, account=account)


def write(gl_client, contract, account, method, args, label):
    """Fee-aware write with ACCEPTED -> FINALIZED asserted."""
    def send():
        estimate = gl_client.estimate_transaction_fees_for_write(
            address=contract.address,
            function_name=method,
            account=account,
            args=args,
        )
        return getattr(contract, method)(args=args).transact(
            fees=_fees(estimate)
        )

    receipt = _send_with_nonce_retry(send)
    assert_accepted_then_finalized(gl_client, receipt, label)
    return receipt


def read_json(contract, method, args):
    return json.loads(
        call_retry(lambda: getattr(contract, method)(args=args).call())
    )


def read_int(contract, method, args=None):
    return int(
        call_retry(lambda: getattr(contract, method)(args=args or []).call())
    )


def assert_verdict_shape(verdict, *, verdict_id, watch_id, url,
                         baseline_fingerprint, baseline_revision):
    """Pin the record's shape and internal consistency, not the judgment:
    the exact verdict is the validators' call."""
    assert verdict["verdict_id"] == verdict_id
    assert verdict["watch_id"] == watch_id
    assert verdict["url"] == url
    assert verdict["baseline_fingerprint"] == baseline_fingerprint
    assert verdict["baseline_revision"] == baseline_revision
    assert len(verdict["evidence_fingerprint"]) == 64
    assert verdict["summary_is_advisory"] is True
    assert verdict["severity"] in SEVERITIES
    if verdict["material_change"]:
        assert verdict["severity"] != "NONE"
        assert verdict["categories"]
    else:
        assert verdict["severity"] == "NONE"
        assert verdict["categories"] == []
