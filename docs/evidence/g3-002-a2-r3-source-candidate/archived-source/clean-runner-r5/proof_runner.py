# A2 PREP3 aggregate-construction forward repair from immutable PREP2.
#!/usr/bin/env python3
"""Fenced once-only runner for G3-002 local DB proof A2.

This file is inert during PREPARATION. It must be resumed only by the same
implementation-worker context after an exact helper-bound RELEASE_PROOF.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import signal
import stat
import subprocess
import time
from datetime import datetime, timezone
from pathlib import Path

import preparation_inventory as inventory

ROOT = Path("/workspace/scratch/133974fda180/g3-002-a2-clean-runner-admission-author-r5/clean-runner-r5")
ATTEMPT = "G3-002-LOCAL-DB-PROOF-A2"
CANONICAL_ATTEMPT_SCOPE = "Veroxa-2.2/Gate3/G3-002-ARCH-OUTBOX/LOCAL-DB-PROOF-A2"
PREPARATION = "G3-002-LOCAL-DB-PROOF-A2-PREP3"
PACKET_ID = "VXA-G3-002-LOCAL-DB-PROOF-A2-R4"
NODE = Path("/opt/codex/runtimes/codex-primary-runtime/dependencies/node/bin/node")
PYTHON = Path("/opt/codex/runtimes/codex-primary-runtime/dependencies/python/bin/python3")
HELPER = Path("/root/.codex/skills/remote-skills/skill-6a8090cd3490819186c710179bd92ffe/scripts/veroxa_integrity.py")
NODE_SHA256 = "bc17c508ffeed0ec622934f9b7fa72f8e78da65350e63c3eceb56fa688aa5e12"
PYTHON_SHA256 = "fa67443527ed9647f760d807e2a38f26340757123e643c4639cf273ed15d5ea7"
HELPER_SHA256 = "53e9ea0e06dd940e1eddcf781a378c79391d6bb131988a432413ecf10b1d2afb"
TOTAL_SECONDS = 35 * 60
ROUND_SECONDS = 240
COMMAND_SECONDS = 20
PROOF_SECONDS = 180
PRODUCT_ENV = {"PATH": str(NODE.parent) + ":/usr/bin:/bin", "TZ": "UTC", "LANG": "C.UTF-8",
               "LC_ALL": "C.UTF-8", "NODE_OPTIONS": ""}
HELPER_ENV = {"PATH": "/usr/bin:/bin", "TZ": "UTC", "LANG": "C.UTF-8", "LC_ALL": "C.UTF-8",
              "PYTHONDONTWRITEBYTECODE": "1"}
ACTIVE: subprocess.Popen[bytes] | None = None
TERMINATING: int | None = None


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def digest(path: Path) -> str:
    return sha256(path.read_bytes())


def canonical(value: object) -> bytes:
    return json.dumps(value, ensure_ascii=True, allow_nan=False, sort_keys=True,
                      separators=(",", ":")).encode("ascii")


def line(value: object) -> bytes:
    return canonical(value) + b"\n"


def utc() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="microseconds").replace("+00:00", "Z")


def contained(path: Path, *, exists: bool = True) -> Path:
    root = ROOT.resolve(strict=True)
    resolved = path.resolve(strict=exists)
    if resolved != root and root not in resolved.parents:
        raise RuntimeError(f"path escapes root: {path}")
    return resolved


def write_exclusive(path: Path, payload: bytes, mode: int = 0o644) -> None:
    path = contained(path, exists=False)
    path.parent.mkdir(parents=True, exist_ok=True)
    descriptor = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0), mode)
    try:
        view = memoryview(payload)
        while view:
            written = os.write(descriptor, view)
            if written < 1:
                raise OSError("short write")
            view = view[written:]
        os.fsync(descriptor)
    finally:
        os.close(descriptor)


def atomic(path: Path, payload: bytes, mode: int = 0o644) -> None:
    path = contained(path, exists=False)
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(f".{path.name}.tmp-{os.getpid()}-{time.monotonic_ns()}")
    write_exclusive(temporary, payload, mode)
    os.replace(temporary, path)


def helper(command: str, payload: bytes) -> bytes:
    completed = subprocess.run([str(PYTHON), "-B", str(HELPER), command, "--input", "-"], input=payload,
                               stdout=subprocess.PIPE, stderr=subprocess.PIPE, env=HELPER_ENV,
                               timeout=20, check=False)
    if completed.returncode != 0 or completed.stderr:
        raise RuntimeError(f"helper failed: {command}")
    return completed.stdout


def verify_runtime() -> None:
    if digest(NODE) != NODE_SHA256 or digest(PYTHON) != PYTHON_SHA256 or digest(HELPER) != HELPER_SHA256:
        raise RuntimeError("runtime/helper identity drift")


DISPATCH_KEYS = frozenset(('allowed_reads', 'allowed_writes', 'authority_binding', 'budget', 'control_epoch', 'controller_context', 'dedupe_key', 'dependencies_and_locks', 'dispatch_nonce', 'evidence_destination', 'forbidden_actions', 'input_manifest_hash', 'may_delegate', 'outcome', 'output_contract', 'packet_id', 'parent_command_id', 'program_gate_task', 'protocol_version', 'question_or_action', 'required_skills', 'role', 'role_independence', 'skill_profile_bindings', 'source_bindings', 'state_bindings', 'stop_conditions'))
CANDIDATE_BINDING_KEYS = frozenset(("attempt","candidate_review_result_identity","execution_reserved_paths",
                                    "files","preparation","root","schema","source_copies"))
FILE_BINDING_KEYS = frozenset(("harness","inventory","preparation_manifest","preparation_state",
                               "regression_harness","regression_runner","runner"))


def read_canonical(path: Path, expected_sha256: str, label: str) -> tuple[bytes, dict[str, object]]:
    raw = path.read_bytes()
    if sha256(raw) != expected_sha256:
        raise RuntimeError(f"{label} hash mismatch")
    try:
        value = json.loads(raw)
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        raise RuntimeError(f"{label} malformed") from error
    if not isinstance(value, dict) or canonical(value) != raw:
        raise RuntimeError(f"{label} is not canonical ASCII JSON")
    return raw, value


def file_binding(path: Path) -> dict[str, object]:
    return {"path": path.relative_to(ROOT).as_posix(), "bytes": path.stat().st_size, "sha256": digest(path)}


def validate_execution_binding(dispatch_path: Path, dispatch_sha256: str,
                               candidate_path: Path, candidate_sha256: str) -> dict[str, object]:
    dispatch_raw, dispatch = read_canonical(dispatch_path, dispatch_sha256, "execution dispatch")
    if set(dispatch) != DISPATCH_KEYS or len(dispatch) != 27:
        raise RuntimeError("execution dispatch key set mismatch")
    if dispatch.get("protocol_version") != "STAFF-DISPATCH/v1" or dispatch.get("role") != "implementation_worker":
        raise RuntimeError("execution dispatch protocol/role mismatch")
    if dispatch.get("may_delegate") is not False:
        raise RuntimeError("execution dispatch delegation mismatch")
    required_strings = (str(ROOT), "USD0")
    dispatch_text = dispatch_raw.decode("ascii")
    if any(value not in dispatch_text for value in required_strings):
        raise RuntimeError("execution dispatch scope/budget mismatch")
    if dispatch.get("program_gate_task") != CANONICAL_ATTEMPT_SCOPE:
        raise RuntimeError("execution dispatch canonical attempt scope mismatch")
    candidate_raw, candidate = read_canonical(candidate_path, candidate_sha256, "candidate binding")
    if set(candidate) != CANDIDATE_BINDING_KEYS or candidate.get("schema") != "G3-002-A2-CANDIDATE-BINDING/v1":
        raise RuntimeError("candidate binding schema/key mismatch")
    if candidate.get("root") != str(ROOT) or candidate.get("attempt") != ATTEMPT or candidate.get("preparation") != PREPARATION:
        raise RuntimeError("candidate root/attempt/preparation mismatch")
    if candidate.get("execution_reserved_paths") != []:
        raise RuntimeError("candidate has execution-reserved paths")
    files = candidate.get("files")
    if not isinstance(files, dict) or set(files) != FILE_BINDING_KEYS:
        raise RuntimeError("candidate file bindings mismatch")
    expected_paths = {
        "harness": ROOT / "g3-002-db-proof.mjs",
        "runner": ROOT / "proof_runner.py",
        "inventory": ROOT / "preparation_inventory.py",
        "preparation_manifest": ROOT / "preparation-manifest.jsonl",
        "preparation_state": ROOT / "preparation-state.canonical.json",
        "regression_harness": ROOT / "regressions/a2-harness-construction-contract.py",
        "regression_runner": ROOT / "regressions/a2-runner-failure-terminal-contract.py",
    }
    for name, path in expected_paths.items():
        if files.get(name) != file_binding(path):
            raise RuntimeError(f"candidate file identity mismatch: {name}")
    sources = candidate.get("source_copies")
    if not isinstance(sources, dict) or set(sources) != {"round-a-source", "round-b-source"}:
        raise RuntimeError("candidate source bindings mismatch")
    for name in sorted(sources):
        observed = source_identity(ROOT / name)
        expected = sources[name]
        for field in ("files", "manifest_bytes", "manifest_sha256", "tree"):
            if not isinstance(expected, dict) or expected.get(field) != observed.get(field):
                raise RuntimeError(f"candidate source identity mismatch: {name}/{field}")
    if not isinstance(candidate.get("candidate_review_result_identity"), str) or len(candidate["candidate_review_result_identity"]) != 64:
        raise RuntimeError("candidate review identity missing")
    return {
        "packet_id": dispatch["packet_id"],
        "dispatch_nonce": dispatch["dispatch_nonce"],
        "dedupe_key": dispatch["dedupe_key"],
        "input_manifest_hash": dispatch["input_manifest_hash"],
        "canonical_attempt_scope": dispatch["program_gate_task"],
        "execution_dispatch_utf8_bytes": len(dispatch_raw),
        "execution_dispatch_sha256": dispatch_sha256,
        "candidate_binding": candidate,
        "candidate_binding_utf8_bytes": len(candidate_raw),
        "candidate_binding_sha256": candidate_sha256,
    }


def install_signals() -> None:
    def handler(number: int, _frame: object) -> None:
        global TERMINATING
        TERMINATING = number
        if ACTIVE is not None and ACTIVE.poll() is None:
            ACTIVE.terminate()
    for number in (signal.SIGTERM, signal.SIGINT, signal.SIGHUP):
        signal.signal(number, handler)


def source_identity(source: Path) -> dict[str, object]:
    result = inventory.source_identity(source)
    if (result["files"] != inventory.EXPECTED_FILES or result["tree"] != inventory.EXPECTED_TREE
            or result["manifest_sha256"] != inventory.EXPECTED_MANIFEST_SHA256):
        raise RuntimeError("source identity mismatch")
    return result


def command_plan(evidence: Path) -> list[tuple[str, Path, list[str], int]]:
    a, b = ROOT / "round-a-source", ROOT / "round-b-source"
    result = [("database-proof", a, [str(NODE), str(ROOT / "g3-002-db-proof.mjs"),
              "--source", str(a), "--database", str(ROOT / "db/g3-002-a2.sqlite"),
              "--case-ledger", str(evidence / "case-ledger.jsonl"),
              "--operation-ledger", str(evidence / "operation-ledger.jsonl")], PROOF_SECONDS)]
    commands = [
        ["--check", "product-os/outbox/schema.mjs"], ["--check", "product-os/outbox/event.mjs"],
        ["--check", "product-os/outbox/outbox.mjs"], ["--check", "product-os/outbox/index.mjs"],
        ["--check", "ci/regressions/g3-002-source-contract.mjs"],
        ["--check", "ci/regressions/g3-002-tests.mjs"], ["--check", "scripts/validate-g3-002.mjs"],
        ["scripts/validate-g3-002.mjs"], ["--test", "--test-timeout=20000", "ci/regressions/g3-002-tests.mjs"]]
    for label, source in (("round-a", a), ("round-b", b)):
        result.extend((label, source, [str(NODE), *argv], COMMAND_SECONDS) for argv in commands)
    return result


def reap(process: subprocess.Popen[bytes], timed_out: bool) -> tuple[bytes, bytes, dict[str, object]]:
    terminated = killed = False
    try:
        if timed_out and process.poll() is None:
            process.terminate(); terminated = True
        try:
            stdout, stderr = process.communicate(timeout=2)
        except subprocess.TimeoutExpired:
            process.kill(); killed = True; stdout, stderr = process.communicate(timeout=2)
    finally:
        for stream in (process.stdout, process.stderr):
            if stream is not None and not stream.closed:
                stream.close()
    return stdout, stderr, {"pid": process.pid, "returncode": process.returncode, "reaped": True,
                            "alive": False, "pipes_closed": True, "terminated": terminated, "killed": killed}


def run_command(number: int, label: str, cwd: Path, argv: list[str], timeout: int,
                evidence: Path, started: float, journal: Path) -> dict[str, object]:
    global ACTIVE
    if time.monotonic() - started > TOTAL_SECONDS:
        raise RuntimeError("total proof timeout")
    before_a, before_b = source_identity(ROOT / "round-a-source"), source_identity(ROOT / "round-b-source")
    began = utc(); monotonic = time.monotonic(); timed_out = False
    ACTIVE = subprocess.Popen(argv, cwd=cwd, env=PRODUCT_ENV, stdin=subprocess.DEVNULL,
                              stdout=subprocess.PIPE, stderr=subprocess.PIPE, shell=False)
    try:
        try:
            stdout, stderr = ACTIVE.communicate(timeout=timeout)
            cleanup = {"pid": ACTIVE.pid, "returncode": ACTIVE.returncode, "reaped": True,
                       "alive": False, "pipes_closed": False, "terminated": False, "killed": False}
        except subprocess.TimeoutExpired:
            timed_out = True; stdout, stderr, cleanup = reap(ACTIVE, True)
    finally:
        if ACTIVE is not None:
            for stream in (ACTIVE.stdout, ACTIVE.stderr):
                if stream is not None and not stream.closed:
                    stream.close()
            cleanup["pipes_closed"] = True
        ACTIVE = None
    stdout_path, stderr_path = evidence / f"commands/{number:03d}.stdout", evidence / f"commands/{number:03d}.stderr"
    write_exclusive(stdout_path, stdout); write_exclusive(stderr_path, stderr)
    after_a, after_b = source_identity(ROOT / "round-a-source"), source_identity(ROOT / "round-b-source")
    if before_a != after_a or before_b != after_b:
        raise RuntimeError("source drift")
    record = {"command_number": number, "label": label, "argv": argv, "cwd": str(cwd),
              "environment": PRODUCT_ENV, "started_at": began, "finished_at": utc(),
              "elapsed_ms": round((time.monotonic() - monotonic) * 1000, 3),
              "exit_code": cleanup["returncode"], "signal": None if cleanup["returncode"] is None or cleanup["returncode"] >= 0 else -cleanup["returncode"],
              "timeout": timed_out, "stdout": {"path": stdout_path.relative_to(ROOT).as_posix(),
              "bytes": len(stdout), "sha256": sha256(stdout)}, "stderr": {"path": stderr_path.relative_to(ROOT).as_posix(),
              "bytes": len(stderr), "sha256": sha256(stderr)}, "source_before": {"round_a": before_a, "round_b": before_b},
              "source_after": {"round_a": after_a, "round_b": after_b}, "cleanup": cleanup}
    descriptor = os.open(journal, os.O_WRONLY | os.O_APPEND | getattr(os, "O_NOFOLLOW", 0))
    try:
        os.write(descriptor, line(record)); os.fsync(descriptor)
    finally:
        os.close(descriptor)
    if timed_out or cleanup["returncode"] != 0 or TERMINATING is not None:
        raise RuntimeError(f"command failed: {number}")
    return record


def validate_success(evidence: Path) -> dict[str, object]:
    summary_bytes = (evidence / "commands/001.stdout").read_bytes()
    if not summary_bytes.endswith(b"\n") or summary_bytes.count(b"\n") != 1:
        raise RuntimeError("database summary framing")
    summary = json.loads(summary_bytes)
    categories = ["committed_precondition_event_transaction", "outbox_rollback_no_event", "source_denial_no_db",
                  "identical_replay", "changed_replay_conflict", "concurrent_insert", "claim_conflict",
                  "unknown_effect_reconcile", "dead_letter_immutable", "two_tenant_isolation"]
    if (summary.get("cases_total") != 160 or summary.get("passed") != 160 or summary.get("failed") != 0
            or summary.get("category_counts") != {name: 16 for name in categories}
            or summary.get("category_passes") != {name: 16 for name in categories}
            or summary.get("category_failures") != {name: 0 for name in categories}):
        raise RuntimeError("database aggregate mismatch")
    expected_construction_formula = {
        "initial_main_database": 1,
        "committed_precondition": 16,
        "rollback": 16,
        "source_denial": 8,
        "identical_replay": 32,
        "changed_replay": 32,
        "concurrent_insert": 32,
        "claim_conflict": 16,
        "unknown_effect_reconciliation": 16,
        "dead_letter_immutable": 16,
        "two_tenant_isolation": 16,
    }
    construction_formula = summary.get("database_construction_formula")
    counters = summary.get("counters")
    maxima = summary.get("maxima")
    if (construction_formula != expected_construction_formula
            or sum(expected_construction_formula.values()) != 201
            or not isinstance(counters, dict) or not isinstance(maxima, dict)
            or summary.get("expected_database_constructions") != 201
            or summary.get("final_database_constructions") != 201
            or counters.get("database_constructions") != 201
            or maxima.get("database_constructions") != 201
            or len({summary.get("expected_database_constructions"),
                    summary.get("final_database_constructions"),
                    counters.get("database_constructions"),
                    maxima.get("database_constructions")}) != 1):
        raise RuntimeError("database construction aggregate mismatch")
    ledger = evidence / "case-ledger.jsonl"
    if len(ledger.read_bytes().splitlines()) != 160 or digest(ledger) != summary["case_ledger_sha256"]:
        raise RuntimeError("case ledger mismatch")
    database = ROOT / "db/g3-002-a2.sqlite"
    if database.stat().st_size > 16 * 1024 * 1024 or digest(database) != summary["database_sha256"]:
        raise RuntimeError("database identity/size mismatch")
    companions = [path.name for path in database.parent.iterdir() if path.name != database.name]
    if companions:
        raise RuntimeError("lingering SQLite companion")
    rounds = {}
    for label, validator_number, test_number in (("round-a", 9, 10), ("round-b", 18, 19)):
        validator = (evidence / f"commands/{validator_number:03d}.stdout").read_text("utf-8")
        tests = (evidence / f"commands/{test_number:03d}.stdout").read_text("utf-8")
        if not validator.startswith("G3_002_VALIDATION=") or '"semantic_cases":"32/32"' not in validator:
            raise RuntimeError(f"{label} validator mismatch")
        required = ("ℹ tests 37", "ℹ pass 37", "ℹ fail 0", "ℹ cancelled 0", "ℹ skipped 0", "ℹ todo 0")
        if any(item not in tests for item in required):
            raise RuntimeError(f"{label} tests mismatch")
        rounds[label] = {"validator_sha256": sha256(validator.encode()), "tests_sha256": sha256(tests.encode()),
                         "semantic_cases": "32/32", "tests": 37, "pass": 37, "fail": 0}
    return {"summary": summary, "rounds": rounds, "database": {"path": database.relative_to(ROOT).as_posix(),
            "bytes": database.stat().st_size, "sha256": digest(database), "companions": []}}


def evidence_rows(evidence: Path) -> bytes:
    excluded = {ROOT / "terminal", ROOT / "terminal-staging"}
    rows = []
    for directory, dirs, files in os.walk(ROOT, topdown=True, followlinks=False):
        current = Path(directory)
        dirs[:] = sorted([name for name in dirs if current / name not in excluded], key=os.fsencode)
        for name in sorted(files, key=os.fsencode):
            path = current / name
            if any(parent in path.parents for parent in excluded) or path.name == "evidence-manifest.jsonl":
                continue
            metadata = path.lstat()
            if stat.S_ISLNK(metadata.st_mode) or not stat.S_ISREG(metadata.st_mode):
                raise RuntimeError("special evidence entry")
            data = path.read_bytes()
            rows.append({"path": path.relative_to(ROOT).as_posix(), "mode": format(stat.S_IMODE(metadata.st_mode), "03o"),
                         "bytes": len(data), "sha256": sha256(data)})
    rows.sort(key=lambda row: os.fsencode(row["path"]))
    return b"".join(line(row) for row in rows)


def seal(decision: str, state: dict[str, object], failure: str | None,
         execution_binding: dict[str, object], *, interrupt_before_rename: bool = False) -> None:
    terminal_stage, terminal = ROOT / "terminal-staging", ROOT / "terminal"
    terminal_stage.mkdir(mode=0o755)
    evidence_manifest = evidence_rows(ROOT / "evidence")
    evidence_path = terminal_stage / "evidence-manifest.jsonl"
    write_exclusive(evidence_path, evidence_manifest)
    evidence_identity = {"path": "evidence-manifest.jsonl", "bytes": len(evidence_manifest),
                         "sha256": sha256(evidence_manifest)}
    raw_result = {
        "schema": "G3-002-A2-RAW-PROOF-RESULT/v1",
        "attempt": ATTEMPT,
        "consumed": True,
        "execution_binding": execution_binding,
        "decision": decision,
        "preserved_state": state,
        "failure": failure,
        "effects": state.get("effects", {}),
        "evidence_manifest": evidence_identity,
    }
    raw_result_bytes = canonical(raw_result)
    raw_result_path = terminal_stage / "raw-proof-result.canonical.json"
    write_exclusive(raw_result_path, raw_result_bytes)
    raw_identity = {
        "schema": "G3-002-A2-RAW-PROOF-IDENTITY/v1",
        "raw_result_utf8_bytes": len(raw_result_bytes),
        "raw_result_sha256": sha256(raw_result_bytes),
        "execution_binding": execution_binding,
    }
    raw_identity_bytes = canonical(raw_identity)
    raw_identity_path = terminal_stage / "raw-proof-identity.canonical.json"
    write_exclusive(raw_identity_path, raw_identity_bytes)
    rows = [
        {"path": path.name, "bytes": path.stat().st_size, "sha256": digest(path)}
        for path in (evidence_path, raw_result_path, raw_identity_path)
    ]
    readback = {
        "path": "@execution-readback",
        "execution_dispatch": {
            "bytes": execution_binding["execution_dispatch_utf8_bytes"],
            "sha256": execution_binding["execution_dispatch_sha256"],
        },
        "candidate_binding": {
            "bytes": execution_binding["candidate_binding_utf8_bytes"],
            "sha256": execution_binding["candidate_binding_sha256"],
        },
    }
    transport_bytes = b"".join(line(row) for row in rows + [readback])
    transport_path = terminal_stage / "transport-manifest.jsonl"
    write_exclusive(transport_path, transport_bytes)
    if interrupt_before_rename:
        raise RuntimeError("FORCED_PRE_RENAME_INTERRUPTION")
    os.replace(terminal_stage, terminal)
    terminal_state = {
        "schema": "G3-002-A2-TERMINAL/v1",
        "decision": decision,
        "terminal": "terminal",
        "raw_result_sha256": digest(terminal / "raw-proof-result.canonical.json"),
        "raw_proof_identity_sha256": digest(terminal / "raw-proof-identity.canonical.json"),
        "transport_manifest_sha256": digest(terminal / "transport-manifest.jsonl"),
        "execution_readback_sha256": sha256(line(readback)),
        "failure": failure,
        "packet_id": execution_binding["packet_id"],
        "dispatch_nonce": execution_binding["dispatch_nonce"],
        "dedupe_key": execution_binding["dedupe_key"],
        "input_manifest_hash": execution_binding["input_manifest_hash"],
        "execution_dispatch_utf8_bytes": execution_binding["execution_dispatch_utf8_bytes"],
        "execution_dispatch_sha256": execution_binding["execution_dispatch_sha256"],
        "candidate_binding_utf8_bytes": execution_binding["candidate_binding_utf8_bytes"],
        "candidate_binding_sha256": execution_binding["candidate_binding_sha256"],
    }
    atomic(ROOT / "terminal-state.canonical.json", canonical(terminal_state))


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--execution-dispatch", type=Path, required=True)
    parser.add_argument("--execution-dispatch-sha256", required=True)
    parser.add_argument("--candidate-binding", type=Path, required=True)
    parser.add_argument("--candidate-binding-sha256", required=True)
    args = parser.parse_args()
    install_signals(); verify_runtime()
    if (ROOT / "A2-CONSUMED.json").exists() or (ROOT / "terminal-state.canonical.json").exists():
        raise SystemExit("A2 already consumed or terminal")
    execution_binding = validate_execution_binding(
        args.execution_dispatch, args.execution_dispatch_sha256,
        args.candidate_binding, args.candidate_binding_sha256)
    for source in (ROOT / "round-a-source", ROOT / "round-b-source"):
        source_identity(source)
    inventory.main if False else None
    consumed = {"schema": "G3-002-A2-CONSUMED/v1", "attempt": ATTEMPT, "consumed_at": utc(),
                "execution_dispatch_sha256": args.execution_dispatch_sha256,
                "candidate_binding_sha256": args.candidate_binding_sha256,
                "preparation_manifest_sha256": digest(ROOT / "preparation-manifest.jsonl")}
    write_exclusive(ROOT / "A2-CONSUMED.json", line(consumed), 0o444)
    if json.loads((ROOT / "A2-CONSUMED.json").read_bytes()) != consumed:
        raise SystemExit("consumption readback failed")
    evidence = ROOT / "evidence"; (evidence / "commands").mkdir(parents=True, mode=0o755)
    (ROOT / "db").mkdir(mode=0o700)
    journal = evidence / "command-journal.jsonl"; write_exclusive(journal, b"")
    started = time.monotonic(); commands = []; failure = None; proof = None
    try:
        rounds = {}
        for number, (label, cwd, argv, timeout) in enumerate(command_plan(evidence), start=1):
            rounds.setdefault(label, time.monotonic())
            if label.startswith("round") and time.monotonic() - rounds[label] > ROUND_SECONDS:
                raise RuntimeError(f"{label} timeout")
            commands.append(run_command(number, label, cwd, argv, timeout, evidence, started, journal))
        if len(commands) != 19:
            raise RuntimeError("exact command count mismatch")
        proof = validate_success(evidence)
        decision = "LOCAL_DB_PROOF_PASS"
    except BaseException as error:
        failure = f"{type(error).__name__}:{error}"
        decision = "LOCAL_DB_PROOF_FAIL"
    state = {"attempt": ATTEMPT, "attempt_consumed": True, "execution_binding": execution_binding,
             "source_round_a": source_identity(ROOT / "round-a-source"),
             "source_round_b": source_identity(ROOT / "round-b-source"), "commands": commands,
             "proof": proof, "failure": failure, "elapsed_seconds": time.monotonic() - started,
             "effects": {"github": 0, "network": 0, "provider": 0, "customer": 0,
                         "production": 0, "staging": 0, "spend_usd": 0}}
    seal(decision, state, failure, execution_binding)
    raise SystemExit(0 if decision == "LOCAL_DB_PROOF_PASS" else 1)


if __name__ == "__main__":
    main()
