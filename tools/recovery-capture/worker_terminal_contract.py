#!/usr/bin/env python3
"""Closed semantic contract for a future G3-002 A2 worker terminal package.

This module is pure: it performs no runner, database, Product, Node, SQLite,
network, provider, subprocess, or filesystem action.  The separately reviewed
producer supplies captured bytes and this contract validates their exact
identity before any atomic preservation is allowed.
"""

from __future__ import annotations

import base64
import binascii
import hashlib
import math
import re
from datetime import datetime
from pathlib import PurePosixPath


SHA256_RE = re.compile(r"[0-9a-f]{64}")
SECRET_NAME_RE = re.compile(
    r"(?:^|_)(?:API|AUTH|BEARER|CREDENTIAL|KEY|OAUTH|PASSWORD|PRIVATE|SECRET|TOKEN)(?:_|$)",
    re.IGNORECASE,
)
MINIMAL_ENVIRONMENT = {
    "LANG": "C.UTF-8",
    "LC_ALL": "C.UTF-8",
    "PATH": "/usr/bin:/bin",
    "PYTHONDONTWRITEBYTECODE": "1",
    "PYTHONHASHSEED": "0",
    "TZ": "UTC",
}

TOP_KEYS = frozenset(("budgets", "effects", "invocation", "ownership", "result", "schema",
                      "successor", "task_state_claim"))
RESULT_KEYS = frozenset(("adapter_disposition", "decision", "failure", "role_verdict"))
BUDGET_KEYS = frozenset(("a1", "a2", "database_reruns_remaining",
                         "forward_repair_implementation", "runner_invocations", "spend_usd"))
A2_KEYS = frozenset(("database_proof", "marker_state"))
COUNT_KEYS = frozenset(("remaining", "used"))
INVOCATION_KEYS = frozenset(("argv", "binding", "cwd", "elapsed_ns", "elapsed_seconds",
                             "ended_at", "environment", "exit_code", "monotonic_ended_ns",
                             "monotonic_started_ns", "resource_usage", "signal", "started_at",
                             "stderr", "stdout"))
BINDING_KEYS = frozenset(("candidate_binding", "candidate_binding_sha256", "cwd",
                          "execution_dispatch", "execution_dispatch_sha256", "python", "runner",
                          "timeout_seconds"))
RESOURCE_KEYS = frozenset(("maximum_resident_set_kib", "source", "system_cpu_seconds",
                           "user_cpu_seconds"))
STREAM_KEYS = frozenset(("base64", "bytes", "sha256"))
EFFECT_KEYS = frozenset(("child_commands", "customer", "database_commands", "deploy",
                         "effect_state", "github", "merge", "network", "production", "provider",
                         "source_mutations", "spend_usd", "staging"))
PROHIBITED_EFFECT_KEYS = frozenset(("customer", "deploy", "github", "merge", "network",
                                    "production", "provider", "source_mutations", "spend_usd",
                                    "staging"))

DECISION_SUCCESS = "EXECUTION_EVIDENCE_READY"
DECISION_HOLD = "HOLD_BEFORE_EXECUTION"
DECISION_FAILURE = "EXECUTION_TERMINAL_FAILURE_PRESERVED"
DECISION_UNKNOWN = "UNKNOWN_EFFECT"
DECISIONS = frozenset((DECISION_SUCCESS, DECISION_HOLD, DECISION_FAILURE, DECISION_UNKNOWN))
DISPOSITIONS = frozenset(("BLOCKED_AUTHORITY", "COMPLETE", "INCONCLUSIVE", "RECOVERABLE_FAILURE"))
MAX_CHILD_COMMANDS = 19
MAX_DATABASE_COMMANDS = 201
WALL_MONOTONIC_TOLERANCE_SECONDS = 5.0


def _closed(value: object, keys: frozenset[str], label: str) -> dict[str, object]:
    if not isinstance(value, dict) or set(value) != keys:
        raise ValueError(f"{label} closed schema mismatch")
    return value


def _exact_count_pair(value: object, used: int, remaining: int, label: str) -> None:
    result = _closed(value, COUNT_KEYS, label)
    if type(result["used"]) is not int or type(result["remaining"]) is not int:
        raise ValueError(f"{label} exact integer type mismatch")
    if result != {"remaining": remaining, "used": used}:
        raise ValueError(f"{label} exact arithmetic mismatch")


def _utc(value: object, label: str) -> datetime:
    if not isinstance(value, str) or not value.endswith("Z"):
        raise ValueError(f"{label} timestamp mismatch")
    try:
        parsed = datetime.fromisoformat(value[:-1] + "+00:00")
    except ValueError as error:
        raise ValueError(f"{label} timestamp mismatch") from error
    if parsed.utcoffset() is None or parsed.microsecond < 0:
        raise ValueError(f"{label} timestamp mismatch")
    return parsed


def _absolute_path(value: object, label: str) -> str:
    if not isinstance(value, str) or not value:
        raise ValueError(f"{label} path mismatch")
    path = PurePosixPath(value)
    if not path.is_absolute() or "." in path.parts or ".." in path.parts or path.as_posix() != value:
        raise ValueError(f"{label} path mismatch")
    return value


def _sha(value: object, label: str) -> str:
    if not isinstance(value, str) or SHA256_RE.fullmatch(value) is None:
        raise ValueError(f"{label} sha256 mismatch")
    return value


def _finite_nonnegative(value: object, label: str) -> float:
    if type(value) not in (int, float) or not math.isfinite(value) or value < 0:
        raise ValueError(f"{label} mismatch")
    return float(value)


def validate_environment(value: object) -> dict[str, str]:
    if not isinstance(value, dict) or any(not isinstance(key, str) or not isinstance(item, str)
                                          for key, item in value.items()):
        raise ValueError("invocation environment mismatch")
    if any(SECRET_NAME_RE.search(key) is not None for key in value):
        raise ValueError("secret-bearing environment key prohibited")
    if value != MINIMAL_ENVIRONMENT:
        raise ValueError("invocation environment exact-value mismatch")
    return value


def validate_binding(value: object) -> tuple[dict[str, object], list[str]]:
    binding = _closed(value, BINDING_KEYS, "invocation binding")
    python = _absolute_path(binding["python"], "python")
    runner = _absolute_path(binding["runner"], "runner")
    dispatch = _absolute_path(binding["execution_dispatch"], "execution dispatch")
    candidate = _absolute_path(binding["candidate_binding"], "candidate binding")
    cwd = _absolute_path(binding["cwd"], "binding cwd")
    dispatch_sha = _sha(binding["execution_dispatch_sha256"], "execution dispatch")
    candidate_sha = _sha(binding["candidate_binding_sha256"], "candidate binding")
    if type(binding["timeout_seconds"]) is not int or binding["timeout_seconds"] != 2100:
        raise ValueError("binding timeout mismatch")
    if str(PurePosixPath(runner).parent) != cwd:
        raise ValueError("runner/cwd binding mismatch")
    expected = [
        python,
        "-B",
        runner,
        "--execution-dispatch",
        dispatch,
        "--execution-dispatch-sha256",
        dispatch_sha,
        "--candidate-binding",
        candidate,
        "--candidate-binding-sha256",
        candidate_sha,
    ]
    return binding, expected


def _stream(value: object, payload: bytes, label: str) -> None:
    stream = _closed(value, STREAM_KEYS, label)
    if type(stream["bytes"]) is not int or stream["bytes"] != len(payload):
        raise ValueError(f"{label} bytes mismatch")
    digest = hashlib.sha256(payload).hexdigest()
    if stream["sha256"] != digest:
        raise ValueError(f"{label} sha256 mismatch")
    if not isinstance(stream["base64"], str):
        raise ValueError(f"{label} base64 mismatch")
    try:
        decoded = base64.b64decode(stream["base64"], validate=True)
    except (ValueError, binascii.Error) as error:
        raise ValueError(f"{label} base64 mismatch") from error
    if decoded != payload or base64.b64encode(payload).decode("ascii") != stream["base64"]:
        raise ValueError(f"{label} payload mismatch")


def _validate_result_state(terminal: dict[str, object], exit_code: object, signal: object) -> None:
    result = terminal["result"]
    budgets = terminal["budgets"]
    effects = terminal["effects"]
    a2 = budgets["a2"]
    decision = result["decision"]
    failure = result["failure"]

    mappings = {
        DECISION_SUCCESS: ("COMPLETE", "PRESENT_CONSUMED", "PASS", "KNOWN_BOUNDED"),
        DECISION_HOLD: ("BLOCKED_AUTHORITY", "ABSENT_UNCONSUMED", "NOT_RUN", "KNOWN_NONE"),
        DECISION_FAILURE: ("RECOVERABLE_FAILURE", "PRESENT_CONSUMED", "FAIL", "KNOWN_BOUNDED"),
        DECISION_UNKNOWN: ("INCONCLUSIVE", "PRESENT_CONSUMED", "UNKNOWN_EFFECT", "UNKNOWN_EFFECT"),
    }
    disposition, marker, database, effect_state = mappings[decision]
    if (result["adapter_disposition"] != disposition or a2["marker_state"] != marker
            or a2["database_proof"] != database or effects["effect_state"] != effect_state):
        raise ValueError("decision/A2/database/effect-state mismatch")

    if decision == DECISION_SUCCESS:
        if failure is not None or exit_code != 0 or signal is not None:
            raise ValueError("success process/result mismatch")
        if effects["child_commands"] != MAX_CHILD_COMMANDS or effects["database_commands"] != MAX_DATABASE_COMMANDS:
            raise ValueError("success exact-effect mismatch")
    else:
        if not isinstance(failure, str) or not failure:
            raise ValueError("non-success failure detail mismatch")
        if exit_code == 0 or (exit_code is None and signal is None):
            raise ValueError("non-success process/result mismatch")
        if decision == DECISION_HOLD and (effects["child_commands"] != 0 or effects["database_commands"] != 0):
            raise ValueError("pre-entry hold effect mismatch")
        if decision == DECISION_UNKNOWN and effects["database_commands"] < 1:
            raise ValueError("unknown-effect database-attempt mismatch")


def validate_terminal_source(value: object, *, stdout_bytes: bytes, stderr_bytes: bytes) -> dict[str, object]:
    if not isinstance(stdout_bytes, bytes) or not isinstance(stderr_bytes, bytes):
        raise ValueError("captured stream types mismatch")
    terminal = _closed(value, TOP_KEYS, "terminal")
    if terminal["schema"] != "G3-002-A2-WORKER-ATOMIC-TERMINAL/v3":
        raise ValueError("terminal schema mismatch")
    if terminal["ownership"] != "RELEASED_AFTER_RETURN":
        raise ValueError("terminal ownership mismatch")
    if terminal["task_state_claim"] != "NONE":
        raise ValueError("terminal task-state claim mismatch")
    if terminal["successor"] != "fresh independent final verifier of exact frozen terminal evidence":
        raise ValueError("terminal successor mismatch")

    result = _closed(terminal["result"], RESULT_KEYS, "result")
    if result["decision"] not in DECISIONS or result["role_verdict"] != result["decision"]:
        raise ValueError("result decision mismatch")
    if result["adapter_disposition"] not in DISPOSITIONS:
        raise ValueError("result disposition mismatch")
    if result["failure"] is not None and not isinstance(result["failure"], str):
        raise ValueError("result failure mismatch")

    budgets = _closed(terminal["budgets"], BUDGET_KEYS, "budgets")
    if budgets["a1"] != "CONSUMED_FOREVER":
        raise ValueError("A1 budget mismatch")
    a2 = _closed(budgets["a2"], A2_KEYS, "A2")
    if a2["marker_state"] not in ("ABSENT_UNCONSUMED", "PRESENT_CONSUMED"):
        raise ValueError("A2 marker state mismatch")
    if a2["database_proof"] not in ("NOT_RUN", "FAIL", "PASS", "UNKNOWN_EFFECT"):
        raise ValueError("A2 database proof mismatch")
    _exact_count_pair(budgets["runner_invocations"], 1, 0, "runner invocations")
    _exact_count_pair(budgets["forward_repair_implementation"], 1, 0,
                      "forward repair implementation")
    if (type(budgets["database_reruns_remaining"]) is not int
            or budgets["database_reruns_remaining"] != 0
            or type(budgets["spend_usd"]) is not int
            or budgets["spend_usd"] != 0):
        raise ValueError("budget snapshot mismatch")

    effects = _closed(terminal["effects"], EFFECT_KEYS, "effects")
    for key in PROHIBITED_EFFECT_KEYS:
        if type(effects[key]) is not int or effects[key] != 0:
            raise ValueError(f"prohibited effect nonzero: {key}")
    for key, maximum in (("child_commands", MAX_CHILD_COMMANDS),
                         ("database_commands", MAX_DATABASE_COMMANDS)):
        if type(effects[key]) is not int or effects[key] < 0 or effects[key] > maximum:
            raise ValueError(f"bounded effect mismatch: {key}")
    if effects["effect_state"] not in ("KNOWN_BOUNDED", "KNOWN_NONE", "UNKNOWN_EFFECT"):
        raise ValueError("effect-state mismatch")

    invocation = _closed(terminal["invocation"], INVOCATION_KEYS, "invocation")
    binding, expected_argv = validate_binding(invocation["binding"])
    if invocation["argv"] != expected_argv or invocation["cwd"] != binding["cwd"]:
        raise ValueError("invocation argv/cwd binding mismatch")
    validate_environment(invocation["environment"])

    started = _utc(invocation["started_at"], "started_at")
    ended = _utc(invocation["ended_at"], "ended_at")
    if ended < started:
        raise ValueError("invocation wall-time order mismatch")
    for key in ("monotonic_started_ns", "monotonic_ended_ns", "elapsed_ns"):
        if type(invocation[key]) is not int or invocation[key] < 0:
            raise ValueError(f"invocation {key} mismatch")
    if invocation["monotonic_ended_ns"] < invocation["monotonic_started_ns"]:
        raise ValueError("invocation monotonic order mismatch")
    exact_elapsed_ns = invocation["monotonic_ended_ns"] - invocation["monotonic_started_ns"]
    if invocation["elapsed_ns"] != exact_elapsed_ns:
        raise ValueError("invocation elapsed-ns mismatch")
    elapsed_seconds = _finite_nonnegative(invocation["elapsed_seconds"], "elapsed seconds")
    if elapsed_seconds != exact_elapsed_ns / 1_000_000_000:
        raise ValueError("invocation elapsed-seconds mismatch")
    wall_seconds = (ended - started).total_seconds()
    if abs(wall_seconds - elapsed_seconds) > WALL_MONOTONIC_TOLERANCE_SECONDS:
        raise ValueError("invocation wall/monotonic drift mismatch")

    resources = _closed(invocation["resource_usage"], RESOURCE_KEYS, "resource usage")
    if resources["source"] != "RUSAGE_CHILDREN_DELTA":
        raise ValueError("resource source mismatch")
    if (type(resources["maximum_resident_set_kib"]) is not int
            or resources["maximum_resident_set_kib"] < 0):
        raise ValueError("resource maximum resident set mismatch")
    _finite_nonnegative(resources["system_cpu_seconds"], "resource system cpu seconds")
    _finite_nonnegative(resources["user_cpu_seconds"], "resource user cpu seconds")

    exit_code = invocation["exit_code"]
    signal = invocation["signal"]
    if exit_code is not None and (type(exit_code) is not int or exit_code < 0):
        raise ValueError("invocation exit code mismatch")
    if signal is not None and (type(signal) is not int or signal <= 0):
        raise ValueError("invocation signal mismatch")
    if (exit_code is None) == (signal is None):
        raise ValueError("invocation exit/signal coherence mismatch")

    _stream(invocation["stdout"], stdout_bytes, "stdout")
    _stream(invocation["stderr"], stderr_bytes, "stderr")
    _validate_result_state(terminal, exit_code, signal)
    return terminal
