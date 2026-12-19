import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewTarget,checkPullRequest} from './review-target.mjs';
const change={base:'Veroxa',expected:'Veroxa',sameTree:false,alreadyIntegrated:false};
test('one new change can target the default branch',()=>reviewTarget(change));
test('a stack is rejected even if it contains new code',()=>assert.throws(()=>reviewTarget({...change,base:'earlier-draft'})));
test('an already incorporated PR head is rejected',()=>assert.throws(()=>reviewTarget({...change,alreadyIntegrated:true})));
test('a content-identical merge is rejected',()=>assert.throws(()=>reviewTarget({...change,sameTree:true})));
test('direct default checks are distinct from pull requests',()=>checkPullRequest({GITHUB_EVENT_NAME:'push'}));
