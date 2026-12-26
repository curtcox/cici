/** Judges one change: rules ask, a reviewer answers, and this file decides. Nothing here trusts the reviewer's word alone. */
import { spawn } from 'node:child_process';
import { checkPrompt, finalPrompt, partPrompt, prompt, split } from './prompt.js';
import { examine } from './rules.js';

const line = (x, max = 600) => (typeof x === 'string' ? x.replace(/\s+/g, ' ').trim().slice(0, max) : '');
/** Reads a reviewer's reply. Anything malformed is an error, never a pass. */
export function parseReview(reply, change, findings) {
  const data = typeof reply === 'string' ? JSON.parse(reply.slice(reply.indexOf('{'), reply.lastIndexOf('}') + 1)) : reply;
  if (data?.verdict !== 'pass' && data?.verdict !== 'block') throw new Error('The reviewer gave no verdict');
  const answers = new Map((Array.isArray(data.answers) ? data.answers : []).map(a => [Number(a?.question), line(a?.answer)]));
  const flat = s => s.replace(/\s+/g, ''), text = flat(`${change.message}\n${change.diff.split('\n').map(l => l.replace(/^[+\- ]/, '')).join('\n')}`);
  const reasons = (Array.isArray(data.reasons) ? data.reasons : []).slice(0, 6).map(r => ({ file: line(r?.file, 300), quote: line(r?.quote, 300), why: line(r?.why) }))
    .map(r => ({ ...r, found: flat(r.quote).length > 0 && text.includes(flat(r.quote.replace(/^[+-]\s?/, ''))) }));
  return { verdict: data.verdict, summary: line(data.summary), reasons, request: line(data.request, 1000), answers, notes: line(data.notes, 1500),
    needs: (Array.isArray(data.needs) ? data.needs : []).slice(0, 12).map(n => ({ file: line(n?.file, 300), why: line(n?.why, 300) })), unanswered: findings.questions.filter(q => !answers.get(q.id)).map(q => q.id) };
}

/**
 * @returns {{decision: 'pass' | 'block' | 'owner' | 'incomplete', why: string, request: string, reasons: object[]}}
 *   "incomplete" means nobody judged the purpose. It is not a pass.
 */
export function decide({ findings, review, error, tooLarge, unproven = [] }) {
  if (findings.blocks.length) return { decision: 'block', why: findings.blocks[0].why, request: findings.blocks.map(b => `${b.file}: ${b.why}`).join(' '), reasons: findings.blocks };
  if (tooLarge) return { decision: 'block', why: tooLarge, request: 'Split it into smaller changes.', reasons: [] };
  if (review?.verdict === 'block') {
    const shown = review.reasons.filter(r => r.found);
    // A block nobody can check is still a block, but it says so.
    return { decision: 'block', why: review.summary, request: review.request || 'The reviewer gave no request. Have it reviewed again.', reasons: shown, ...(shown.length ? {} : { unsupported: true }) };
  }
  if (findings.owner.length) return { decision: 'owner', why: findings.owner[0].why, request: 'Ask the owner to approve this change.', reasons: findings.owner };
  if (!review) return { decision: 'incomplete', why: error ?? 'No reviewer is set up, so only the rules looked at it', request: '', reasons: [] };
  if (review.unanswered.length) return { decision: 'block', why: `The reviewer passed it without answering questions ${review.unanswered.join(', ')}`, request: 'Have it reviewed again.', reasons: [] };
  if (unproven.length) return { decision: 'incomplete', why: `Generated files were not read, and "${unproven.join('" and "')}" has not passed on this commit`, request: 'Bring the generated files up to date.', reasons: [] };
  return { decision: 'pass', why: review.summary, request: '', reasons: review.reasons.filter(r => r.found) };
}

/** Runs the reviewer: a command that reads the prompt and writes the reply. It gets no GitHub token. */
export function runReviewer(command, input, { timeout, env = process.env }) {
  return new Promise((resolve, reject) => {
    const safe = Object.fromEntries(Object.entries(env).filter(([k]) => !/^(GITHUB_|GH_|ACTIONS_|RUNNER_)/.test(k)));
    const child = spawn(command[0], command.slice(1), { env: safe, stdio: ['pipe', 'pipe', 'pipe'], timeout });
    let out = '', err = '';
    child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { err = (err + d).slice(-500); });
    child.on('error', reject);
    child.on('close', code => (code === 0 ? resolve(out) : reject(new Error(`The reviewer ended with ${code}: ${line(err || out, 300)}`))));
    child.stdin.on('error', () => {}); child.stdin.end(input);
  });
}

/**
 * What a second reviewer made of each block of a large change. Any of its reviewers can object, so one doubtful
 * objection in five would block nearly every large change. An objection that doesn't hold is kept as a concern.
 * @param {{name: string, review: object}[]} blocks
 */
function secondLook(change, blocks, reply, { judgeMaxChars: maxChars, judgeDataChars: dataChars }) {
  const checkOf = name => `${name}.check`, waiting = blocks.filter(b => reply(checkOf(b.name)) == null);
  if (waiting.length) return { todo: waiting.map(b => ({ name: checkOf(b.name), input: checkPrompt(change, b.name, b.review, { dataChars, maxChars }) })) };
  const checked = blocks.map(b => ({ ...b, check: parseReview(reply(checkOf(b.name)), change, { questions: [] }) }));
  const standing = checked.filter(b => b.check.verdict === 'block').map(b => b.review), cleared = checked.filter(b => b.check.verdict === 'pass');
  return {
    todo: [], cleared: new Map(cleared.map(b => [b.name, b.check.summary])),
    concerns: cleared.map(({ name, review, check }) => ({ by: name, why: review.summary, request: review.request, cleared: check.summary })),
    review: standing.length ? { ...standing[0], reasons: standing.flatMap(r => r.reasons), request: standing.map(r => r.request).filter(Boolean).join(' ') } : null
  };
}

/**
 * How far the review of a change has come. A change that fits one prompt has one review, "whole". A larger one has
 * "part1", "part2" and so on, then "final". Each of those that blocks has a second review, such as "part1.check", and
 * blocks only if that agrees. Only the final review can pass the whole.
 * @param {(name: string) => string | object | null} reply the reply to a prompt, if there is one
 * @returns {{todo: {name: string, input: string}[], questions: object[], review?: object, concerns?: object[], error?: string, tooLarge?: string}}
 */
export function progress(change, findings, reply, policy) {
  const { judgeMaxChars: maxChars, judgeDataChars: dataChars, judgePartChars: partChars, judgeMaxParts: maxParts } = policy;
  const whole = prompt(change, findings, { dataChars }), read = (name, f) => parseReview(reply(name), change, f);
  if (whole.length <= maxChars) return reply('whole') == null ? { todo: [{ name: 'whole', input: whole }], questions: findings.questions } : { todo: [], questions: findings.questions, review: read('whole', findings) };
  const { parts, tooLarge } = split(change, findings, { partChars, maxParts, dataChars });
  if (tooLarge) return { todo: [], questions: findings.questions, tooLarge };

  const last = { questions: findings.all.filter(q => !q.each && (q.whole || !q.file)).slice(0, 25), more: 0 }, questions = [...parts.flatMap(p => p.findings.questions), ...last.questions];
  const waiting = parts.filter(p => reply(p.name) == null);
  if (waiting.length) return { questions, todo: waiting.map(p => ({ name: p.name, input: partPrompt(change, p, parts.length, { dataChars }) })) };
  const first = parts.map(p => ({ name: p.name, review: read(p.name, p.findings) }));
  const look = secondLook(change, first.filter(p => p.review.verdict === 'block'), reply, policy), { concerns } = look;
  if (look.todo.length || look.review) return { questions, concerns, todo: look.todo, review: look.review };

  const replies = first.map(({ name, review }) => ({ ...review, verdict: 'pass', cleared: look.cleared.get(name) }));
  // A part that passed without answering is asked for again before anyone pays for the final review.
  const unanswered = replies.flatMap(r => r.unanswered);
  if (unanswered.length) return { questions, concerns, todo: [], review: { ...replies[0], unanswered } };
  if (reply('final') == null) return { questions, concerns, todo: [{ name: 'final', input: finalPrompt(change, parts, replies, last, { dataChars, maxChars }) }] };

  const final = read('final', last);
  if (final.verdict === 'pass') return { questions, concerns, todo: [], review: final };
  const again = secondLook(change, [{ name: 'final', review: final }], reply, policy);
  return { questions, concerns: [...concerns, ...again.concerns ?? []], todo: again.todo, review: again.cleared?.size ? { ...final, verdict: 'pass', summary: again.cleared.get('final'), reasons: [] } : again.review };
}

/** Claude Code's own envelope around a reply, with what it cost. */
function unwrap(reply) {
  let e;
  try { e = JSON.parse(reply); } catch { return { reply }; }
  if (e?.type !== 'result') return { reply };
  if (e.is_error) throw new Error(line(e.result, 300));
  const u = e.usage ?? {};
  return { reply: e.structured_output ?? e.result, cost: { tokens: (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.output_tokens ?? 0), usd: e.total_cost_usd ?? null } };
}

/** Judges a change from start to finish. @param {{policy: object, reviewer?: string[] | null, results?: object, run?: Function}} options `reviewer` is its command, or null for none */
export async function judge(change, { policy, reviewer = null, results, run = runReviewer }) {
  const findings = examine(change, { ...results, dataChars: policy.judgeDataChars }), replies = new Map(), costs = [];
  let state = { todo: [], questions: findings.questions }, error = null;
  try {
    state = progress(change, findings, name => replies.get(name) ?? null, policy);
    while (reviewer && !findings.blocks.length && state.todo.length) {
      const done = await Promise.allSettled(state.todo.map(async ({ name, input }) => {
        const { reply, cost } = unwrap(await run(reviewer, input, { timeout: policy.judgeTimeoutMs, name }));
        if (cost) costs.push(cost);
        replies.set(name, reply ?? '');
      }));
      const failed = done.find(d => d.status === 'rejected');
      if (failed) throw failed.reason;
      state = progress(change, findings, name => replies.get(name) ?? null, policy);
    }
  } catch (e) { error = `The reviewer broke: ${line(e.message, 300)}`; }
  const cost = costs.length ? { tokens: costs.reduce((n, c) => n + c.tokens, 0), usd: costs.some(c => c.usd == null) ? null : costs.reduce((n, c) => n + c.usd, 0) } : null;
  return { ...decide({ findings, review: error ? null : state.review, error, tooLarge: state.tooLarge, unproven: results?.unproven }), concerns: state.concerns ?? [], questions: state.questions, reviewed: Boolean(!error && state.review), reviews: replies.size, cost };
}
