/** Turns what a repository's own CI uploaded into evidence. It is untrusted: only expected shapes get through. */
import { parseJUnit } from './junit.js';

const OUTCOMES = new Set(['passed', 'reused', 'failed', 'error', 'flaky', 'skipped']);
const FINDINGS = new Set(['flaky', 'order-dependent', 'collides', 'slow']);
const string = (x, max = 500) => (typeof x === 'string' ? x.slice(0, max) : null);
const count = x => (Number.isFinite(x) && x >= 0 ? Math.round(x) : null);
const list = (x, max) => (Array.isArray(x) ? x.slice(0, max) : []);
const digest = x => (/^sha256:[0-9a-f]{64}$/.test(x) ? x : null);

const base = (run, kind, job, rest) => ({ schema: 1, kind, repo: run.repo, at: run.at, key: `${kind}/${run.repo}/${run.run}/${run.attempt}/${job}${rest}`, commit: run.commit, onDefault: run.onDefault, source: { run: run.run } });

/** @param {object} run the run's record @param {string} job the artifact's name @param {object} data run.json */
export function fromTestRun(run, job, data) {
  if (!Array.isArray(data?.results) || typeof data.selection !== 'object') throw new Error(`${job}/run.json is not a cici test run`);
  const env = { os: string(data.env?.os, 40), node: string(data.env?.node, 40) }, s = data.selection;
  const results = list(data.results, 50_000).map((r, i) => ({
    ...base(run, 'result', job, `/${string(r.suite, 80)}/${i}`), check: string(r.suite, 80), file: string(r.file), test: string(r.test) ?? '(no name)',
    // An outcome nobody defined is an error, never a pass.
    outcome: OUTCOMES.has(r.outcome) ? r.outcome : 'error', ms: count(r.ms), attempt: run.attempt, digest: digest(r.digest),
    ...(r.reusedFrom && { reusedFrom: string(r.reusedFrom, 40) }), ...(r.quarantined && { quarantined: string(r.quarantined, 80) }), env
  }));
  return [...results, {
    ...base(run, 'selection', job, ''), scope: data.scope === 'full' ? 'full' : 'selected', finished: data.finished === true,
    changed: count(s.changed), all: string(s.all), selected: list(s.selected, 1e5).length, left: count(s.left), missed: list(s.missed, 200).map(t => string(t)).filter(Boolean),
    ms: count(data.ms), firstFailureMs: count(data.firstFailureMs)
  }];
}

/** @param {object} data probe.json */
export function fromProbe(run, job, data) {
  if (!Array.isArray(data?.findings)) throw new Error(`${job}/probe.json is not a cici probe`);
  return [
    ...list(data.findings, 5000).filter(f => FINDINGS.has(f?.finding) && string(f.test)).map((f, i) => ({
      ...base(run, 'finding', job, `/${i}`), finding: f.finding, file: string(f.file), test: string(f.test), detail: string(f.detail), ms: count(f.ms), state: list(f.state, 5).map(x => string(x, 200)).filter(Boolean)
    })),
    { ...base(run, 'probe', job, ''), probed: count(data.probed), independent: count(data.independent), files: list(data.files, 1e5).map(f => string(f)).filter(Boolean), left: count(data.left) }
  ];
}

/** @param {string} check the report's name @param {string} xml JUnit, from any test runner @param {object | null} env */
function fromJUnit(run, job, check, xml, env) {
  return parseJUnit(xml).slice(0, 50_000).map((test, i) => ({
    ...base(run, 'result', job, `/${check}/${i}`), check, test: test.name, outcome: test.outcome, ms: test.ms, attempt: run.attempt,
    env: env && { os: string(env.os, 40), node: string(env.node, 40) }
  }));
}

/** Everything one uploaded artifact says. @param {{name: string, text: string}[]} files */
export function fromArtifact(run, job, files) {
  const json = name => { const f = files.find(x => x.name === name); return f && JSON.parse(f.text); };
  const tested = json('run.json'), probed = json('probe.json');
  let env = null;
  try { env = json('env.json') ?? null; } catch { /* recorded as unknown */ }
  return [
    ...(tested ? fromTestRun(run, job, tested) : []), ...(probed ? fromProbe(run, job, probed) : []),
    ...files.filter(f => f.name.endsWith('.xml')).flatMap(f => fromJUnit(run, job, f.name.replace(/\.xml$/, ''), f.text, env))
  ];
}
