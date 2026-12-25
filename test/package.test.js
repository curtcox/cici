import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { repository } from './fixture.js';

const home = fileURLToPath(new URL('..', import.meta.url));

test('the installed package has every file it needs, and not the cases', t => {
  const repo = repository(t, { 'src/a.js': '1;' }), dir = join(repo.root, '.git/package'), run = (command, args, cwd) => execFileSync(command, args, { cwd, encoding: 'utf8', stdio: 'pipe' });
  repo.put({ '.git/package/x': '', 'cici.json': '{"repos":["o/r"]}', 'src/a.js': '2;' });
  repo.commit('Tidy');
  const [{ filename, files }] = JSON.parse(run('npm', ['pack', '--json', '--offline', '--pack-destination', dir], home));
  assert.deepEqual(files.filter(f => /^judge\/(cases|measured)/.test(f.path)), []);
  run('tar', ['xzf', filename], dir);
  run(process.execPath, [join(dir, 'package/src/cli.js'), 'judge', '--prompt', '.git/prompt.md', '--store', '.git/store'], repo.root);
  assert.match(readFileSync(join(repo.root, '.git/prompt.md'), 'utf8'), /You review one change/);
});
