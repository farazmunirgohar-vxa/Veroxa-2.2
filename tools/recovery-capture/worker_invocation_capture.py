#!/usr/bin/env python3
"""Fail-closed forward candidate for the archived A2 capture helper.

Importing is inert. capture_no_shell cannot execute until a separately reviewed
aggregate-containment implementation and closed numerical contract exist.
The archived source and historical terminal schema remain unchanged.
"""

from __future__ import annotations

import base64
import hashlib
import json
import os
try:
    import resource
except ImportError:  # Unsupported platforms must still reach the closed gate.
    resource = None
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


class UnsupportedContainmentError(RuntimeError):
    """Pre-execution refusal; no invocation or terminal evidence is produced."""


def require_aggregate_containment() -> None:
    """Fail closed, even when a host happens to expose cgroup files.

    File presence, process groups, per-process rlimits and after-the-fact usage
    do not establish the missing aggregate execution contract. There is no
    boolean override or injected backend that can admit execution here.
    """
    raise UnsupportedContainmentError(
        "Execution blocked before Popen: reviewed per-invocation aggregate "
        "containment and numerical stream/CPU/memory/storage/process/descendant "
        "limits are not implemented. No runner invocation was started."
    )


def capture_no_shell(
    binding: dict[str, object],
    *,
    popen_factory: Callable[..., object] = subprocess.Popen,
    monotonic_ns: Callable[[], int] = time.monotonic_ns,
    wall_clock: Callable[[], datetime] = utc_now,
    rusage_reader: Callable[[int], object] | None = (
        resource.getrusage if resource is not None else None
    ),
) -> tuple[dict[str, object], bytes, bytes]:
    """Validate the legacy call, then refuse before any execution-side effect.

    Parameters are retained for call compatibility. No callback is invoked.
    This deliberately replaces the unsafe unbounded execution path rather than
    retaining a dormant fallback that a capability probe could enable.
    """
    validate_binding(binding)
    require_aggregate_containment()
    # No execution path exists, even if a caller accidentally replaces the gate.
    raise UnsupportedContainmentError("No aggregate-contained execution backend")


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
