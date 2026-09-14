# Runtime011 lease-race harness recovery

Runtime011 is preserved as a consumed, terminal failed run. Its two task-lease contenders were launched 1,429 ms apart because the CTRL-004 preload synchronously performs a fresh authority read before every `spawn`. The inherited race fixture requested only a one-second lease, so the second contender arrived after database expiry and correctly exercised same-attempt takeover instead of live-overlap denial. Both commands exited zero. This does not establish a defect in the accepted coordinator SQL.

The forward repair leaves all product migrations and lease exclusion semantics unchanged. The two race-only SQL branches now consume an explicit `lease_race_seconds` value. The harness supplies ten seconds, checks the captured launch timestamps fail closed unless at least three seconds of overlap budget remain, and waits through the winning lease before later same-task checks. Runtime011's captured 1,429 ms skew now leaves 8,571 ms of intended overlap.

The regression replays the exact captured timestamps, proves the former one-second setting is rejected, proves the ten-second setting passes, checks the boundary and malformed timestamp cases, binds both SQL fixtures to the explicit duration, and binds the post-race expiry wait. Exact prior bytes and the Runtime011 root-cause record are retained beside this note.

This is an inert candidate only. It contains no CTRL-004 workflow, grant, hosted run, branch update, SQL execution, acceptance, merge, deployment, customer or legacy access, or spend.
