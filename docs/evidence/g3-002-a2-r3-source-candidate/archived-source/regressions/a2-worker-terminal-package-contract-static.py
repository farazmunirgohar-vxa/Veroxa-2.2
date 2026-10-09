#!/usr/bin/env python3
"""Pure static/synthetic proof; never imports or invokes proof_runner."""

from __future__ import annotations

import base64
import copy
import hashlib
import importlib.util
import json
import sys
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace


ROOT = Path(__file__).resolve().parents[1]


def load(name: str, path: Path):
    spec = importlib.util.spec_from_file_location(name, path)
    if spec is None or spec.loader is None:
        raise SystemExit(f"module unavailable: {path}")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


contract = load("a2_worker_terminal_contract_r2", ROOT / "worker_terminal_contract.py")
old_sys_path = list(sys.path)
try:
    sys.path.insert(0, str(ROOT))
    capture = load("a2_worker_invocation_capture_r2", ROOT / "worker_invocation_capture.py")
finally:
    sys.path[:] = old_sys_path
if sys.path != old_sys_path:
    raise SystemExit("sys.path was not restored")


STDOUT = b""
STDERR = b"RuntimeError: synthetic pre-entry hold\n"
BINDING = {
    "candidate_binding": "/synthetic/records/execution-candidate-binding.canonical.json",
    "candidate_binding_sha256": "2" * 64,
    "cwd": "/synthetic/clean-runner",
    "execution_dispatch": "/synthetic/records/execution-worker-staff-dispatch.json",
    "execution_dispatch_sha256": "1" * 64,
    "python": "/synthetic/runtime/python3",
    "runner": "/synthetic/clean-runner/proof_runner.py",
    "timeout_seconds": 2100,
}
EXPECTED_ARGV = [
    "/synthetic/runtime/python3", "-B", "/synthetic/clean-runner/proof_runner.py",
    "--execution-dispatch", "/synthetic/records/execution-worker-staff-dispatch.json",
    "--execution-dispatch-sha256", "1" * 64,
    "--candidate-binding", "/synthetic/records/execution-candidate-binding.canonical.json",
    "--candidate-binding-sha256", "2" * 64,
]


def stream(payload: bytes) -> dict[str, object]:
    return {
        "base64": base64.b64encode(payload).decode("ascii"),
        "bytes": len(payload),
        "sha256": hashlib.sha256(payload).hexdigest(),
    }


VALID = {
    "budgets": {
        "a1": "CONSUMED_FOREVER",
        "a2": {"database_proof": "NOT_RUN", "marker_state": "ABSENT_UNCONSUMED"},
        "database_reruns_remaining": 0,
        "forward_repair_implementation": {"remaining": 0, "used": 1},
        "runner_invocations": {"remaining": 0, "used": 1},
        "spend_usd": 0,
    },
    "effects": {
        "child_commands": 0, "customer": 0, "database_commands": 0, "deploy": 0,
        "effect_state": "KNOWN_NONE", "github": 0, "merge": 0, "network": 0,
        "production": 0, "provider": 0, "source_mutations": 0, "spend_usd": 0,
        "staging": 0,
    },
    "invocation": {
        "argv": EXPECTED_ARGV,
        "binding": BINDING,
        "cwd": "/synthetic/clean-runner",
        "elapsed_ns": 125_000_000,
        "elapsed_seconds": 0.125,
        "ended_at": "2026-10-09T04:12:53.000000Z",
        "environment": dict(contract.MINIMAL_ENVIRONMENT),
        "exit_code": 1,
        "monotonic_ended_ns": 2_125_000_000,
        "monotonic_started_ns": 2_000_000_000,
        "resource_usage": {
            "maximum_resident_set_kib": 1024,
            "source": "RUSAGE_CHILDREN_DELTA",
            "system_cpu_seconds": 0.02,
            "user_cpu_seconds": 0.03,
        },
        "signal": None,
        "started_at": "2026-10-09T04:12:52.875000Z",
        "stderr": stream(STDERR),
        "stdout": stream(STDOUT),
    },
    "ownership": "RELEASED_AFTER_RETURN",
    "result": {
        "adapter_disposition": "BLOCKED_AUTHORITY",
        "decision": "HOLD_BEFORE_EXECUTION",
        "failure": "RuntimeError: synthetic pre-entry hold",
        "role_verdict": "HOLD_BEFORE_EXECUTION",
    },
    "schema": "G3-002-A2-WORKER-ATOMIC-TERMINAL/v3",
    "successor": "fresh independent final verifier of exact frozen terminal evidence",
    "task_state_claim": "NONE",
}


def set_path(value: dict[str, object], path: str, replacement: object) -> None:
    cursor = value
    parts = path.split(".")
    for part in parts[:-1]:
        cursor = cursor[part]
    cursor[parts[-1]] = replacement


def rejected(label: str, value: object, stdout: bytes = STDOUT, stderr: bytes = STDERR) -> None:
    try:
        contract.validate_terminal_source(value, stdout_bytes=stdout, stderr_bytes=stderr)
    except (ValueError, TypeError):
        return
    raise SystemExit(f"negative fixture accepted: {label}")


if contract.validate_terminal_source(copy.deepcopy(VALID), stdout_bytes=STDOUT, stderr_bytes=STDERR) != VALID:
    raise SystemExit("valid pre-entry terminal source did not round-trip")

# Preserve every actually recorded R1 negative label (33 were emitted although
# Review1b prose called the set 32) before adding the R2 semantic/security set.
legacy_negative: dict[str, object] = {}
for key in sorted(contract.TOP_KEYS):
    fixture = copy.deepcopy(VALID)
    fixture.pop(key)
    legacy_negative[f"missing_top_{key}"] = fixture
for key in ("argv", "cwd", "elapsed_seconds", "ended_at", "environment", "exit_code",
            "resource_usage", "signal", "started_at", "stderr", "stdout"):
    fixture = copy.deepcopy(VALID)
    fixture["invocation"].pop(key)
    legacy_negative[f"missing_invocation_{key}"] = fixture
for key in sorted(contract.BUDGET_KEYS):
    fixture = copy.deepcopy(VALID)
    fixture["budgets"].pop(key)
    legacy_negative[f"missing_budget_{key}"] = fixture
legacy_wrong = {
    "wrong_ownership": ("ownership", "NOT_RELEASED"),
    "wrong_a1": ("budgets.a1", "AVAILABLE"),
    "wrong_a2_state": ("budgets.a2.marker_state", "UNBOUND"),
    "wrong_stdout_sha": ("invocation.stdout.sha256", "0" * 64),
    "wrong_stderr_sha": ("invocation.stderr.sha256", "0" * 64),
    "wrong_exit": ("invocation.exit_code", "1"),
    "wrong_signal": ("invocation.signal", 0),
    "wrong_successor": ("successor", "controller"),
}
for label, (path, replacement) in legacy_wrong.items():
    fixture = copy.deepcopy(VALID)
    set_path(fixture, path, replacement)
    legacy_negative[label] = fixture
for label, fixture in legacy_negative.items():
    rejected(label, fixture)

semantic_negative: dict[str, object] = {}


def mutation(label: str, path: str, replacement: object) -> None:
    fixture = copy.deepcopy(VALID)
    set_path(fixture, path, replacement)
    semantic_negative[label] = fixture


# F01: environment closure, secrecy, exact values, and drift.
for label, environment in {
    "environment_extra": {**contract.MINIMAL_ENVIRONMENT, "EXTRA": "1"},
    "environment_secret_name": {**contract.MINIMAL_ENVIRONMENT, "API_TOKEN": "redacted"},
    "environment_path_drift": {**contract.MINIMAL_ENVIRONMENT, "PATH": "/bin"},
    "environment_missing": {key: value for key, value in contract.MINIMAL_ENVIRONMENT.items()
                            if key != "PYTHONHASHSEED"},
}.items():
    mutation(label, "invocation.environment", environment)

# F02: exact binding/order/paths, clocks, resources, outcome, and captured bytes.
mutation("argv_reordered", "invocation.argv", list(reversed(EXPECTED_ARGV)))
mutation("argv_runner_path_drift", "invocation.argv", [*EXPECTED_ARGV[:2], "/wrong/proof_runner.py",
                                                        *EXPECTED_ARGV[3:]])
mutation("cwd_drift", "invocation.cwd", "/synthetic/other")
mutation("binding_timeout_drift", "invocation.binding.timeout_seconds", 2099)
mutation("binding_runner_parent_drift", "invocation.binding.runner", "/synthetic/other/proof_runner.py")
mutation("monotonic_reverse", "invocation.monotonic_ended_ns", 1_999_999_999)
mutation("elapsed_ns_drift", "invocation.elapsed_ns", 124_999_999)
mutation("elapsed_seconds_drift", "invocation.elapsed_seconds", 0.126)
mutation("wall_elapsed_drift", "invocation.ended_at", "2026-10-09T04:13:03.000000Z")
mutation("exit_signal_both", "invocation.signal", 9)
mutation("exit_signal_neither", "invocation.exit_code", None)
mutation("resource_source_drift", "invocation.resource_usage.source", "NARRATIVE")
mutation("resource_negative_cpu", "invocation.resource_usage.user_cpu_seconds", -0.01)
mutation("stdout_count_drift", "invocation.stdout.bytes", 1)
mutation("stdout_digest_drift", "invocation.stdout.sha256", "0" * 64)
mutation("stderr_payload_drift", "invocation.stderr.base64", base64.b64encode(b"different").decode("ascii"))

# F03: exact budgets, zero prohibited effects, bounded permitted effects, state tuples.
mutation("runner_used_drift", "budgets.runner_invocations.used", 2)
mutation("runner_remaining_drift", "budgets.runner_invocations.remaining", 1)
mutation("repair_used_drift", "budgets.forward_repair_implementation.used", 0)
mutation("database_rerun_drift", "budgets.database_reruns_remaining", 1)
mutation("budget_spend_nonzero", "budgets.spend_usd", 1)
for key in sorted(contract.PROHIBITED_EFFECT_KEYS):
    mutation(f"prohibited_effect_{key}", f"effects.{key}", 1)
mutation("child_commands_over_max", "effects.child_commands", 20)
mutation("database_commands_over_max", "effects.database_commands", 202)
mutation("hold_with_consumed_a2", "budgets.a2.marker_state", "PRESENT_CONSUMED")
mutation("hold_with_database_fail", "budgets.a2.database_proof", "FAIL")
mutation("hold_with_child_effect", "effects.child_commands", 1)
mutation("hold_with_complete_disposition", "result.adapter_disposition", "COMPLETE")

success_invalid = copy.deepcopy(VALID)
success_invalid["result"] = {"adapter_disposition": "COMPLETE", "decision": "EXECUTION_EVIDENCE_READY",
                             "failure": None, "role_verdict": "EXECUTION_EVIDENCE_READY"}
success_invalid["invocation"].update(exit_code=0, signal=None)
semantic_negative["success_with_unconsumed_a2"] = success_invalid
failure_invalid = copy.deepcopy(VALID)
failure_invalid["result"] = {"adapter_disposition": "RECOVERABLE_FAILURE",
                             "decision": "EXECUTION_TERMINAL_FAILURE_PRESERVED",
                             "failure": "synthetic", "role_verdict": "EXECUTION_TERMINAL_FAILURE_PRESERVED"}
semantic_negative["terminal_failure_with_not_run_database"] = failure_invalid
unknown_invalid = copy.deepcopy(VALID)
unknown_invalid["result"] = {"adapter_disposition": "INCONCLUSIVE", "decision": "UNKNOWN_EFFECT",
                             "failure": "synthetic", "role_verdict": "UNKNOWN_EFFECT"}
unknown_invalid["budgets"]["a2"] = {"database_proof": "UNKNOWN_EFFECT",
                                     "marker_state": "PRESENT_CONSUMED"}
unknown_invalid["effects"].update(effect_state="UNKNOWN_EFFECT", child_commands=1,
                                  database_commands=0)
semantic_negative["unknown_effect_without_database_attempt"] = unknown_invalid

# F04: nested closed schemas explicitly reject additional keys.
for label, path in {
    "extra_result_key": "result",
    "extra_budget_key": "budgets",
    "extra_a2_key": "budgets.a2",
    "extra_runner_count_key": "budgets.runner_invocations",
    "extra_effect_key": "effects",
    "extra_invocation_key": "invocation",
    "extra_binding_key": "invocation.binding",
    "extra_resource_key": "invocation.resource_usage",
    "extra_stdout_key": "invocation.stdout",
}.items():
    fixture = copy.deepcopy(VALID)
    cursor = fixture
    for part in path.split("."):
        cursor = cursor[part]
    cursor["extra"] = 0
    semantic_negative[label] = fixture

# R3: type-close every integer budget/effect counter against Python's
# bool/int and integral-float equality aliases. Existing R2 cases above remain
# unchanged; these parameterized fixtures are additive and complete for the
# fixed count pairs, fixed-zero budgets and every prohibited-effect counter.
integer_alias_paths = {
    "binding_timeout": ("invocation.binding.timeout_seconds", True, 2100.0),
    "runner_used": ("budgets.runner_invocations.used", True, 1.0),
    "runner_remaining": ("budgets.runner_invocations.remaining", False, 0.0),
    "implementation_used": ("budgets.forward_repair_implementation.used", True, 1.0),
    "implementation_remaining": ("budgets.forward_repair_implementation.remaining", False, 0.0),
    "database_reruns_remaining": ("budgets.database_reruns_remaining", False, 0.0),
    "budget_spend_usd": ("budgets.spend_usd", False, 0.0),
    "child_commands": ("effects.child_commands", False, 0.0),
    "database_commands": ("effects.database_commands", False, 0.0),
}
for key in sorted(contract.PROHIBITED_EFFECT_KEYS):
    integer_alias_paths[f"prohibited_effect_{key}"] = (f"effects.{key}", False, 0.0)

numeric_alias_negative: dict[str, object] = {}
for label, (path, bool_alias, float_alias) in integer_alias_paths.items():
    for alias_kind, replacement in (("bool", bool_alias), ("integral_float", float_alias)):
        fixture = copy.deepcopy(VALID)
        set_path(fixture, path, replacement)
        numeric_alias_negative[f"{label}_{alias_kind}"] = fixture

for label, fixture in numeric_alias_negative.items():
    rejected(label, fixture)

for label, fixture in semantic_negative.items():
    rejected(label, fixture)

# Complete positive decision/state matrix.
positive_profiles = {"pre_entry_hold": copy.deepcopy(VALID)}
success = copy.deepcopy(VALID)
success["result"] = {"adapter_disposition": "COMPLETE", "decision": "EXECUTION_EVIDENCE_READY",
                     "failure": None, "role_verdict": "EXECUTION_EVIDENCE_READY"}
success["budgets"]["a2"] = {"database_proof": "PASS", "marker_state": "PRESENT_CONSUMED"}
success["effects"].update(effect_state="KNOWN_BOUNDED", child_commands=19, database_commands=201)
success["invocation"].update(exit_code=0, signal=None)
positive_profiles["success"] = success
failure = copy.deepcopy(VALID)
failure["result"] = {"adapter_disposition": "RECOVERABLE_FAILURE",
                     "decision": "EXECUTION_TERMINAL_FAILURE_PRESERVED",
                     "failure": "synthetic terminal failure",
                     "role_verdict": "EXECUTION_TERMINAL_FAILURE_PRESERVED"}
failure["budgets"]["a2"] = {"database_proof": "FAIL", "marker_state": "PRESENT_CONSUMED"}
failure["effects"].update(effect_state="KNOWN_BOUNDED", child_commands=5, database_commands=7)
positive_profiles["terminal_failure"] = failure
unknown = copy.deepcopy(VALID)
unknown["result"] = {"adapter_disposition": "INCONCLUSIVE", "decision": "UNKNOWN_EFFECT",
                     "failure": "synthetic database outcome unknown", "role_verdict": "UNKNOWN_EFFECT"}
unknown["budgets"]["a2"] = {"database_proof": "UNKNOWN_EFFECT", "marker_state": "PRESENT_CONSUMED"}
unknown["effects"].update(effect_state="UNKNOWN_EFFECT", child_commands=1, database_commands=1)
positive_profiles["unknown_effect"] = unknown
for label, fixture in positive_profiles.items():
    contract.validate_terminal_source(fixture, stdout_bytes=STDOUT, stderr_bytes=STDERR)

# The sole producer route is exercised with a fake process; no command runs.
class FakeProcess:
    returncode = 1

    def __init__(self, argv, **kwargs):
        if argv != EXPECTED_ARGV or kwargs.get("shell") is not False:
            raise SystemExit("producer argv or no-shell binding mismatch")
        if kwargs.get("cwd") != BINDING["cwd"] or kwargs.get("env") != contract.MINIMAL_ENVIRONMENT:
            raise SystemExit("producer cwd/environment mismatch")

    def communicate(self, timeout):
        if timeout != 2100:
            raise SystemExit("producer timeout mismatch")
        return STDOUT, STDERR


mono = iter((2_000_000_000, 2_125_000_000))
walls = iter((datetime(2026, 10, 9, 4, 12, 52, 875000, tzinfo=timezone.utc),
              datetime(2026, 10, 9, 4, 12, 53, 0, tzinfo=timezone.utc)))
usage = iter((SimpleNamespace(ru_maxrss=2048, ru_stime=0.10, ru_utime=0.20),
              SimpleNamespace(ru_maxrss=3072, ru_stime=0.12, ru_utime=0.23)))
invocation, captured_stdout, captured_stderr = capture.capture_no_shell(
    copy.deepcopy(BINDING),
    popen_factory=FakeProcess,
    monotonic_ns=lambda: next(mono),
    wall_clock=lambda: next(walls),
    rusage_reader=lambda _: next(usage),
)
if invocation != VALID["invocation"] or captured_stdout != STDOUT or captured_stderr != STDERR:
    raise SystemExit("synthetic producer capture drift")

capture_source = (ROOT / "worker_invocation_capture.py").read_text(encoding="utf-8")
if "shell=False" not in capture_source or capture_source.count("popen_factory(") != 1:
    raise SystemExit("sole no-shell producer static check failed")
if capture_source.find("validate_terminal_source(") > capture_source.find("os.link("):
    raise SystemExit("atomic preservation occurs before contract validation")

print(json.dumps({
    "actual_legacy_negative_cases_retained": len(legacy_negative),
    "database_commands": 0,
    "external_effects": 0,
    "legacy_negative_cases": sorted(legacy_negative),
    "node_commands": 0,
    "positive_profiles": sorted(positive_profiles),
    "product_commands": 0,
    "proof_runner_imports_or_invocations": 0,
    "schema": "G3-002-A2-WORKER-ATOMIC-TERMINAL-STATIC-CONTRACT/v2",
    "strict_integer_alias_negative_cases": len(numeric_alias_negative),
    "strict_integer_alias_negative_labels": sorted(numeric_alias_negative),
    "semantic_security_negative_cases": len(semantic_negative),
    "semantic_security_negative_labels": sorted(semantic_negative),
    "sqlite_commands": 0,
    "status": "PASS",
}, ensure_ascii=True, allow_nan=False, sort_keys=True, separators=(",", ":")))
