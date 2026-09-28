# G2-003 proof2 source recovery

Status: inert source. Issue #129 comment 5877414358 admits this serial repair;
proof1 run 36475130118 is FAILED and its ref cannot be reused.
The frozen 474-file predecessor is commit
`95637de7399171cb7bdf4c9bda14f6cb71258911`, tree
`c740bfcf3d7e7f66fa652e0c63affec735f01d9b`, manifest
`3f136466ffee89b4e5f043cd229324e7570d369856b42ec5b71e9ef04af0109b`.
Only the truth migration's epoch conversion is edited; eight new source paths
supply the new proof route. All other predecessor blobs remain frozen.

The suspected fault is a one-second mismatch between PostgreSQL's rounded
numeric-to-bigint cast and Node's floored epoch. This is plausible, not a proven
explanation of the failed proof1 child. The new SQL proof checks a deterministic
fractional-second sample and confirms the installed conditional append uses
`floor`. The new child reports bounded stage and error classifications if it
fails, with no claim, source, credential or user content. The parent records only
that bounded classification and hashed output while preserving failure exit and
cleanup. The source still cannot claim SQL, API or runtime PASS.

The new dormant workflow is limited to a first exact marker push on
`runtime/g2-003-disposable-proof2-20260928`. A separate independent review,
owner issue comment/readback, absence and run-count checks, and $0 billing
preflight are required before marker and ref publication. No rerun or dispatch,
Supabase/project/provider/customer/production/public output, or default merge is
included. The trusted ingestion and Team role gaps remain open; ARCH-TRUTH and
founder progress remain pending at 3/20.
