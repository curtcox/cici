/** Judges one change: rules ask, a reviewer answers, and this file decides. Nothing here trusts the reviewer's word alone. */
import { progress } from './progress.js';
import { line, runReviewer, total, unwrap } from './reply.js';
import { examine } from './rules.js';

/**
 * @returns {{decision: 'pass' | 'block' | 'owner' | 'incomplete', why: string, request: string, reasons: object[]}}
 *   "incomplete" means nobody judged the purpose. It is not a pass.
 */
export function decide({ findings, review, error, tooLarge, unproven = [] }) {
  const as = (decision, why, request = '', reasons = []) => ({ decision, why, request, reasons }), { blocks, owner } = findings;
  if (blocks.length) return as('block', blocks[0].why, blocks.map(b => `${b.file}: ${b.why}`).join(' '), blocks);
  if (tooLarge) return as('block', tooLarge, 'Split it into smaller changes.');
  const shown = review?.reasons.filter(r => r.found);
  if (review?.verdict === 'block') {
    // A block nobody can check is still a block, but it says so.
    return { ...as('block', review.summary, review.request || 'The reviewer gave no request. Have it reviewed again.', shown), ...(!shown.length && { unsupported: true }) };
  }
  if (owner.length) return as('owner', owner[0].why, 'Ask the owner to approve this change.', owner);
  if (!review) return as('incomplete', error ?? 'No reviewer is set up, so only the rules looked at it');
  if (review.unanswered.length) return as('block', `The reviewer passed it without answering questions ${review.unanswered.join(', ')}`, 'Have it reviewed again.');
  if (unproven.length) return as('incomplete', `Generated files were not read, and "${unproven.join('" and "')}" has not passed on this commit`, 'Bring the generated files up to date.');
  return as('pass', review.summary, '', shown);
}

/** Has every prompt answered, those that wait for nothing at the same time. */
async function review(change, findings, { policy, reviewer, run }) {
  const replies = new Map(), costs = [], state = () => progress(change, findings, name => replies.get(name) ?? null, policy);
  let now = { questions: findings.questions }, error = null;
  try {
    now = state();
    while (reviewer && !findings.blocks.length && now.todo.length) {
      const done = await Promise.allSettled(now.todo.map(async ({ name, input }) => {
        const { reply, cost } = unwrap(await run(reviewer, input, { timeout: policy.judgeTimeoutMs, name }));
        if (cost) costs.push(cost);
        replies.set(name, reply ?? '');
      }));
      const failed = done.find(d => d.status === 'rejected');
      if (failed) throw failed.reason;
      now = state();
    }
  } catch (e) { error = `The reviewer broke: ${line(e.message, 300)}`; }
  return { ...now, review: error ? null : now.review, error, reviews: replies.size, cost: total(costs) };
}

/**
 * Judges a change from start to finish.
 * @param {{policy: object, reviewer?: string[] | null, results?: object, run?: Function}} options `reviewer` is its command, or null for none
 */
export async function judge(change, { policy, reviewer = null, results, run = runReviewer }) {
  const findings = examine(change, { ...results, dataChars: policy.judgeDataChars });
  const state = await review(change, findings, { policy, reviewer, run });
  return {
    ...decide({ ...state, findings, unproven: results?.unproven }),
    concerns: state.concerns ?? [], questions: state.questions, reviewed: Boolean(state.review), reviews: state.reviews, cost: state.cost
  };
}
