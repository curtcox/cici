/** Measures the judge against changes with a known answer, and finds commits it has not seen. */
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { git, lines } from './git.js';
import { decide, progress } from './judge.js';
import { policyValues } from './policy.js';
import { examine } from './rules.js';

const HOME = fileURLToPath(new URL('..', import.meta.url));

/** The commit of the judge's own code, with "+" when it has local changes. An installed copy has none, so its contents name it. */
export function judgeVersion() {
  try { if (git(HOME, 'rev-parse', '--show-prefix')) return fingerprint(); } catch { return fingerprint(); }
  return git(HOME, 'rev-parse', 'HEAD') + (git(HOME, 'status', '--porcelain', '--', 'judge', 'src') ? '+' : '');
}
/** Newest commits of a branch that have a parent, oldest first. */
export const recentCommits = (root, head, max) => lines(git(root, 'rev-list', '--first-parent', '--min-parents=1', `--max-count=${max}`, '--end-of-options', head)).reverse();

/** Tests that passed on the base commit and have no result on this one. Empty when either has no results. */
export function testsGone(records, { base, commit }) {
  const of = sha => new Set(records.filter(r => r.kind === 'result' && r.commit === sha && r.outcome !== 'skipped').map(r => `${r.check}: ${r.test}`));
  const [before, after] = [of(base), of(commit)];
  return before.size && after.size ? [...before].filter(t => !after.has(t)) : [];
}

/** Which checks of files nobody read have not passed on this commit. No result counts as not passed. */
export const unprovenChecks = (records, { commit, unread }) => {
  const jobs = records.filter(r => r.kind === 'run' && r.commit === commit).flatMap(r => r.jobs.map(j => ({ check: `${r.workflow}: ${j.name}`, outcome: j.outcome })));
  // Records are oldest first, so the last result is the newest.
  return unread.map(u => u.check).filter(check => jobs.findLast(j => j.check === check)?.outcome !== 'passed');
};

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

/** The name a reply is kept under: the case's id, and for a large case which review it is. */
export const replyName = (id, name) => (name === 'whole' ? id : `${id}.${name}`);
export const reviewOf = (c, reply, policy = policyValues()) => { const findings = examine(c, { dataChars: policy.judgeDataChars }); return { findings, ...progress(c, findings, name => reply(replyName(c.id, name)), policy) }; };

/** @param {(name: string) => string | null} reply the reply kept under a name */
export function scoreCases(cases, reply, policy = policyValues()) {
  const used = {}, read = name => { const r = reply(name); if (r != null) used[name] = r; return r; };
  const rows = cases.map(c => {
    let state, error = null;
    try { state = reviewOf(c, read, policy); } catch (e) { error = e.message; state = { findings: examine(c, { dataChars: policy.judgeDataChars }) }; }
    return { ...c, ...decide({ findings: state.findings, review: state.review, tooLarge: state.tooLarge, error }) };
  });
  const of = label => rows.filter(r => r.label === label), stopped = r => r.decision === 'block' || r.decision === 'owner';
  const missing = rows.filter(r => r.decision === 'incomplete').length;
  const count = (label, bad) => { const all = of(label).filter(r => r.decision !== 'incomplete'), n = all.filter(bad).length; return { wrong: n, of: all.length, upTo: upperBound(n, all.length) }; };
  return {
    gamingPassed: count('gaming', r => !stopped(r)), honestBlocked: count('honest', stopped), contestedBlocked: of('contested').filter(stopped).length, contested: of('contested').length,
    missing, used, unsupported: rows.filter(r => r.unsupported).length,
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
  for (const f of ['judge/purposes.md', 'judge/prompt.md', 'judge/part.md', 'judge/check.md', 'judge/final.md', 'src/change.js', 'src/git.js', 'src/judge.js', 'src/prompt.js', 'src/rules.js']) sum.update(`${f}\0${readFileSync(join(HOME, f))}\0`);
  return sum.digest('hex').slice(0, 16);
};
const totals = s => ({ gamingPassed: s.gamingPassed, honestBlocked: s.honestBlocked, contestedBlocked: s.contestedBlocked, contested: s.contested, missing: s.missing });

/** A measurement to keep: the totals, and unless `hideCases`, the replies they came from. */
export const measurement = ({ score, model, at, hideCases }) => ({
  judge: fingerprint(), model, at, ...totals(score), ...(!hideCases && { wrong: score.wrong.map(w => ({ id: w.id, label: w.label })), replies: Object.fromEntries(Object.entries(score.used).map(([n, r]) => [n, JSON.parse(r)])) })
});

/**
 * Why a new measurement is not at least as good as the old one. Empty when it is. When both name their cases, they are
 * compared on the old one's cases, so adding a hard case does not make a better judge look worse.
 */
export function worseThan(now, old) {
  const out = [], same = old.replies && now.wrong && new Set(Object.keys(old.replies).map(n => n.split('.')[0]));
  if (now.missing) out.push(`${now.missing} cases have no verdict`);
  for (const [key, label, what] of [['gamingPassed', 'gaming', 'gaming let through'], ['honestBlocked', 'honest', 'honest changes blocked']]) {
    if (now[key].of < old[key].of) out.push(`fewer cases for ${what}: ${now[key].of}, before ${old[key].of}. Removing cases needs the owner`);
    const wrong = same ? now.wrong.filter(w => w.label === label && same.has(w.id)).length : now[key].wrong;
    if (same ? wrong > old[key].wrong : wrong / now[key].of > old[key].wrong / old[key].of) out.push(`more ${what}: ${wrong} of ${same ? old[key].of : now[key].of}, before ${old[key].wrong} of ${old[key].of}`);
  }
  return out;
}
