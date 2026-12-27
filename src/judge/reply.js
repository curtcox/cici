/** Gets a reviewer's reply and reads it. The reply is untrusted: anything malformed is an error, never a pass. */
import { spawn } from 'node:child_process';

export const line = (x, max = 600) => (typeof x === 'string' ? x.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const list = x => (Array.isArray(x) ? x : []);
const flat = s => s.replace(/\s+/g, '');

/** A question to a quote: is it in the change? Spaces don't count, nor the marks that a diff puts before its lines. */
function quotedFrom({ message, diff }) {
  const text = flat(`${message}\n${diff.split('\n').map(l => l.replace(/^[+\- ]/, '')).join('\n')}`);
  return quote => flat(quote).length > 0 && text.includes(flat(quote.replace(/^[+-]\s?/, '')));
}

const NOTHING = /^(none|no|nothing|n\/a|empty|-)?\.?$/i;
/** What tests and checks say they catch and don't, as the reviewer names it beside its answers. */
function missesOf(data, questions) {
  const said = new Map(list(data.answers).map(a => [Number(a?.question), line(a?.misses)]));
  return questions.filter(q => !NOTHING.test(said.get(q.id) ?? '')).map(q => ({ file: q.file ?? '', why: said.get(q.id) }));
}

/** Reads a reviewer's reply. */
export function parseReview(reply, change, { questions }) {
  const data = typeof reply === 'string' ? JSON.parse(reply.slice(reply.indexOf('{'), reply.lastIndexOf('}') + 1)) : reply;
  if (data?.verdict !== 'pass' && data?.verdict !== 'block') throw new Error('The reviewer gave no verdict');
  const isQuoted = quotedFrom(change), answers = new Map(list(data.answers).map(a => [Number(a?.question), line(a?.answer)]));
  const reasons = list(data.reasons).slice(0, 6).map(r => ({ file: line(r?.file, 300), quote: line(r?.quote, 300), why: line(r?.why) }));
  return {
    verdict: data.verdict, summary: line(data.summary), reasons: reasons.map(r => ({ ...r, found: isQuoted(r.quote) })), request: line(data.request, 1000), answers,
    notes: line(data.notes, 1500), needs: list(data.needs).slice(0, 12).map(n => ({ file: line(n?.file, 300), why: line(n?.why, 300) })),
    unanswered: questions.filter(q => !answers.get(q.id)).map(q => q.id), misses: missesOf(data, questions)
  };
}

/** Runs the reviewer: a command that reads the prompt and writes the reply. It gets no GitHub token. */
export function runReviewer(command, input, { timeout, env = process.env }) {
  return new Promise((resolve, reject) => {
    const safe = Object.fromEntries(Object.entries(env).filter(([k]) => !/^(GITHUB_|GH_|ACTIONS_|RUNNER_)/.test(k)));
    const child = spawn(command[0], command.slice(1), { env: safe, stdio: ['pipe', 'pipe', 'pipe'], timeout });
    let out = '', err = '';
    child.stdout.on('data', d => { out += d; });
    child.stderr.on('data', d => { err = (err + d).slice(-500); });
    child.on('error', reject);
    child.on('close', code => (code === 0 ? resolve(out) : reject(new Error(`The reviewer ended with ${code}: ${line(err || out, 300)}`))));
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}

/** Takes off Claude Code's own envelope around a reply, which says what it cost. */
export function unwrap(reply) {
  let e;
  try { e = JSON.parse(reply); } catch { return { reply }; }
  if (e?.type !== 'result') return { reply };
  if (e.is_error) throw new Error(line(e.result, 300));
  const u = e.usage ?? {}, tokens = ['input_tokens', 'cache_read_input_tokens', 'cache_creation_input_tokens', 'output_tokens'].reduce((n, k) => n + (u[k] ?? 0), 0);
  return { reply: e.structured_output ?? e.result, cost: { tokens, usd: e.total_cost_usd ?? null } };
}
/** What several reviews cost together. One unknown price makes the sum unknown. */
export function total(costs) {
  if (!costs.length) return null;
  return { tokens: costs.reduce((n, c) => n + c.tokens, 0), usd: costs.some(c => c.usd == null) ? null : costs.reduce((n, c) => n + c.usd, 0) };
}
