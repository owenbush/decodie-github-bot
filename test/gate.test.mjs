// Runs the real script against a temporary repository, with a stand-in for gh.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

const root = mkdtempSync(join(tmpdir(), 'decodie-bot-'));
after(() => rmSync(root, { recursive: true, force: true }));
const repo = join(root, 'repo');
const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: repo, encoding: 'utf8' }).trim();
mkdirSync(join(repo, 'src/auth'), { recursive: true });
mkdirSync(join(root, 'bin'));
git('init', '-q', '-b', 'main');
writeFileSync(join(repo, 'README.md'), '1');
git('add', '-A');
git('commit', '-qm', 'main');
git('switch', '-qc', 'feature');
writeFileSync(join(repo, 'src/auth/login.ts'), '1');
git('add', '-A');
git('commit', '-qm', 'feature');
const head = git('rev-parse', 'HEAD');
git('init', '-q', '--bare', join(root, 'origin.git'));
git('remote', 'add', 'origin', join(root, 'origin.git'));
git('push', '-q', 'origin', 'HEAD:refs/pull/7/head');
writeFileSync(join(root, 'bin/gh'), `#!/usr/bin/env node
const args = process.argv.slice(2);
require('node:fs').appendFileSync(${JSON.stringify(join(root, 'gh'))}, args.join(' ') + '\\n');
if (args.some((arg) => arg.endsWith('/permission'))) console.log(process.env.PERMISSION);
`);
chmodSync(join(root, 'bin/gh'), 0o755);

function gate(body, { review, permission = 'write', type = 'User', event = {} } = {}) {
  git('checkout', '-q', 'main');
  for (const file of ['gh', 'output']) rmSync(join(root, file), { force: true });
  writeFileSync(join(root, 'output'), '');
  writeFileSync(join(root, 'event.json'), JSON.stringify({
    sender: { login: 'someone', type },
    comment: { id: 5, body, ...(review && { path: 'src/auth/login.ts', line: 1, diff_hunk: '+1', in_reply_to_id: 4 }) },
    ...(review ? { pull_request: { number: 7 } } : { issue: { number: 7, pull_request: {} } }),
    ...event,
  }));
  const result = spawnSync(process.execPath, [join(import.meta.dirname, '../scripts/gate.mjs')], {
    cwd: repo, encoding: 'utf8',
    env: {
      PATH: `${join(root, 'bin')}:${process.env.PATH}`, GITHUB_EVENT_PATH: join(root, 'event.json'), GITHUB_REPOSITORY: 'o/r',
      GITHUB_OUTPUT: join(root, 'output'), TRIGGER_PHRASE: '@decodie-bot', PERMISSION: permission,
    },
  });
  assert.equal(result.status, 0, result.stderr);
  const output = Object.fromEntries(readFileSync(join(root, 'output'), 'utf8').split('\n').filter(Boolean).map((line) => {
    const equals = line.indexOf('=');
    return [line.slice(0, equals), line.slice(equals + 1)];
  }));
  return {
    ...output, ...(output.request && JSON.parse(output.request)),
    gh: existsSync(join(root, 'gh')) ? readFileSync(join(root, 'gh'), 'utf8') : '', head: git('rev-parse', 'HEAD'),
  };
}

test('understands requests', () => {
  const cases = [
    ['@decodie-bot', {}, 'analyze', null],
    ['@decodie-bot analyze this PR', {}, 'analyze', null],
    ['@Decodie-Bot please analyse `src/auth/login.ts`.', {}, 'analyze', 'src/auth/login.ts'],
    ['Hey @decodie-bot, explain src/auth/login.ts', {}, 'explain', 'src/auth/login.ts'],
    ['@decodie-bot explain how login works', {}, 'explain', null],
    ['@decodie-bot overview src/auth/', {}, 'overview', 'src/auth/'],
    ['@decodie-bot /decodie:overview ./src', {}, 'overview', 'src/'],
    ['@decodie-bot summarize this PR', {}, 'overview', './'],
    ['@decodie-bot why does login return 1?', {}, 'question', null],
    ['What does this do @decodie-bot?', {}, 'question', null],
    ['@decodie-bot', { review: true }, 'explain', null],
    ['@decodie-bot is this safe?', { review: true }, 'explain', null],
    ['@decodie-bot analyze', { review: true }, 'analyze', 'src/auth/login.ts'],
  ];
  for (const [body, options, command, target] of cases) {
    const result = gate(body, options);
    assert.deepEqual([result.command, result.target], [command, target], body);
    assert.equal(result.head, head, 'checks out the pull request');
  }
});

test('passes on the reviewed code', () => {
  const result = gate('@decodie-bot is this\nsafe?', { review: true });
  assert.deepEqual([result.path, result.line, result.diffHunk, result.text], ['src/auth/login.ts', 1, '+1', 'is this\nsafe?']);
  assert.match(result.gh, /pulls\/comments\/5\/reactions/);
});

test('only answers people with write access', () => {
  for (const permission of ['read', 'none', '']) {
    const result = gate('@decodie-bot', { permission });
    assert.equal(result.command, undefined);
    assert.notEqual(result.head, head);
    assert.equal(result.gh.trim().split('\n').length, 1, 'only looks up the permission');
  }
  assert.equal(gate('@decodie-bot', { permission: 'admin' }).command, 'analyze');
});

test('ignores comments that are not for it', () => {
  for (const [body, options] of [
    ['hello', {}], ['> @decodie-bot analyze\n\nThanks', {}], ['@decodie-bottle', {}], ['me@decodie-bot', {}],
    ['@decodie-bot', { type: 'Bot' }], ['@decodie-bot', { event: { issue: { number: 7 } } }],
  ]) {
    const result = gate(body, options);
    assert.equal(result.command, undefined, body);
    assert.equal(result.gh, '');
  }
});

test('says when a file does not exist, and never leaves the repository', () => {
  for (const path of ['src/nope.ts', '../secret.txt']) {
    const result = gate(`@decodie-bot explain ${path}`);
    assert.equal(result.command, undefined, path);
    assert.match(result.gh, /can't find/);
  }
  assert.equal(gate('@decodie-bot explain /etc/passwd').target, null);
});

test('a comment cannot add outputs of its own', () => {
  const result = gate('@decodie-bot why?\ncommand=analyze\nfiles=x');
  assert.equal(result.command, 'question');
  assert.equal(result.files, '');
});
