/** Finds the commit that broke a test, trying it on old commits in a temporary worktree. */
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { runFiles } from './adapters.js';
import { bad } from './local.js';

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

/** @returns {Promise<{commit: string, subject: string, at: string, checkMs: number, tried: number, skipped: number}>} */
export async function bisect({ config, test, good, bad: broken = 'HEAD', log = () => {} }) {
  const { root, suites, policy } = config, file = test.split(' > ')[0], named = test.includes(' > ');
  const suite = suites.find(s => s.files.includes(file));
  if (!suite) throw new Error(`No suite has the file ${file}`);
  const commit = ref => git(root, 'rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`);
  const [from, to] = [commit(good), commit(broken)];
  const commits = [from, ...git(root, 'rev-list', '--reverse', '--first-parent', `${from}..${to}`).split('\n').filter(Boolean)];
  if (commits.length < 2) throw new Error(`${broken} is not after ${good}`);
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'cici-bisect-'))), work = join(dir, 'work');
  git(root, 'worktree', 'add', '--quiet', '--detach', work, to);
  let checkMs = null, skipped = 0;
  try {
    if (existsSync(join(root, 'node_modules')) && !existsSync(join(work, 'node_modules'))) symlinkSync(join(root, 'node_modules'), join(work, 'node_modules'));
    // Today's test on yesterday's code: the test may be newer than the problem.
    const today = join(dir, 'test-file');
    copyFileSync(join(work, file), today);
    const fails = async sha => {
      git(work, 'checkout', '--quiet', '--force', '--detach', sha);
      mkdirSync(dirname(join(work, file)), { recursive: true });
      copyFileSync(today, join(work, file));
      const { results, ms } = await runFiles({ root: work, suite, files: [file], timeout: policy.fileTimeoutMs, parallel: 1 });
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
    const [at, subject] = git(root, 'show', '-s', '--format=%cI%n%s', commits[high]).split('\n');
    return { commit: commits[high], after: commits[low], exact: high - low === 1, at, subject, checkMs, skipped };
  } finally {
    try { git(root, 'worktree', 'remove', '--force', work); } catch { /* the folder goes anyway */ }
    rmSync(dir, { recursive: true, force: true });
  }
}
