# Capture preflight safety checkpoint

This is an inert, forward source candidate derived from PR143 commit
`3590acca4849892fbe6c34b5b83ad1a1be4357c3`, under
`docs/evidence/g3-002-a2-r3-source-candidate/archived-source/`.
The archive is not edited or executed. Nothing imports this new candidate from
an active runner, workflow or production path.

## Exact change and compatibility

`capture_no_shell` retains the legacy positional binding and keyword names.
It validates the existing closed binding, then raises
`UnsupportedContainmentError` before subprocess creation, clock/resource
callbacks or filesystem effects. There is no success return, capability flag,
injected-backend escape hatch or unbounded fallback. The unsupported-platform
resource import also fails toward this gate. Callers must treat the exception
as pre-execution refusal, not a completed invocation or v3 terminal package.

The legacy terminal schema requires an actual invocation and cannot truthfully
represent this refusal. It is intentionally not fabricated or amended here.
The unchanged terminal-contract module is copied solely to preserve helper
imports; canonicalization, stream records, terminal construction and atomic
preservation functions remain unchanged. No runtime usage or resource-enforcement
claim is made. No numerical resource defaults are invented.

## What remains blocked

Full execution-capability repair is **not complete**. This checkpoint removes
the unsafe execution route from this forward candidate; it does not implement
bounded streaming or process-tree execution. No stream/process-group improvement
is claimed. A future independently reviewed change needs a closed numerical
contract and externally enforced capabilities covering:

- per-invocation aggregate memory and process/thread counts;
- aggregate CPU budget, with an explicitly supported enforcement model;
- total writable-storage budget and filesystem scope, not just one file's size;
- wall deadline and complete descendant termination, including escaped sessions;
- bounded stdout/stderr collection and exact handling of overflow/truncation;
- confinement that the workload cannot escape, with action-time verified binding.

POSIX rlimits are not a complete substitute. `RLIMIT_FSIZE` limits individual
files; CPU/address-space limits are per process. Process groups do not contain
children that start another session. Cgroup CPU bandwidth limits alone are not
a lifetime aggregate CPU budget. File presence alone never proves containment.
See [Python resource documentation](https://docs.python.org/3/library/resource.html)
and [Linux cgroup v2 documentation](https://www.kernel.org/doc/html/latest/admin-guide/cgroup-v2.html).

Read-only inspection of this source workspace found Linux, uid 1000,
`/proc/self/cgroup` equal to `0::/`, and no `/sys/fs/cgroup` directory or exposed
cgroup control files. No OS settings, permissions or limits were changed.
This observation is workspace-specific and is not a claim about other executors.

The authoritative recovery HOLD remains
[issue 142 comment 6089585990](https://github.com/farazmunirgohar-vxa/Veroxa-2.2/issues/142#issuecomment-6089585990).
Its original runner budget remains exhausted (1 used, 0 remaining); A2 remains
absent/unconsumed and database proof NOT_RUN. Saving this checkpoint is not
adoption, permission reconciliation, runner authority or closure of that HOLD.

## Reproduce and save

Run only these local synthetic regressions:

    python -B -m unittest discover -s tools/recovery-capture/tests -v

They execute no child process and use no runner, Node, database, provider,
customer data, network, privilege change or hosted workflow. This is focused
preflight coverage, not a full project pass or runtime containment proof.

Follow the save/restore pattern from PR145 commit
`43a04cf1330129a7430933d35b3b2362f6650b2d`: snapshot explicit files, verify,
restore to a fresh directory, rerun these tests, then save the exact reviewed
source/evidence through a separately authorized private branch/draft PR and
verify commit/tree/file bytes by authenticated GitHub readback. Until that
readback, this is a local unpublished checkpoint. No dependent execution is
permitted by this helper or document.
