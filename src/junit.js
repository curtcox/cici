/**
 * Reads test cases from JUnit XML. The files come from code under test, so this is a plain scanner: it
 * expands only the five built-in entities and character references, and never loads anything.
 */
const ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const point = n => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '\ufffd');
const decode = s => s.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(\w+));/gi, (all, hex, dec, name) =>
  hex ? point(parseInt(hex, 16)) : dec ? point(Number(dec)) : ENTITIES[name] ?? all);

/** Every test. `file` is there when the report has a field for it, and the name begins with it. */
export function parseJUnit(xml) {
  const tests = [], suites = [];
  let current = null;
  const tag = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<(\/?)([A-Za-z][\w.:-]*)((?:\s+[\w.:-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;
  const why = text => read(text).message?.replace(/\s+/g, ' ').trim().slice(0, 300);
  for (const [, close, name, attributes, empty] of xml.matchAll(tag)) {
    if (!name) continue;
    if (name === 'testsuite') {
      if (close) suites.pop();
      else if (!empty) suites.push(read(attributes).name ?? '');
    } else if (name === 'testcase') {
      if (close) { current = null; continue; }
      const a = read(attributes);
      const where = a.file ?? (a.classname && a.classname !== 'test' ? a.classname : null);
      const test = { ...(a.file && { file: a.file }), name: [where, ...suites.filter(s => s && s !== where), a.name ?? '(unnamed)'].filter(Boolean).join(' > ').slice(0, 500), outcome: 'passed', ms: Number.isFinite(Number(a.time)) ? Math.round(Number(a.time) * 1000) : null };
      tests.push(test);
      current = empty ? null : test;
    } else if (current && !close) {
      if (name === 'failure') current.outcome = 'failed';
      else if (name === 'error') current.outcome = 'error';
      else if (name === 'skipped' && current.outcome === 'passed') current.outcome = 'skipped';
      // Surefire and Playwright record a retried pass this way. It is a flake, not a pass.
      else if (name === 'flakyFailure' || name === 'flakyError') current.outcome = 'flaky';
      // The first reason is kept, because a flake may not fail again to give another.
      if (/fail|error/i.test(name) && !current.why && why(attributes)) current.why = why(attributes);
    }
  }
  return tests;
}

function read(text) {
  return Object.fromEntries([...text.matchAll(/([\w.:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map(([, k, a, b]) => [k, decode(a ?? b)]));
}
