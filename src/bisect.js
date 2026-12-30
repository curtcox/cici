/** Finds the commit that broke a test, trying it on old commits in a temporary worktree. */
import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { runFiles } from './adapters.js';
import { commitOf } from './commits.js';
import { withCheckout } from './checkout.js';
import { git, lines } from './git.js';
import { bad } from './outcomes.js';

/** @returns {Promise<{commit: string, after: string, exact: boolean, subject: string, at: string, checkMs: number, skipped: number}>} */
export async function bisect({ config, test, good, bad: broken = 'HEAD', signal, log = () => {} }) {
  const { root, suites, policy } = config, file = test.split(' > ')[0], named = test.includes(' > ');
  const suite = suites.find(s => s.files.includes(file));
  if (!suite) throw new Error(`No suite has the file ${file}`);
  const [from, to] = [commitOf(root, good), commitOf(root, broken)];
  // Other branches have changes of their own, and the first commit here that lacks one of them would be blamed.
  try { git(root, 'merge-base', '--is-ancestor', from, to); } catch { throw new Error(`${good} is not a commit that ${broken} is built on. Give one that is, such as their merge base`); }
  const commits = [from, ...lines(git(root, 'rev-list', '--reverse', '--first-parent', `${from}..${to}`))];
  if (commits.length < 2) throw new Error(`${broken} is not after ${good}`);
  let checkMs = null, skipped = 0;
  return withCheckout(root, to, async (work, dir) => {
    // Today's test on yesterday's code: the test may be newer than the problem. A suite that is only a command has no file.
    const today = join(dir, 'test-file'), hasFile = suite.adapter !== 'command';
    if (hasFile) copyFileSync(join(work, file), today);
    const fails = async sha => {
      git(work, 'checkout', '--quiet', '--force', '--detach', sha);
      if (hasFile) {
        mkdirSync(dirname(join(work, file)), { recursive: true });
        copyFileSync(today, join(work, file));
      }
      const { results, ms } = await runFiles({ root: work, suite, files: [file], timeout: policy.fileTimeoutMs, parallel: 1, signal });
      signal?.throwIfAborted();
      const mine = named ? results.filter(r => r.test === test) : results;
      // The test could not run at all here, so this commit says nothing.
      const answer = !mine.length || mine.every(r => r.outcome === 'error' || r.outcome === 'skipped') ? null : mine.some(bad);
      if (answer) checkMs = ms;
      log(`${sha.slice(0, 8)} ${answer === null ? 'no answer' : answer ? 'fails' : 'passes'}`);
      return answer;
    };
    if (await fails(from) !== false) throw new Error(`The test does not pass on ${good}, so there is no change to find`);
    if (await fails(to) !== true) throw new Error(`The test does not fail on ${broken}`);
    let low = 0, high = commits.length - 1;
    while (high - low > 1) {
      let mid = (low + high) >> 1, answer = await fails(commits[mid]);
      for (let next = mid + 1; answer === null && next < high; next++) { skipped++; answer = await fails(commits[mid = next]); }
      if (answer === null) break;
      if (answer) high = mid; else low = mid;
    }
    // A good commit from a branch that was merged isn't the one before any of these, so which of the two broke it is open.
    const exact = high - low === 1 && commitOf(root, `${commits[high]}^`) === commits[low];
    const [at, subject] = git(root, 'show', '-s', '--format=%cI%n%s', commits[high]).split('\n');
    return { commit: commits[high], after: commits[low], exact, at, subject, checkMs, skipped };
  });
}
