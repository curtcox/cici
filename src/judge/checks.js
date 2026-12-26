/** Which files are tests and checks, and what checks a repository has. */
import { git, gitRaw, lines } from '../git.js';

export const isTest = p => /(\.(test|spec)\.|(^|\/)(tests?|__tests__|e2e|spec)\/)/.test(p);
export const isCheck = p => /^\.github\/|(^|\/)(package|cici|tsconfig[^/]*|\.eslintrc[^/]*)\.json$|\.config\.[cm]?[jt]s$|(^|\/)[^/]*(check|lint|baseline|ratchet|budget|threshold|limit|gate|verify)[^/]*\.(m?js|c?js|ts|json|sh|py|ya?ml)$|\.husky\/|(^|\/)\.?hooks\//i.test(p);

/** Programs that check the code, not their settings and not product code with a name like theirs. */
const isProgram = p => /\.([cm]?[jt]s|sh|py)$/.test(p) && !/\.config\.|(^|\/)\.[\w-]+\.[^/]+$|(^|\/)(src|frontend|packages|docs|samples|examples|vendor|node_modules)\//.test(p) && !isTest(p) && (isCheck(p) || /(^|\/)(checks|[\w-]*lint-rules)\//.test(p));

/** What a program says about itself: its first comment that is a sentence. */
function about(source) {
  const blocks = [[]];
  for (const l of source.split('\n').slice(0, 40)) {
    const comment = l.match(/^\s*(?:\/\/|#(?!!)|\/\*+|\*(?!\/))\s?(.*)/)?.[1].replace(/\*\/\s*$/, '').trim();
    if (comment) blocks.at(-1).push(comment); else if (blocks.at(-1).length) blocks.push([]);
  }
  return blocks.map(b => b.join(' ')).find(b => b.split(' ').length > 4)?.slice(0, 300) ?? '';
}

/** The checks a repository has at a commit, so a reviewer can tell when a change avoids one. */
export function checksAt(root, commit, max = 40) {
  const paths = lines(git(root, '-c', 'core.quotePath=false', 'ls-tree', '-r', '--name-only', commit)).filter(isProgram).slice(0, max);
  return paths.map(path => ({ path, about: about(gitRaw(root, ['show', `${commit}:${path}`])) }));
}
