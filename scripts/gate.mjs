// Decides whether to answer a comment, checks out the pull request and tells the next steps what to do.
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';

const { GITHUB_EVENT_PATH, GITHUB_OUTPUT, GITHUB_REPOSITORY: repo, TRIGGER_PHRASE } = process.env;
const event = JSON.parse(readFileSync(GITHUB_EVENT_PATH, 'utf8'));
const { comment, issue, sender } = event;
const review = Boolean(comment?.path);

const run = (command, args, options = {}) => execFileSync(command, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...options });
const api = (...args) => run('gh', ['api', ...args]).trim();
const stop = (reason) => {
  console.log(reason);
  process.exit(0);
};

if (!comment || !(issue?.pull_request || event.pull_request)) stop('This is not a comment on a pull request.');
if (!TRIGGER_PHRASE.trim()) throw new Error('trigger-phrase is empty');

// Quoted lines are someone else's words.
const written = comment.body.split('\n').filter((line) => !line.trimStart().startsWith('>')).join('\n');
const phrase = TRIGGER_PHRASE.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const mention = new RegExp(`(?<![\\w@/.-])${phrase}(?![\\w-])`, 'i');
if (sender.type === 'Bot' || !mention.test(written)) stop(`${TRIGGER_PHRASE} was not mentioned.`);

// Anyone can comment on a public repository, and every answer costs money.
const permission = api(`repos/${repo}/collaborators/${sender.login}/permission`, '--jq', '.permission');
if (!['admin', 'write'].includes(permission)) stop(`${sender.login} does not have write access, so there is no answer.`);

const number = issue?.number ?? event.pull_request.number;
const comments = review ? `repos/${repo}/pulls/comments/${comment.id}` : `repos/${repo}/issues/comments/${comment.id}`;
try {
  api('--method', 'POST', `${comments}/reactions`, '-f', 'content=eyes', '--silent');
} catch {
  console.log('Could not add a reaction.');
}

// The code is only read, never run. Comment events check out the default branch or a merge commit.
const shallow = run('git', ['rev-parse', '--is-shallow-repository']).trim() === 'true';
run('git', ['fetch', '--quiet', '--no-tags', ...(shallow ? ['--depth=1'] : []), 'origin', `refs/pull/${number}/head`]);
run('git', ['checkout', '--quiet', '--force', '--detach', 'FETCH_HEAD']);

const text = written.replace(mention, '').trim();
const after = written.slice(written.search(mention)).replace(mention, '');
const start = /^[\s,:;-]*(?:(?:please|can you|could you)\s+)*\/?(?:decodie:)?(analy[sz]e|explain|overview|summari[sz]e)\b/i.exec(after);
const word = start?.[1].toLowerCase() ?? '';
let command;
if (/^analy/.test(word)) command = 'analyze';
else if (/^(overview|summari)/.test(word)) command = 'overview';
else if (word) command = 'explain';
else if (review) command = 'explain';
else command = text ? 'question' : 'analyze';

let target = null;
if (start) {
  const words = after.slice(start[0].length).split(/\s+/).map((item) => item.replace(/^[`"'([]+|[`"')\],;:!?.]+$/g, '')).filter(Boolean);
  const looksLikePath = (item) => /^[\w@.][\w@./+-]*$/.test(item) && (/\.\w+$/.test(item) || item.endsWith('/') || item.includes('/'));
  target = words.map(find).find(Boolean) ?? null;
  if (!target && words[0] && looksLikePath(words[0])) {
    const body = `I can't find \`${words[0]}\` in this pull request's code.`;
    const place = review
      ? `repos/${repo}/pulls/${number}/comments/${comment.in_reply_to_id ?? comment.id}/replies`
      : `repos/${repo}/issues/${number}/comments`;
    api('--method', 'POST', place, '-f', `body=${body}`, '--silent');
    stop('The file does not exist.');
  }
}
if (!target && review && command !== 'explain') target = comment.path;
if (!target && command === 'overview') target = './';

const output = (name, value) => appendFileSync(GITHUB_OUTPUT, `${name}=${value}\n`);
output('command', command);
output('number', number);
output('files', command === 'analyze' && target ? target : '');
output('request', JSON.stringify({
  command, text, target,
  ...(review && { path: comment.path, line: comment.line ?? comment.original_line, diffHunk: (comment.diff_hunk ?? '').slice(-20_000) }),
}));
console.log(`Command: ${command}${target ? `, target: ${target}` : ''}`);

/** The path of a tracked file, or of a folder with a slash at the end, or undefined. */
function find(item) {
  const path = item.replace(/^\.\//, '').replace(/\/+$/, '');
  if (!path || path === '.' || /[\n\r,]/.test(path) || path.split('/').includes('..') || path.startsWith('/')) return undefined;
  const files = run('git', ['ls-files', '-z', '--', `:(literal)${path}`]).split('\0').filter(Boolean);
  if (files.length === 0) return undefined;
  return files[0] === path ? path : `${path}/`;
}
