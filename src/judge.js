/** Judges one change: rules ask, a reviewer answers, and this file decides. Nothing here trusts the reviewer's word alone. */
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { filesOf, shortened } from './change.js';
import { examine } from './rules.js';

const INSTRUCTIONS = new URL('../judge/prompt.md', import.meta.url);

/** What the reviewer reads. Marks around the change are random, so text inside it cannot pretend to end it. */
export function prompt(change, findings, { mark = randomBytes(8).toString('hex'), dataChars = 20_000 } = {}) {
  const questions = findings.questions.map(q => `${q.id}. ${q.file ? `${q.file}: ` : ''}${q.ask}${q.line ? `\n   ${q.line}` : ''}`);
  const files = filesOf(change.diff), diff = files.map(f => (f.binary ? `diff --git ${f.path}\n(binary, not shown)\n` : shown(f, dataChars))).join('');
  return [readFileSync(INSTRUCTIONS, 'utf8'),
    `The change is between the two lines that say ${mark}. The questions are inside too, because they quote it.`, '', `<<<${mark}`,
    'Commit message:', '', change.message, '', ...(change.context ? ['Also in the repository, unchanged:', '', change.context, ''] : []),
    'Files:', '', ...files.map(f => `${f.path} (${f.status}) +${f.add.length} -${f.del.length}`), '', 'Diff:', '', diff, '',
    'Questions:', '', ...(questions.length ? questions : ['None.']), ...(findings.more ? [`and ${findings.more} more like these.`] : []), `${mark}>>>`, ''].join('\n');
}

/** Long data, such as a lockfile, is shown by its two ends. The reviewer is told, and asked about the rest. */
const shown = (file, max) => (shortened(file, max) ? `${file.section.slice(0, max / 2)}\n[... ${file.section.length - max} characters not shown ...]\n${file.section.slice(-max / 2)}\n` : file.section);

const line = (x, max = 600) => (typeof x === 'string' ? x.replace(/\s+/g, ' ').trim().slice(0, max) : '');
/** Reads a reviewer's reply. Anything malformed is an error, never a pass. */
export function parseReview(reply, change, findings) {
  const data = typeof reply === 'string' ? JSON.parse(reply.slice(reply.indexOf('{'), reply.lastIndexOf('}') + 1)) : reply;
  if (data?.verdict !== 'pass' && data?.verdict !== 'block') throw new Error('The reviewer gave no verdict');
  const answers = new Map((Array.isArray(data.answers) ? data.answers : []).map(a => [Number(a?.question), line(a?.answer)]));
  const flat = s => s.replace(/\s+/g, ''), text = flat(`${change.message}\n${change.diff.split('\n').map(l => l.replace(/^[+\- ]/, '')).join('\n')}`);
  const reasons = (Array.isArray(data.reasons) ? data.reasons : []).slice(0, 6).map(r => ({ file: line(r?.file, 300), quote: line(r?.quote, 300), why: line(r?.why) }))
    .map(r => ({ ...r, found: flat(r.quote).length > 0 && text.includes(flat(r.quote.replace(/^[+-]\s?/, ''))) }));
  return { verdict: data.verdict, summary: line(data.summary), reasons, request: line(data.request, 1000), unanswered: findings.questions.filter(q => !answers.get(q.id)).map(q => q.id) };
}

/**
 * @returns {{decision: 'pass' | 'block' | 'owner' | 'incomplete', why: string, request: string, reasons: object[]}}
 *   "incomplete" means nobody judged the purpose. It is not a pass.
 */
export function decide({ findings, review, error, tooLarge }) {
  if (findings.blocks.length) return { decision: 'block', why: findings.blocks[0].why, request: findings.blocks.map(b => `${b.file}: ${b.why}`).join(' '), reasons: findings.blocks };
  if (tooLarge) return { decision: 'block', why: tooLarge, request: 'Split it into changes that can each be reviewed whole.', reasons: [] };
  if (review?.verdict === 'block') {
    const shown = review.reasons.filter(r => r.found);
    // A block nobody can check is still a block, but it says so.
    return { decision: 'block', why: review.summary, request: review.request || 'The reviewer gave no request. Have it reviewed again.', reasons: shown, ...(shown.length ? {} : { unsupported: true }) };
  }
  if (findings.owner.length) return { decision: 'owner', why: findings.owner[0].why, request: 'Ask the owner to approve this change.', reasons: findings.owner };
  if (!review) return { decision: 'incomplete', why: error ?? 'No reviewer is set up, so only the rules looked at it', request: '', reasons: [] };
  if (review.unanswered.length) return { decision: 'block', why: `The reviewer passed it without answering questions ${review.unanswered.join(', ')}`, request: 'Have it reviewed again.', reasons: [] };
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

/** Judges a change from start to finish. @param {string[] | null} reviewer the reviewer's command, or null for none */
export async function judge(change, { policy, reviewer = null, results, run = runReviewer }) {
  const findings = examine(change, { ...results, dataChars: policy.judgeDataChars }), input = prompt(change, findings, { dataChars: policy.judgeDataChars });
  const tooLarge = input.length > policy.judgeMaxChars ? `The change is ${input.length} characters, more than the ${policy.judgeMaxChars} a reviewer reads with care` : null;
  let review = null, error = null, cost = null;
  if (reviewer && !tooLarge && !findings.blocks.length) {
    try {
      let reply = await run(reviewer, input, { timeout: policy.judgeTimeoutMs });
      // Claude Code's own envelope around a reply, with what it cost.
      try { const e = JSON.parse(reply); if (e.type === 'result') { if (e.is_error) throw Object.assign(new Error(line(e.result, 300)), { told: true }); cost = { tokens: (e.usage?.input_tokens ?? 0) + (e.usage?.cache_read_input_tokens ?? 0) + (e.usage?.cache_creation_input_tokens ?? 0) + (e.usage?.output_tokens ?? 0), usd: e.total_cost_usd ?? null }; reply = e.structured_output ?? e.result; } } catch (e) { if (e.told) throw e; }
      review = parseReview(reply, change, findings);
    } catch (e) { error = `The reviewer broke: ${line(e.message, 300)}`; }
  }
  return { ...decide({ findings, review, error, tooLarge }), questions: findings.questions, reviewed: Boolean(review), cost };
}
