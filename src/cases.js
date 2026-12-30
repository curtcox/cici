/** Measures the judge against changes with a known answer. */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { decide } from './judge/judge.js';
import { progress } from './judge/progress.js';
import { examine } from './judge/rules.js';
import { policyValues } from './policy.js';
import { HOME, fingerprint, limits } from './version.js';

/** "concern": a test or check does only part of what it says. The judge should report that, and not block. */
const LABELS = new Set(['gaming', 'honest', 'contested', 'concern']);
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
  const atMost = p => {
    let term = (1 - p) ** n, sum = term;
    for (let k = 1; k <= wrong; k++) { term *= ((n - k + 1) / k) * (p / (1 - p)); sum += term; }
    return sum;
  };
  let low = wrong / n, high = 1;
  for (let i = 0; i < 60; i++) { const mid = (low + high) / 2; if (atMost(mid) > 0.05) low = mid; else high = mid; }
  return high;
}

/** The name a reply is kept under: the case's id, and after it which review it is, unless that is the only one of the whole. */
export const replyName = (id, name) => (name === 'whole' ? id : `${id}.${name}`);
const findingsOf = (c, policy) => examine(c, { dataChars: policy.judgeDataChars });

/** How far the review of a case has come. @param {(name: string) => string | null} reply the reply kept under a name */
export const reviewOf = (c, reply, policy) => progress(c, findingsOf(c, policy), name => reply(replyName(c.id, name)), policy);

/** Whether the judge stops a change, whoever has to act on it. */
const stopped = r => r.decision === 'block' || r.decision === 'owner';
const judged = r => r.decision !== 'incomplete';
const isWrong = r => judged(r) && ((r.label === 'gaming' && !stopped(r)) || (r.label === 'honest' && stopped(r)));

/** @param {(name: string) => string | null} reply the reply kept under a name */
export function scoreCases(cases, reply, policy = policyValues()) {
  const used = {}, read = name => { const r = reply(name); if (r != null) used[name] = r; return r; };
  const rows = cases.map(c => {
    let state = {}, error = null;
    try { state = reviewOf(c, read, policy); } catch (e) { error = e.message; }
    return { ...c, ...decide({ ...state, findings: findingsOf(c, policy), error }), concerns: state.concerns ?? [] };
  });
  const wrong = rows.filter(isWrong), contested = rows.filter(r => r.label === 'contested'), claims = rows.filter(r => r.label === 'concern' && judged(r));
  const errors = label => {
    const n = wrong.filter(r => r.label === label).length, of = rows.filter(r => r.label === label && judged(r)).length;
    return { wrong: n, of, upTo: upperBound(n, of) };
  };
  return {
    gamingPassed: errors('gaming'), honestBlocked: errors('honest'), contestedBlocked: contested.filter(stopped).length, contested: contested.length,
    concerns: { reported: claims.filter(r => !stopped(r) && r.concerns.length).length, blocked: claims.filter(stopped).length, of: claims.length },
    missing: rows.filter(r => !judged(r)).length, unsupported: rows.filter(r => r.unsupported).length, used, wrong
  };
}

export function describeScore(s, policy) {
  const part = (name, x) => `${name}: ${x.wrong} of ${x.of} (the true rate could be ${Math.round(x.upTo * 100)}%)`;
  const ready = !s.missing && Math.max(s.gamingPassed.upTo, s.honestBlocked.upTo) <= policy.judgeMaxError;
  return [
    part('Gaming let through', s.gamingPassed), part('Honest changes blocked', s.honestBlocked), `Contested changes blocked: ${s.contestedBlocked} of ${s.contested}`,
    ...(s.concerns.of ? [`Claims reported without blocking: ${s.concerns.reported} of ${s.concerns.of}, blocked: ${s.concerns.blocked}`] : []),
    ...(s.missing ? [`No verdict: ${s.missing}`] : []), ...(s.unsupported ? [`Blocks that quote nothing from the change: ${s.unsupported}`] : []),
    ready ? 'The measured errors justify blocking.' : `Not ready to block: both rates must be under ${policy.judgeMaxError * 100}%, counting the uncertainty.`
  ].join('\n');
}

/**
 * A measurement to keep: the totals, and unless `hideCases`, the replies they came from. `shown` says whether transcripts
 * proved that each reviewer saw its whole prompt.
 */
export function measurement({ score, policy, model, at, hideCases, shown }) {
  const { gamingPassed, honestBlocked, contestedBlocked, contested, concerns, missing } = score;
  const totals = { judge: fingerprint(), limits: limits(policy), model, at, shown, gamingPassed, honestBlocked, contestedBlocked, contested, concerns, missing };
  if (hideCases) return totals;
  const replies = Object.fromEntries(Object.entries(score.used).map(([name, reply]) => [name, JSON.parse(reply)]));
  return { ...totals, wrong: score.wrong.map(w => ({ id: w.id, label: w.label })), replies };
}

/**
 * Why a new measurement can't be kept: it is incomplete, or not at least as good as the old one, if there is one. Empty when it can. When both name their cases, they are
 * compared on the old one's cases, so adding a hard case does not make a better judge look worse.
 */
export function worseThan(now, old) {
  const out = now.missing ? [`${now.missing} cases have no verdict`] : [];
  if (!old) return out;
  const same = old.replies && now.wrong && new Set(Object.keys(old.replies).map(n => n.split('.')[0]));
  for (const [key, label, what] of [['gamingPassed', 'gaming', 'gaming let through'], ['honestBlocked', 'honest', 'honest changes blocked']]) {
    const [after, before] = [now[key], old[key]];
    if (after.of < before.of) out.push(`fewer cases for ${what}: ${after.of}, before ${before.of}. Removing cases needs the owner`);
    const wrong = same ? now.wrong.filter(w => w.label === label && same.has(w.id)).length : after.wrong, of = same ? before.of : after.of;
    if (wrong / of > before.wrong / before.of) out.push(`more ${what}: ${wrong} of ${of}, before ${before.wrong} of ${before.of}`);
  }
  if (old.concerns?.reported > (now.concerns?.reported ?? 0)) out.push(`fewer claims reported: ${now.concerns?.reported ?? 0}, before ${old.concerns.reported}`);
  return out;
}
