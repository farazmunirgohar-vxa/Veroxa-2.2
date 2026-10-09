# Small local recovery checkpoints

Fresh helper rebuilt on 2026-10-09 after the earlier ephemeral workspace files were lost.
This is new source with new tests and identities. It does not recover earlier source bytes
or reuse earlier verification claims. Only Python standard library is required. No network,
credentials, dependencies, remote writes, providers, scheduler or release engine is included.

## Save one small verified change before depending on it

1. Test the exact source files.
2. Make an explicit-file snapshot, verify it, restore into a new directory, then rerun tests.
3. Save those exact source files and test evidence to the authorized GitHub branch and draft
   pull request. Do not merge or deploy without separate authorization.
4. Read the saved commit, tree, and files back through the authenticated GitHub connection.
   Compare every file's bytes and hash with this checkpoint. Keep repository, commit, tree,
   file blob identities and test-log identities in the publication evidence.
5. Begin dependent implementation only after that authenticated readback succeeds. When
   approval, saving or readback is blocked, stop dependent work and report it immediately.

A local archive, local hash or local Git commit cannot establish remote durability. The
script always emits `publication_state: UNPUBLISHED` and `dependent_work_allowed: false`.
There is no argument that can promote those fields. GitHub publication is a separate,
authenticated action performed outside this helper. An approved save without successful
readback is still pending. This helper does not enforce actions outside its own commands.

## Reproduce

Run from this three-file candidate's root. Use new output names for each changed candidate.

```
python -B -m unittest discover -s tests -v
python -B tools/checkpoint.py snapshot --root . --output checkpoint.zip CHECKPOINT-README.md tools/checkpoint.py tests/test_checkpoint.py
python -B tools/checkpoint.py verify checkpoint.zip
python -B tools/checkpoint.py restore checkpoint.zip clean-restore
python -B tools/checkpoint.py verify-directory clean-restore
python -B -m unittest discover -s clean-restore/tests -v
python -B tools/checkpoint.py status checkpoint.zip
```

ZIP is an internal recovery format, not user delivery. The user-facing deliverable is the
GitHub source and draft pull request. Do not upload the archive as a substitute for source.

## What is checked

- Explicit source-file selection; exact bytes, SHA-256 and byte counts
- Canonical manifest, deterministic archive timestamps and sorted file entries
- Clean restore followed by full manifest comparison
- Missing, modified, duplicate or unexpected files fail verification
- Unsafe paths and symlinks are rejected; existing archive/destination is never overwritten
- Successful local checks never imply remote publication or permit dependent work

Original source bytes are preserved without normalization. Failed evidence is retained;
make a new candidate for a repair rather than overwriting an earlier checkpoint. Source
read races, filesystem crashes and hostile concurrent filesystem changes are not covered.
Use small trusted source bundles only; this is not a general untrusted archive service or
production backup system. The whole archive is read into memory for verification.

No production readiness, security clearance, browser validation or product workflow is
established. This helper cannot keep an ephemeral executor alive or guarantee persistence
on its disk. The durable safety step is the separate verified GitHub save, performed before
more work depends on these files.
