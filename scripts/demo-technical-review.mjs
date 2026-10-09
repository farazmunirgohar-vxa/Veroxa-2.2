import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createSyntheticReviewDemo, DEMO_BYTES} from '../product-os/processing/synthetic-review-demo.mjs';

// One bounded manually invoked demonstration. No listener, timers or child process.
const directory = process.argv[2] ? path.resolve(process.argv[2]) : mkdtempSync(path.join(tmpdir(), 'veroxa-review-demo-'));
let demo = createSyntheticReviewDemo({directory});
try {
  console.log(demo.banner);
  const upload = demo.upload({operation_id: 'manual-upload-0001', bytes: DEMO_BYTES});
  const input = {binding: upload.binding, expected_verification_attempt: upload.verification_attempt,
    expected_decision_version: 0, operation_id: 'manual-approve-0001', decision: 'APPROVE_TECHNICAL', reason: ''};
  const first = demo.decide(input);
  demo.close(); demo = createSyntheticReviewDemo({directory});
  const duplicate = demo.decide(input);
  let conflict;
  try {demo.decide({...input, decision: 'REJECT_TECHNICAL', reason: 'Use a different original.'});}
  catch (error) {conflict = error.code;}
  const rejected = demo.decide({...input, expected_decision_version: 1, operation_id: 'manual-reject-0001',
    decision: 'REJECT_TECHNICAL', reason: 'Synthetic Team requests a different original.'});
  console.log(JSON.stringify({directory, binding: upload.binding, initial_status: first.technical_status,
    duplicate_after_reopen: duplicate.idempotent, conflicting_retry: conflict,
    final_status: rejected.technical_status, history: demo.read(upload.binding).history,
    limitations: 'Signature bytes only; no decoded image, generated content, content review, publishing or UI.'}, null, 2));
} finally {demo.close();}
