#!/usr/bin/env python3
from __future__ import annotations

import hashlib
import importlib.util
import json
import copy
import shutil
import sys
import tempfile
from pathlib import Path


SOURCE_ROOT = Path(__file__).resolve().parents[1]
RUNNER_PATH = SOURCE_ROOT / "proof_runner.py"
runner_bytes = RUNNER_PATH.read_bytes()
if b"result-identity" in runner_bytes or b"STAFF-RESULT/v1" in runner_bytes:
    raise SystemExit("runner retains prohibited staff-result route")

# Expose sibling modules only while importing the runner, then restore the
# caller's path before any test runs.
original_sys_path = list(sys.path)
try:
    sys.path.insert(0, str(SOURCE_ROOT))
    spec = importlib.util.spec_from_file_location("a2_p3_runner_contract", RUNNER_PATH)
    if spec is None or spec.loader is None:
        raise SystemExit("runner import specification unavailable")
    runner = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(runner)
finally:
    sys.path[:] = original_sys_path
if sys.path != original_sys_path:
    raise SystemExit("sys.path was not restored")


def canonical(value: object) -> bytes:
    return json.dumps(value, ensure_ascii=True, allow_nan=False, sort_keys=True,
                      separators=(",", ":")).encode("ascii")


def identity(path: Path) -> dict[str, object]:
    payload = path.read_bytes()
    return {"path": path.relative_to(runner.ROOT).as_posix(), "bytes": len(payload),
            "sha256": hashlib.sha256(payload).hexdigest()}


def write(path: Path, payload: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(payload)


def expect_rejection(label: str, dispatch_path: Path, dispatch_sha256: str,
                     candidate_path: Path, candidate_sha256: str) -> None:
    try:
        runner.validate_execution_binding(dispatch_path, dispatch_sha256,
                                          candidate_path, candidate_sha256)
    except RuntimeError:
        if (runner.ROOT / "A2-CONSUMED.json").exists():
            raise SystemExit(f"{label} rejection occurred after consumption")
        return
    raise SystemExit(f"negative case accepted: {label}")


def expect_summary_rejection(label: str, evidence: Path, summary: dict[str, object]) -> None:
    write(evidence / "commands/001.stdout", canonical(summary) + b"\n")
    try:
        runner.validate_success(evidence)
    except RuntimeError:
        return
    raise SystemExit(f"construction summary negative accepted: {label}")


roots: list[Path] = []
old_root = runner.ROOT
old_preparation = runner.PREPARATION
old_source_expectations = (runner.inventory.EXPECTED_FILES, runner.inventory.EXPECTED_TREE,
                           runner.inventory.EXPECTED_MANIFEST_SHA256)
try:
    test_root = Path(tempfile.mkdtemp(prefix=".a2-p3-runner-contract-", dir=SOURCE_ROOT))
    roots.append(test_root)
    runner.ROOT = test_root
    runner.PREPARATION = "G3-002-LOCAL-DB-PROOF-A2-PREP3"

    inert_paths = (
        "g3-002-db-proof.mjs", "proof_runner.py", "preparation_inventory.py",
        "preparation-manifest.jsonl", "preparation-state.canonical.json",
        "regressions/a2-harness-construction-contract.py",
        "regressions/a2-runner-failure-terminal-contract.py",
    )
    for index, relative in enumerate(inert_paths, start=1):
        write(test_root / relative, f"inert-{index}\n".encode("ascii"))
    for source_name in ("round-a-source", "round-b-source"):
        write(test_root / source_name / "inert.txt", b"inert-source\n")

    source_identity = runner.inventory.source_identity(test_root / "round-a-source")
    runner.inventory.EXPECTED_FILES = int(source_identity["files"])
    runner.inventory.EXPECTED_TREE = str(source_identity["tree"])
    runner.inventory.EXPECTED_MANIFEST_SHA256 = str(source_identity["manifest_sha256"])

    dispatch = {
        "allowed_reads": "synthetic inert local preparation only",
        "allowed_writes": str(test_root),
        "authority_binding": "SYNTHETIC_REGRESSION_ONLY",
        "budget": "USD0; no Product Node SQLite database network or external commands",
        "control_epoch": "G3-002-A2-P3-REGRESSION",
        "controller_context": "synthetic regression",
        "dedupe_key": "1" * 64,
        "dependencies_and_locks": "isolated temporary root",
        "dispatch_nonce": "0123456789abcdef0123456789abcdef",
        "evidence_destination": str(test_root / "terminal"),
        "forbidden_actions": "A2 execution or consumption",
        "input_manifest_hash": "2" * 64,
        "may_delegate": False,
        "outcome": "validate binding and separable failure sealing",
        "output_contract": "synthetic regression evidence only",
        "packet_id": "VXA-STAFF-G3-002-A2-EXECUTION-SYNTHETIC",
        "parent_command_id": "SYNTHETIC",
        "program_gate_task": runner.CANONICAL_ATTEMPT_SCOPE,
        "protocol_version": "STAFF-DISPATCH/v1",
        "question_or_action": "validate only; do not execute A2",
        "required_skills": "none",
        "role": "implementation_worker",
        "role_independence": "synthetic isolated context",
        "skill_profile_bindings": "synthetic",
        "source_bindings": "minimal inert sources",
        "state_bindings": "A2 unconsumed",
        "stop_conditions": "any mismatch",
    }
    if set(dispatch) != runner.DISPATCH_KEYS or len(dispatch) != 27:
        raise SystemExit("synthetic dispatch is not the exact 27-key schema")
    dispatch_path = test_root / "execution-dispatch.canonical.json"
    dispatch_raw = canonical(dispatch)
    write(dispatch_path, dispatch_raw)
    dispatch_sha256 = hashlib.sha256(dispatch_raw).hexdigest()

    candidate = {
        "attempt": runner.ATTEMPT,
        "candidate_review_result_identity": "c" * 64,
        "execution_reserved_paths": [],
        "files": {
            "harness": identity(test_root / "g3-002-db-proof.mjs"),
            "inventory": identity(test_root / "preparation_inventory.py"),
            "preparation_manifest": identity(test_root / "preparation-manifest.jsonl"),
            "preparation_state": identity(test_root / "preparation-state.canonical.json"),
            "regression_harness": identity(test_root / "regressions/a2-harness-construction-contract.py"),
            "regression_runner": identity(test_root / "regressions/a2-runner-failure-terminal-contract.py"),
            "runner": identity(test_root / "proof_runner.py"),
        },
        "preparation": runner.PREPARATION,
        "root": str(test_root),
        "schema": "G3-002-A2-CANDIDATE-BINDING/v1",
        "source_copies": {name: runner.inventory.source_identity(test_root / name)
                          for name in ("round-a-source", "round-b-source")},
    }
    candidate_path = test_root / "candidate-binding.canonical.json"
    candidate_raw = canonical(candidate)
    write(candidate_path, candidate_raw)
    candidate_sha256 = hashlib.sha256(candidate_raw).hexdigest()

    binding = runner.validate_execution_binding(dispatch_path, dispatch_sha256,
                                                candidate_path, candidate_sha256)
    if binding["candidate_binding"] != candidate:
        raise SystemExit("valid candidate binding readback mismatch")
    if binding["canonical_attempt_scope"] != runner.CANONICAL_ATTEMPT_SCOPE:
        raise SystemExit("canonical attempt scope was not bound end-to-end")

    missing_attempt_scope = dict(dispatch)
    missing_attempt_scope["program_gate_task"] = ""
    missing_attempt_scope_path = test_root / "execution-dispatch-missing-attempt-scope.canonical.json"
    write(missing_attempt_scope_path, canonical(missing_attempt_scope))
    missing_attempt_scope_sha256 = hashlib.sha256(missing_attempt_scope_path.read_bytes()).hexdigest()
    expect_rejection("missing_canonical_attempt_scope", missing_attempt_scope_path,
                     missing_attempt_scope_sha256, candidate_path, candidate_sha256)

    wrong_attempt_scope = dict(dispatch)
    wrong_attempt_scope["program_gate_task"] = runner.CANONICAL_ATTEMPT_SCOPE + "-WRONG"
    wrong_attempt_scope_path = test_root / "execution-dispatch-wrong-attempt-scope.canonical.json"
    write(wrong_attempt_scope_path, canonical(wrong_attempt_scope))
    wrong_attempt_scope_sha256 = hashlib.sha256(wrong_attempt_scope_path.read_bytes()).hexdigest()
    expect_rejection("wrong_canonical_attempt_scope", wrong_attempt_scope_path,
                     wrong_attempt_scope_sha256, candidate_path, candidate_sha256)

    mutated_dispatch = dict(dispatch)
    mutated_dispatch["outcome"] = "tuple-preserving non-tuple mutation"
    for key in ("packet_id", "dispatch_nonce", "dedupe_key", "input_manifest_hash"):
        if mutated_dispatch[key] != dispatch[key]:
            raise SystemExit("tuple changed in non-tuple mutation fixture")
    mutated_dispatch_path = test_root / "execution-dispatch-mutated.canonical.json"
    write(mutated_dispatch_path, canonical(mutated_dispatch))
    expect_rejection("same_tuple_non_tuple_dispatch_mutation", mutated_dispatch_path,
                     dispatch_sha256, candidate_path, candidate_sha256)
    expect_rejection("supplied_complete_dispatch_sha_mismatch", dispatch_path, "d" * 64,
                     candidate_path, candidate_sha256)
    mutated_candidate = dict(candidate)
    mutated_candidate["candidate_review_result_identity"] = "e" * 64
    mutated_candidate_path = test_root / "candidate-binding-mutated.canonical.json"
    write(mutated_candidate_path, canonical(mutated_candidate))
    expect_rejection("candidate_binding_bytes_mutation", dispatch_path, dispatch_sha256,
                     mutated_candidate_path, candidate_sha256)
    expect_rejection("supplied_candidate_sha_mismatch", dispatch_path, dispatch_sha256,
                     candidate_path, "f" * 64)

    summary_root = Path(tempfile.mkdtemp(prefix=".a2-p3-runner-summary-", dir=SOURCE_ROOT))
    roots.append(summary_root)
    runner.ROOT = summary_root
    summary_evidence = summary_root / "evidence"
    (summary_evidence / "commands").mkdir(parents=True)
    categories = ["committed_precondition_event_transaction", "outbox_rollback_no_event", "source_denial_no_db",
                  "identical_replay", "changed_replay_conflict", "concurrent_insert", "claim_conflict",
                  "unknown_effect_reconcile", "dead_letter_immutable", "two_tenant_isolation"]
    ledger_bytes = b"{}\n" * 160
    write(summary_evidence / "case-ledger.jsonl", ledger_bytes)
    database_bytes = b"static-regression-database-identity-only\n"
    write(summary_root / "db/g3-002-a2.sqlite", database_bytes)
    write(summary_evidence / "commands/009.stdout", b'G3_002_VALIDATION={"semantic_cases":"32/32"}\n')
    write(summary_evidence / "commands/018.stdout", b'G3_002_VALIDATION={"semantic_cases":"32/32"}\n')
    test_output = b"\xe2\x84\xb9 tests 37\n\xe2\x84\xb9 pass 37\n\xe2\x84\xb9 fail 0\n\xe2\x84\xb9 cancelled 0\n\xe2\x84\xb9 skipped 0\n\xe2\x84\xb9 todo 0\n"
    write(summary_evidence / "commands/010.stdout", test_output)
    write(summary_evidence / "commands/019.stdout", test_output)
    formula = {
        "initial_main_database": 1, "committed_precondition": 16, "rollback": 16,
        "source_denial": 8, "identical_replay": 32, "changed_replay": 32,
        "concurrent_insert": 32, "claim_conflict": 16, "unknown_effect_reconciliation": 16,
        "dead_letter_immutable": 16, "two_tenant_isolation": 16,
    }
    valid_summary = {
        "cases_total": 160, "passed": 160, "failed": 0,
        "category_counts": {name: 16 for name in categories},
        "category_passes": {name: 16 for name in categories},
        "category_failures": {name: 0 for name in categories},
        "case_ledger_sha256": hashlib.sha256(ledger_bytes).hexdigest(),
        "database_sha256": hashlib.sha256(database_bytes).hexdigest(),
        "database_construction_formula": formula,
        "expected_database_constructions": 201,
        "final_database_constructions": 201,
        "counters": {"database_constructions": 201},
        "maxima": {"database_constructions": 201},
    }
    write(summary_evidence / "commands/001.stdout", canonical(valid_summary) + b"\n")
    validated_proof = runner.validate_success(summary_evidence)
    if validated_proof["summary"] != valid_summary:
        raise SystemExit("valid 201 construction summary readback mismatch")

    missing_fields = copy.deepcopy(valid_summary)
    for key in ("database_construction_formula", "expected_database_constructions",
                "final_database_constructions", "counters", "maxima"):
        missing_fields.pop(key)
    main_only = copy.deepcopy(valid_summary)
    main_only.update(expected_database_constructions=169, final_database_constructions=169,
                     counters={"database_constructions": 169}, maxima={"database_constructions": 169})
    formula_drift = copy.deepcopy(valid_summary)
    formula_drift["database_construction_formula"]["concurrent_insert"] = 31
    expected_final_disagreement = copy.deepcopy(valid_summary)
    expected_final_disagreement["expected_database_constructions"] = 200
    counter_disagreement = copy.deepcopy(valid_summary)
    counter_disagreement["counters"]["database_constructions"] = 200
    maximum_disagreement = copy.deepcopy(valid_summary)
    maximum_disagreement["maxima"]["database_constructions"] = 202
    forged_worker_zero = copy.deepcopy(valid_summary)
    forged_worker_zero["database_construction_formula"]["concurrent_insert"] = 0
    forged_worker_zero["database_construction_formula"]["initial_main_database"] = 33
    summary_negatives = {
        "missing_construction_fields": missing_fields,
        "main_only_169": main_only,
        "formula_component_drift": formula_drift,
        "expected_final_disagreement": expected_final_disagreement,
        "counter_disagreement": counter_disagreement,
        "maximum_disagreement": maximum_disagreement,
        "forged_201_worker_zero": forged_worker_zero,
    }
    for label, fixture in summary_negatives.items():
        expect_summary_rejection(label, summary_evidence, fixture)

    write(summary_evidence / "commands/001.stdout", canonical(valid_summary) + b"\n")
    validated_proof = runner.validate_success(summary_evidence)
    successful_state = {"commands": [], "effects": {"external": 0}, "proof": validated_proof,
                        "synthetic": True}
    runner.seal("LOCAL_DB_PROOF_PASS", successful_state, None, binding)
    sealed_result = json.loads((summary_root / "terminal/raw-proof-result.canonical.json").read_bytes())
    sealed_summary = sealed_result["preserved_state"]["proof"]["summary"]
    if (sealed_summary["expected_database_constructions"] != 201
            or sealed_summary["final_database_constructions"] != 201
            or sealed_summary["counters"]["database_constructions"] != 201
            or sealed_summary["maxima"]["database_constructions"] != 201
            or sealed_summary["database_construction_formula"]["concurrent_insert"] != 32):
        raise SystemExit("terminal preserved state lost validated aggregate construction evidence")

    runner.ROOT = test_root

    (test_root / "evidence").mkdir()
    state = {"commands": [], "effects": {"external": 0}, "synthetic": True}
    runner.seal("LOCAL_DB_PROOF_FAIL", state, "FORCED_FAILURE_STATE", binding)
    terminal = test_root / "terminal"
    expected_files = {"evidence-manifest.jsonl", "raw-proof-result.canonical.json",
                      "raw-proof-identity.canonical.json", "transport-manifest.jsonl"}
    if not terminal.is_dir() or {p.name for p in terminal.iterdir()} != expected_files:
        raise SystemExit("final terminal file set mismatch")
    if (test_root / "terminal-staging").exists() or list(test_root.glob(".terminal-state.canonical.json.tmp-*")):
        raise SystemExit("staging or atomic temporary leaked after successful seal")

    result_path = terminal / "raw-proof-result.canonical.json"
    result_raw = result_path.read_bytes()
    result = json.loads(result_raw)
    identity_path = terminal / "raw-proof-identity.canonical.json"
    raw_identity_raw = identity_path.read_bytes()
    raw_identity = json.loads(raw_identity_raw)
    if canonical(result) != result_raw or canonical(raw_identity) != raw_identity_raw:
        raise SystemExit("raw result or identity is not canonical")
    if result["failure"] != "FORCED_FAILURE_STATE" or result["execution_binding"] != binding:
        raise SystemExit("failure text or exact execution binding was not preserved")
    if result["decision"] != "LOCAL_DB_PROOF_FAIL" or "task_state_claim" in result:
        raise SystemExit("false task PASS claim in raw result")
    if b"STAFF-RESULT/v1" in result_raw or b'"decision":"PASS"' in result_raw:
        raise SystemExit("false STAFF or PASS route in raw result")
    if raw_identity["execution_binding"] != binding:
        raise SystemExit("raw identity execution binding mismatch")
    if (raw_identity["raw_result_utf8_bytes"] != len(result_raw)
            or raw_identity["raw_result_sha256"] != hashlib.sha256(result_raw).hexdigest()):
        raise SystemExit("raw result identity mismatch")

    transport_path = terminal / "transport-manifest.jsonl"
    transport_raw = transport_path.read_bytes()
    transport_lines = transport_raw.splitlines(keepends=True)
    if len(transport_lines) != 4 or any(not line.endswith(b"\n") for line in transport_lines):
        raise SystemExit("transport manifest must contain exactly four framed rows")
    rows = []
    for line in transport_lines:
        row = json.loads(line)
        if canonical(row) + b"\n" != line:
            raise SystemExit("noncanonical transport row")
        rows.append(row)
    artifact_names = ["evidence-manifest.jsonl", "raw-proof-result.canonical.json",
                      "raw-proof-identity.canonical.json"]
    if [row.get("path") for row in rows[:3]] != artifact_names:
        raise SystemExit("transport artifact row set/order mismatch")
    for row, name in zip(rows[:3], artifact_names):
        payload = (terminal / name).read_bytes()
        if row != {"path": name, "bytes": len(payload),
                   "sha256": hashlib.sha256(payload).hexdigest()}:
            raise SystemExit(f"transport artifact readback mismatch: {name}")
    expected_readback = {
        "path": "@execution-readback",
        "execution_dispatch": {"bytes": len(dispatch_raw), "sha256": dispatch_sha256},
        "candidate_binding": {"bytes": len(candidate_raw), "sha256": candidate_sha256},
    }
    if rows[3] != expected_readback:
        raise SystemExit("execution readback row mismatch")

    terminal_state_path = test_root / "terminal-state.canonical.json"
    terminal_state_raw = terminal_state_path.read_bytes()
    terminal_state = json.loads(terminal_state_raw)
    if canonical(terminal_state) != terminal_state_raw:
        raise SystemExit("terminal state is not canonical")
    expected_terminal_bindings = {
        "packet_id": binding["packet_id"], "dispatch_nonce": binding["dispatch_nonce"],
        "dedupe_key": binding["dedupe_key"],
        "input_manifest_hash": binding["input_manifest_hash"],
        "execution_dispatch_utf8_bytes": len(dispatch_raw),
        "execution_dispatch_sha256": dispatch_sha256,
        "candidate_binding_utf8_bytes": len(candidate_raw),
        "candidate_binding_sha256": candidate_sha256,
        "transport_manifest_sha256": hashlib.sha256(transport_raw).hexdigest(),
        "execution_readback_sha256": hashlib.sha256(transport_lines[3]).hexdigest(),
    }
    for key, value in expected_terminal_bindings.items():
        if terminal_state.get(key) != value:
            raise SystemExit(f"terminal state binding mismatch: {key}")

    interrupted = Path(tempfile.mkdtemp(prefix=".a2-p3-runner-interrupt-", dir=SOURCE_ROOT))
    roots.append(interrupted)
    (interrupted / "evidence").mkdir()
    runner.ROOT = interrupted
    try:
        runner.seal("LOCAL_DB_PROOF_FAIL", state, "FORCED_FAILURE_STATE", binding,
                    interrupt_before_rename=True)
        raise SystemExit("forced interruption did not interrupt")
    except RuntimeError as error:
        if str(error) != "FORCED_PRE_RENAME_INTERRUPTION":
            raise
    if not (interrupted / "terminal-staging").is_dir():
        raise SystemExit("pre-rename staging evidence was not preserved")
    if (interrupted / "terminal").exists() or (interrupted / "terminal-state.canonical.json").exists():
        raise SystemExit("pre-rename interruption published final terminal state")
finally:
    runner.ROOT = old_root
    runner.PREPARATION = old_preparation
    (runner.inventory.EXPECTED_FILES, runner.inventory.EXPECTED_TREE,
     runner.inventory.EXPECTED_MANIFEST_SHA256) = old_source_expectations
    for root in roots:
        if root.parent != SOURCE_ROOT or not root.name.startswith(".a2-p3-runner-"):
            raise SystemExit(f"refusing unexpected temporary cleanup target: {root}")
        shutil.rmtree(root)

print(json.dumps({
    "schema": "G3-002-A2-RUNNER-FAILURE-TERMINAL-CONTRACT/v3",
    "status": "PASS",
    "binding_positive": "full_27_key_dispatch_and_complete_candidate",
    "negative_cases": ["missing_canonical_attempt_scope", "wrong_canonical_attempt_scope",
                       "same_tuple_non_tuple_dispatch_mutation",
                       "supplied_complete_dispatch_sha_mismatch", "candidate_binding_bytes_mutation",
                       "supplied_candidate_sha_mismatch", "missing_construction_fields", "main_only_169",
                       "formula_component_drift", "expected_final_disagreement", "counter_disagreement",
                       "maximum_disagreement", "forged_201_worker_zero"],
    "validated_database_constructions": 201,
    "terminal_preserved_aggregate": True,
    "transport_validation": "three_terminal_artifacts_plus_execution_readback",
    "interruption_validation": "staging_preserved_final_absent",
    "product_commands": 0, "node_commands": 0, "sqlite_commands": 0,
    "database_files": 0, "external_effects": 0,
}, ensure_ascii=True, allow_nan=False, sort_keys=True, separators=(",", ":")))
