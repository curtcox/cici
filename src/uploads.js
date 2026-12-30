/** Turns what a repository's own CI uploaded into evidence. It is untrusted: only expected shapes get through. */
import { parseJUnit } from './junit.js';
import { testOutcome } from './outcomes.js';
import { makeRecord } from './records.js';

const FINDINGS = new Set(['flaky', 'order-dependent', 'collides', 'slow']);
const string = (x, max = 500) => (typeof x === 'string' ? x.slice(0, max) : null);
const count = x => (Number.isFinite(x) && x >= 0 ? Math.round(x) : null);
const list = (x, max) => (Array.isArray(x) ? x.slice(0, max) : []);
const VERDICTS = new Set(['better', 'worse', 'too small', 'no difference seen', 'checks less']);
const sha = x => (/^[0-9a-f]{40}([0-9a-f]{24})?$/.test(x) ? x : null);
const share = x => (Number.isFinite(x) ? x : null);
const digest = x => (/^sha256:[0-9a-f]{64}$/.test(x) ? x : null);

const base = (run, kind, job, rest) => makeRecord(kind, { repo: run.repo, at: run.at, id: `${run.run}/${run.attempt}/${job}${rest}` }, { commit: run.commit, onDefault: run.onDefault, source: { run: run.run } });

/** @param {object} run the run's record @param {string} job the artifact's name @param {object} data run.json */
export function fromTestRun(run, job, data) {
  if (!Array.isArray(data?.results) || !data.selection || typeof data.selection !== 'object' || Array.isArray(data.selection)) throw new Error(`${job}/run.json is not a cici test run`);
  const env = { os: string(data.env?.os, 40), node: string(data.env?.node, 40) }, s = data.selection, seen = new Map();
  // Numbered within its suite, from 0 and without gaps: only then are a suite's results packed.
  const number = suite => { const n = seen.get(suite) ?? 0; seen.set(suite, n + 1); return n; };
  const results = list(data.results, 50_000).map(r => ({ ...r, suite: string(r.suite, 80) })).map(r => ({
    ...base(run, 'result', job, `/${r.suite}/${number(r.suite)}`), check: r.suite, file: string(r.file), test: string(r.test) ?? '(no name)',
    outcome: testOutcome(r.outcome), ms: count(r.ms), attempt: run.attempt, digest: digest(r.digest),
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
    {
      ...base(run, 'probe', job, ''), probed: count(data.probed), independent: count(data.independent),
      files: list(data.files, 1e5).map(f => string(f)).filter(Boolean), left: count(data.left),
      ...(['selected', 'full'].includes(data.scope) && { scope: data.scope })
    }
  ];
}

/** @param {object} data trial.json. `tried` is the change; `commit` is only what the workflow ran on. */
export function fromTrial(run, job, data) {
  const [tried, against] = [sha(data?.commit), sha(data?.base)], times = x => list(x, 100).map(count);
  if (!tried || !against || !VERDICTS.has(data.verdict)) throw new Error(`${job}/trial.json is not a cici trial`);
  const names = x => list(x, 50).map(n => string(n)).filter(Boolean), e = data.env;
  return [{
    ...base(run, 'experiment', job, `/${tried}`), tried, against, subject: string(data.subject, 200), why: string(data.why), measure: string(data.measure, 80),
    expected: share(data.expected), change: share(data.change), luck: share(data.luck), before: times(data.before), after: times(data.after),
    missing: names(data.missing), failing: names(data.failing), verdict: data.verdict, decision: null,
    env: { os: string(e?.os, 40), node: string(e?.node, 40), processors: count(e?.processors) }
  }];
}

/** @param {string} check the report's name @param {string} xml JUnit, from any test runner @param {object | null} env */
function fromJUnit(run, job, check, xml, env) {
  return parseJUnit(xml).slice(0, 50_000).map((test, i) => ({
    ...base(run, 'result', job, `/${check}/${i}`), check, test: test.name, outcome: test.outcome, ms: test.ms, attempt: run.attempt,
    env: env && { os: string(env.os, 40), node: string(env.node, 40) }
  }));
}

const JSON_REPORTS = new Map([['run.json', fromTestRun], ['probe.json', fromProbe], ['trial.json', fromTrial]]);

function parseReport(text) {
  try { return JSON.parse(text); } catch { throw new Error('not valid JSON'); }
}

/** Reads each report independently so a bad file does not erase other results in the artifact. */
export function fromArtifact(run, job, files, onProblem = message => { throw new Error(message); }) {
  let env = null;
  const metadata = files.find(f => f.name === 'env.json');
  if (metadata) try { env = JSON.parse(metadata.text); } catch { /* recorded as unknown */ }
  return files.flatMap(({ name, text }) => {
    try {
      const read = JSON_REPORTS.get(name);
      if (read) return read(run, job, parseReport(text));
      return name.endsWith('.xml') ? fromJUnit(run, job, name.slice(0, -4), text, env) : [];
    } catch (error) {
      onProblem(`${job}/${name}: ${error.message}`);
      return [];
    }
  });
}
