#!/usr/bin/env python3
"""One no-shell capture and atomic terminal-preservation route for A2.

Importing this module is inert.  `capture_no_shell` is the sole subprocess
producer.  `preserve_atomic` validates exact captured bytes and creates one
self-contained canonical terminal file by an atomic no-overwrite hard-link.
"""

from __future__ import annotations

import base64
import hashlib
import json
import os
import resource
import subprocess
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable

from worker_terminal_contract import MINIMAL_ENVIRONMENT, validate_binding, validate_terminal_source


def canonical(value: object) -> bytes:
    return json.dumps(value, ensure_ascii=True, allow_nan=False, sort_keys=True,
                      separators=(",", ":")).encode("ascii")


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def utc_text(value: datetime) -> str:
    if value.tzinfo is None or value.utcoffset() is None:
        raise ValueError("wall clock must be timezone-aware")
    return value.astimezone(timezone.utc).isoformat(timespec="microseconds").replace("+00:00", "Z")


def stream_record(payload: bytes) -> dict[str, object]:
    return {
        "base64": base64.b64encode(payload).decode("ascii"),
        "bytes": len(payload),
        "sha256": hashlib.sha256(payload).hexdigest(),
    }


def capture_no_shell(
    binding: dict[str, object],
    *,
    popen_factory: Callable[..., object] = subprocess.Popen,
    monotonic_ns: Callable[[], int] = time.monotonic_ns,
    wall_clock: Callable[[], datetime] = utc_now,
    rusage_reader: Callable[[int], object] = resource.getrusage,
) -> tuple[dict[str, object], bytes, bytes]:
    """Run exactly one bound argv with one exact environment and capture it."""

    checked_binding, argv = validate_binding(binding)
    environment = dict(MINIMAL_ENVIRONMENT)
    before = rusage_reader(resource.RUSAGE_CHILDREN)
    started_at = wall_clock()
    monotonic_started_ns = monotonic_ns()
    process = popen_factory(
        argv,
        cwd=checked_binding["cwd"],
        env=environment,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        shell=False,
    )
    try:
        stdout_bytes, stderr_bytes = process.communicate(timeout=checked_binding["timeout_seconds"])
    except subprocess.TimeoutExpired:
        process.terminate()
        try:
            stdout_bytes, stderr_bytes = process.communicate(timeout=5)
        except subprocess.TimeoutExpired:
            process.kill()
            stdout_bytes, stderr_bytes = process.communicate(timeout=5)
    monotonic_ended_ns = monotonic_ns()
    ended_at = wall_clock()
    after = rusage_reader(resource.RUSAGE_CHILDREN)

    if not isinstance(stdout_bytes, bytes) or not isinstance(stderr_bytes, bytes):
        raise RuntimeError("captured streams must be bytes")
    returncode = process.returncode
    if type(returncode) is not int:
        raise RuntimeError("captured process has no terminal return code")
    exit_code = returncode if returncode >= 0 else None
    signal = -returncode if returncode < 0 else None
    elapsed_ns = monotonic_ended_ns - monotonic_started_ns
    if elapsed_ns < 0:
        raise RuntimeError("monotonic clock reversed")

    invocation = {
        "argv": argv,
        "binding": checked_binding,
        "cwd": checked_binding["cwd"],
        "elapsed_ns": elapsed_ns,
        "elapsed_seconds": elapsed_ns / 1_000_000_000,
        "ended_at": utc_text(ended_at),
        "environment": environment,
        "exit_code": exit_code,
        "monotonic_ended_ns": monotonic_ended_ns,
        "monotonic_started_ns": monotonic_started_ns,
        "resource_usage": {
            "maximum_resident_set_kib": max(0, int(after.ru_maxrss) - int(before.ru_maxrss)),
            "source": "RUSAGE_CHILDREN_DELTA",
            "system_cpu_seconds": round(max(0.0, float(after.ru_stime) - float(before.ru_stime)), 9),
            "user_cpu_seconds": round(max(0.0, float(after.ru_utime) - float(before.ru_utime)), 9),
        },
        "signal": signal,
        "started_at": utc_text(started_at),
        "stderr": stream_record(stderr_bytes),
        "stdout": stream_record(stdout_bytes),
    }
    return invocation, stdout_bytes, stderr_bytes


def build_terminal(
    invocation: dict[str, object],
    *,
    result: dict[str, object],
    budgets: dict[str, object],
    effects: dict[str, object],
) -> dict[str, object]:
    return {
        "budgets": budgets,
        "effects": effects,
        "invocation": invocation,
        "ownership": "RELEASED_AFTER_RETURN",
        "result": result,
        "schema": "G3-002-A2-WORKER-ATOMIC-TERMINAL/v3",
        "successor": "fresh independent final verifier of exact frozen terminal evidence",
        "task_state_claim": "NONE",
    }


def preserve_atomic(path: Path, terminal: dict[str, object], *, stdout_bytes: bytes,
                    stderr_bytes: bytes) -> dict[str, object]:
    """Validate and preserve one self-contained terminal object without overwrite."""

    checked = validate_terminal_source(terminal, stdout_bytes=stdout_bytes, stderr_bytes=stderr_bytes)
    payload = canonical(checked)
    parent = path.parent.resolve(strict=True)
    final = parent / path.name
    if final != path.absolute() or final.suffix != ".json":
        raise ValueError("terminal destination must be an absolute canonical JSON path")
    temporary = parent / f".{path.name}.tmp-{os.getpid()}-{time.monotonic_ns()}"
    flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0)
    descriptor = os.open(temporary, flags, 0o600)
    try:
        view = memoryview(payload)
        while view:
            written = os.write(descriptor, view)
            if written < 1:
                raise OSError("short terminal write")
            view = view[written:]
        os.fsync(descriptor)
    finally:
        os.close(descriptor)
    try:
        os.link(temporary, final, follow_symlinks=False)
        directory = os.open(parent, os.O_RDONLY | getattr(os, "O_DIRECTORY", 0))
        try:
            os.fsync(directory)
        finally:
            os.close(directory)
    finally:
        temporary.unlink(missing_ok=True)
    reread = final.read_bytes()
    if reread != payload:
        raise RuntimeError("terminal atomic readback mismatch")
    decoded = json.loads(reread)
    validate_terminal_source(decoded, stdout_bytes=stdout_bytes, stderr_bytes=stderr_bytes)
    return {
        "bytes": len(reread),
        "path": str(final),
        "sha256": hashlib.sha256(reread).hexdigest(),
    }
