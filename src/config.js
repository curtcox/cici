/** Reads cici.json. Anything it can't use is an error, because a setting ignored in silence looks like one that works. */
import { existsSync, readFileSync } from 'node:fs';
import { policyValues } from './policy.js';
import { responsePolicy } from './respond.js';

const SECTIONS = ['repos', 'tests', 'base', 'quarantine', 'policies', 'responses', 'generated', 'reviewer', 'todospace'];

/**
 * Generated files the judge doesn't read, by repository. Each needs the CI job that rebuilds and compares them, because
 * a file nobody reads and nothing checks could hold anything.
 */
export function generatedFiles(byRepo = {}) {
  for (const [repo, list] of Object.entries(byRepo)) for (const g of list) {
    if (!g.files?.length || !/^.+: .+$/.test(g.check ?? '') || !g.why) throw new Error(`cici.json: each entry of "generated" for ${repo} needs "files", a "why", and a "check" such as "CI: build"`);
  }
  return byRepo;
}

/** Where findings are reported as tasks, and for which repositories. Each of those names the queue its tasks go in. */
export function todospaceSettings(given, repos) {
  if (!given) return null;
  const { url, report, repos: queues = {}, ...rest } = given, [odd] = Object.keys(rest);
  if (odd) throw new Error(`cici.json: "todospace" has an unknown setting "${odd}"`);
  // Each call carries a credential.
  if (!/^(https:\/\/[^/]+|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?)$/.test(url ?? '')) throw new Error('cici.json: "todospace" needs a "url" such as "https://todospace.org", without a path');
  for (const [repo, { queue, needs = [], ...more }] of Object.entries(queues)) {
    if (!repos.includes(repo)) throw new Error(`cici.json: "todospace" names ${repo}, which "repos" doesn't list`);
    if (!queue || !Array.isArray(needs) || Object.keys(more).length) throw new Error(`cici.json: "todospace" for ${repo} takes a "queue", and can have "needs", a list`);
  }
  return { url, report, repos: queues };
}

/** The repository that was asked for. One that isn't measured has no evidence, and nobody would see what is recorded for it. */
export function measured(repo, { repos }) {
  if (!repos.includes(repo)) throw new Error(`Which repository? ${repo ? `cici.json doesn't list ${repo}` : 'Say --repo'}. It lists ${repos.join(', ') || 'none'}`);
  return repo;
}

export function readSettings(file) {
  if (!existsSync(file)) throw new Error(`There is no ${file}`);
  const settings = JSON.parse(readFileSync(file, 'utf8'));
  for (const name of Object.keys(settings)) if (!SECTIONS.includes(name)) throw new Error(`cici.json: unknown section "${name}". It can have ${SECTIONS.join(', ')}`);
  const { repos = [], tests = [], base = 'origin/main', quarantine = [], policies, responses, generated, reviewer = null, todospace } = settings;
  return { repos, tests, base, quarantine, policy: policyValues(policies), responses: responsePolicy(responses), generated: generatedFiles(generated), reviewer, todospace: todospaceSettings(todospace, repos) };
}
