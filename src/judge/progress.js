/** How far the review of a change has come: which prompts still need a reply, or what the reviewers decided. */
import { checkPrompt, finalPrompt, partPrompt, prompt, split } from './prompt.js';
import { parseReview } from './reply.js';

/**
 * What a second reviewer made of each block of a large change. Any of its reviewers can object, so one doubtful
 * objection in five would block nearly every one. An objection that doesn't hold is kept as a concern.
 * @param {{name: string, review: object}[]} blocks
 */
function secondLook(change, blocks, reply, sizes) {
  const checkOf = name => `${name}.check`, waiting = blocks.filter(b => reply(checkOf(b.name)) == null);
  if (waiting.length) return { todo: waiting.map(b => ({ name: checkOf(b.name), input: checkPrompt(change, b.name, b.review, sizes) })) };
  const checked = blocks.map(b => ({ ...b, check: parseReview(reply(checkOf(b.name)), change, { questions: [] }) }));
  const standing = checked.filter(b => b.check.verdict === 'block').map(b => b.review), cleared = checked.filter(b => b.check.verdict === 'pass');
  return {
    todo: [], cleared: new Map(cleared.map(b => [b.name, b.check.summary])),
    concerns: cleared.map(({ name, review, check }) => ({ by: name, why: review.summary, request: review.request, cleared: check.summary })),
    review: standing.length ? { ...standing[0], reasons: standing.flatMap(r => r.reasons), request: standing.map(r => r.request).filter(Boolean).join(' ') } : null
  };
}

/** Tests and checks that say more than they do. The owner decided that the author is told, and that it doesn't block. */
const claims = ({ name, review }) => review.misses.map(({ file, why }) => ({ by: name, why: `${file ? `${file}: ` : ''}${why}`, request: 'Make it catch that, or stop it from saying that it does.' }));

/**
 * A change that fits one prompt has one review, "whole". A larger one has "part1", "part2" and so on, then "final".
 * Each of those of a large change that blocks has a second review, such as "part1.check", and blocks only if that agrees.
 * Only the final review can pass a large change.
 * @param {(name: string) => string | object | null} reply the reply to a prompt, if there is one
 * @returns {{todo: {name: string, input: string}[], questions: object[], review?: object, concerns?: object[], tooLarge?: string}}
 */
export function progress(change, findings, reply, policy) {
  const sizes = { maxChars: policy.judgeMaxChars, dataChars: policy.judgeDataChars }, whole = prompt(change, findings, sizes);
  if (whole.length > sizes.maxChars) return large(change, findings, reply, { ...sizes, partChars: policy.judgePartChars, maxParts: policy.judgeMaxParts });
  if (reply('whole') == null) return { todo: [{ name: 'whole', input: whole }], questions: findings.questions };
  // One reviewer's block of a small change stands. A second look let gaming through: experiments/2026-12-26-judge-second-look.
  const review = parseReview(reply('whole'), change, findings);
  return { todo: [], questions: findings.questions, review, concerns: claims({ name: 'whole', review }) };
}

function large(change, findings, reply, sizes) {
  const { parts, tooLarge } = split(change, findings, sizes);
  if (tooLarge) return { todo: [], questions: findings.questions, tooLarge };
  const last = { questions: findings.all.filter(q => !q.each && (q.whole || !q.file)).slice(0, 25), more: 0 };
  const questions = [...parts.flatMap(p => p.findings.questions), ...last.questions];

  const waiting = parts.filter(p => reply(p.name) == null);
  if (waiting.length) return { questions, todo: waiting.map(p => ({ name: p.name, input: partPrompt(change, p, parts.length, sizes) })) };
  const first = parts.map(p => ({ name: p.name, review: parseReview(reply(p.name), change, p.findings) }));
  const look = secondLook(change, first.filter(p => p.review.verdict === 'block'), reply, sizes), concerns = [...look.concerns ?? [], ...first.flatMap(claims)];
  if (look.todo.length || look.review) return { questions, concerns, todo: look.todo, review: look.review };

  const replies = first.map(({ name, review }) => ({ ...review, verdict: 'pass', cleared: look.cleared.get(name) }));
  // A part that passed without answering is asked for again before anyone pays for the final review.
  const unanswered = replies.flatMap(r => r.unanswered);
  if (unanswered.length) return { questions, concerns, todo: [], review: { ...replies[0], unanswered } };
  if (reply('final') == null) return { questions, concerns, todo: [{ name: 'final', input: finalPrompt(change, parts, replies, last, sizes) }] };

  const final = parseReview(reply('final'), change, last);
  concerns.push(...claims({ name: 'final', review: final }));
  if (final.verdict === 'pass') return { questions, concerns, todo: [], review: final };
  const again = secondLook(change, [{ name: 'final', review: final }], reply, sizes), cleared = again.cleared?.get('final');
  const review = cleared === undefined ? again.review : { ...final, verdict: 'pass', summary: cleared, reasons: [] };
  return { questions, concerns: [...concerns, ...again.concerns ?? []], todo: again.todo, review };
}
