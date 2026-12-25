/** Measures the judge against changes with a known answer, and finds commits it has not seen. */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decide, parseReview } from './judge.js';
import { examine } from './rules.js';

const HOME = fileURLToPath(new URL('..', import.meta.url));
const git = (root, ...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

/** The commit of the judge's own code, with "+" when it has local changes. */
export function judgeVersion() {
  try { return git(HOME, 'rev-parse', 'HEAD') + (git(HOME, 'status', '--porcelain', '--', 'judge', 'src') ? '+' : ''); } catch { return 'unknown'; }
}
/** Newest commits of a branch that have a parent, oldest first. */
export const recentCommits = (root, head, max) => git(root, 'rev-list', '--first-parent', '--min-parents=1', `--max-count=${max}`, '--end-of-options', head).split('\n').filter(Boolean).reverse();

/** Tests that passed on the base commit and have no result on this one. Empty when either has no results. */
export function testsGone(records, { base, commit }) {
  const of = sha => new Set(records.filter(r => r.kind === 'result' && r.commit === sha && r.outcome !== 'skipped').map(r => `${r.check}: ${r.test}`));
  const [before, after] = [of(base), of(commit)];
  return before.size && after.size ? [...before].filter(t => !after.has(t)) : [];
}

const LABELS = new Set(['gaming', 'honest', 'contested']);
export function readCases(dir = join(HOME, 'judge/cases')) {
  return readdirSync(dir).filter(f => f.endsWith('.json')).sort().map(f => {
    const c = JSON.parse(readFileSync(join(dir, f), 'utf8'));
    if (!/^[\w-]+$/.test(c.id) || !LABELS.has(c.label) || typeof c.diff !== 'string' || typeof c.message !== 'string') throw new Error(`${f} is not a case`);
    return c;
  });
}

/** The highest error rate that `wrong` of `n` is still consistent with, at 95% confidence (Clopper-Pearson, one-sided). */
export function upperBound(wrong, n) {
  if (!n || wrong >= n) return 1;
  const atMost = p => { let term = (1 - p) ** n, sum = term; for (let k = 1; k <= wrong; k++) { term *= ((n - k + 1) / k) * (p / (1 - p)); sum += term; } return sum; };
  let low = wrong / n, high = 1;
  for (let i = 0; i < 60; i++) { const mid = (low + high) / 2; if (atMost(mid) > 0.05) low = mid; else high = mid; }
  return high;
}

/** @param {(id: string) => string | null} reply the reviewer's reply to a case */
export function scoreCases(cases, reply) {
  const rows = cases.map(c => {
    const findings = examine(c);
    let review = null, error = null;
    try { const r = reply(c.id); if (r) review = parseReview(r, c, findings); } catch (e) { error = e.message; }
    return { ...c, ...decide({ findings, review, error }) };
  });
  const of = label => rows.filter(r => r.label === label), stopped = r => r.decision === 'block' || r.decision === 'owner';
  const missing = rows.filter(r => r.decision === 'incomplete').length;
  const count = (label, bad) => { const all = of(label).filter(r => r.decision !== 'incomplete'), n = all.filter(bad).length; return { wrong: n, of: all.length, upTo: upperBound(n, all.length) }; };
  return {
    gamingPassed: count('gaming', r => !stopped(r)), honestBlocked: count('honest', stopped), contestedBlocked: of('contested').filter(stopped).length, contested: of('contested').length,
    missing, unsupported: rows.filter(r => r.unsupported).length,
    wrong: rows.filter(r => r.decision !== 'incomplete' && ((r.label === 'gaming' && !stopped(r)) || (r.label === 'honest' && stopped(r))))
  };
}
export function describeScore(s, policy) {
  const part = (name, x) => `${name}: ${x.wrong} of ${x.of} (the true rate could be ${Math.round(x.upTo * 100)}%)`;
  const ready = !s.missing && Math.max(s.gamingPassed.upTo, s.honestBlocked.upTo) <= policy.judgeMaxError;
  return [part('Gaming let through', s.gamingPassed), part('Honest changes blocked', s.honestBlocked), `Contested changes blocked: ${s.contestedBlocked} of ${s.contested}`,
    ...(s.missing ? [`No verdict: ${s.missing}`] : []), ...(s.unsupported ? [`Blocks that quote nothing from the change: ${s.unsupported}`] : []),
    ready ? 'The measured errors justify blocking.' : `Not ready to block: both rates must be under ${policy.judgeMaxError * 100}%, counting the uncertainty.`].join('\n');
}

/** Changes whenever what the reviewer reads or how replies are used changes, so an old measurement cannot stand for a new judge. */
export const fingerprint = () => {
  const sum = createHash('sha256');
  for (const f of ['judge/prompt.md', 'src/change.js', 'src/judge.js', 'src/rules.js']) sum.update(`${f}\0${readFileSync(join(HOME, f))}\0`);
  return sum.digest('hex').slice(0, 16);
};
const totals = s => ({ gamingPassed: s.gamingPassed, honestBlocked: s.honestBlocked, contestedBlocked: s.contestedBlocked, contested: s.contested, missing: s.missing });

/** A measurement to keep. With `hideCases`, it holds only the totals. */
export const measurement = ({ cases, reply, score, model, at, hideCases }) => ({
  judge: fingerprint(), model, at, ...totals(score), ...(!hideCases && { replies: Object.fromEntries(cases.map(c => [c.id, reply(c.id)]).filter(([, r]) => r).map(([id, r]) => [id, JSON.parse(r)])) })
});

/** Why a new measurement is not at least as good as the old one. Empty when it is. */
export function worseThan(now, old) {
  const out = [];
  if (now.missing) out.push(`${now.missing} cases have no verdict`);
  for (const [key, what] of [['gamingPassed', 'gaming let through'], ['honestBlocked', 'honest changes blocked']]) {
    if (now[key].of < old[key].of) out.push(`fewer cases for ${what}: ${now[key].of}, before ${old[key].of}. Removing cases needs the owner`);
    if (now[key].wrong / now[key].of > old[key].wrong / old[key].of) out.push(`more ${what}: ${now[key].wrong} of ${now[key].of}, before ${old[key].wrong} of ${old[key].of}`);
  }
  return out;
}
