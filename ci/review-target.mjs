// Preserve reviewed predecessors. New work belongs on one default-targeting PR.
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export function reviewTarget({base, expected, sameTree, alreadyIntegrated}) {
  if (!expected || base !== expected) throw Error('Target the repository default directly. Finish an outstanding dependency before opening its successor.');
  if (alreadyIntegrated || sameTree) throw Error('No new source to review. This work is already included or has the same tree.');
}

export function checkPullRequest(env=process.env) {
  if (env.GITHUB_EVENT_NAME !== 'pull_request') return;
  // GitHub checks out the proposed merge on pull_request. HEAD^1 is its exact target.
  const tree = rev => execFileSync('git',['rev-parse', '--verify', rev+'^{tree}'],{encoding:'utf8'}).trim();
  reviewTarget({base:env.GITHUB_BASE_REF,expected:'Veroxa',sameTree:tree('HEAD')===tree('HEAD^1')});
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] === '--ci') checkPullRequest();
  else {
    // Offline check before creating a PR. Use current remote-tracking refs after fetching.
    const [expected,base] = process.argv.slice(2);
    if (!expected || !base || process.argv.length !== 4) throw Error('Usage: node ci/review-target.mjs <default-branch> <target-branch>');
    execFileSync('git',['check-ref-format','refs/heads/'+expected]);
    const commit=ref=>execFileSync('git',['rev-parse','--verify',ref+'^{commit}'],{encoding:'utf8'}).trim();
    const parent = commit('refs/remotes/origin/'+expected);
    const head = commit('HEAD');
    const common = execFileSync('git',['merge-base',parent,head],{encoding:'utf8'}).trim();
    const changes=execFileSync('git',['diff','--name-only',common,head,'--'],{encoding:'utf8'});
    const tree = rev => execFileSync('git',['rev-parse','--verify',rev+'^{tree}'],{encoding:'utf8'}).trim();
    reviewTarget({expected,base,alreadyIntegrated:common===head,sameTree:!changes.trim() || tree(parent)===tree(head)});
    console.log('New work for '+base+' at '+head+'. Check for an existing PR before opening one.');
  }
}
