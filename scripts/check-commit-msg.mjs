#!/usr/bin/env node
// The commit-msg hook's check (.githooks/commit-msg): the subject follows Conventional Commits, with the
// types CONTRIBUTING.md lists ("Commits and pull requests"), and any `Co-authored-by:` trailer has git's
// `Name <email>` form. Git's own subjects pass: `Merge …`, `Revert "…"`, and `fixup!`/`squash!`/`amend!`.
// Whether a commit needs a co-author trailer cannot be told from the message, so that is not checked.
//
//   node scripts/check-commit-msg.mjs <message-file>
//
// Exit 0 valid, 1 not.

import { readFileSync } from 'node:fs';

const TYPES = ['feat', 'fix', 'perf', 'refactor', 'docs', 'test', 'build', 'ci', 'chore'];
const SUBJECT = new RegExp(`^(?:${TYPES.join('|')})(?:\\([a-z0-9][a-z0-9._/-]*\\))?!?: \\S`);
const GIT_SUBJECT = /^(?:Merge |Revert "|(?:fixup|squash|amend)! )/;
const CO_AUTHOR = /^co-authored-by:/i;
const CO_AUTHOR_FORM = /^Co-authored-by: [^<>\s][^<>]* <[^<>\s@]+@[^<>\s@]+>$/i;

const file = process.argv[2];
if (!file) {
  console.error('usage: check-commit-msg.mjs <message-file>');
  process.exit(2);
}

// Git strips comment lines and the cut-off scissors part before it records the message.
const text = readFileSync(file, 'utf8').replace(/\r\n/g, '\n').split(/^# -+ >8 -+$/m)[0];
const lines = text.split('\n').filter((line) => !line.startsWith('#'));
const subject = lines.find((line) => line.trim() !== '') ?? '';

const problems = [];
if (!GIT_SUBJECT.test(subject) && !SUBJECT.test(subject)) {
  problems.push(subject ? `the subject "${subject}" is not <type>(<scope>): <description>` : 'the message is empty');
}
for (const line of lines.filter((candidate) => CO_AUTHOR.test(candidate))) {
  if (!CO_AUTHOR_FORM.test(line.trim())) problems.push(`"${line.trim()}" is not "Co-authored-by: Name <email>"`);
}

if (problems.length) {
  for (const problem of problems) console.error(`commit-msg: ${problem}`);
  console.error(`commit-msg: use Conventional Commits, e.g. "feat(avatar): add the pear shape" or "fix(c): …"; types: ${TYPES.join(', ')}.`);
  console.error('commit-msg: see CONTRIBUTING.md, "Commits and pull requests".');
  process.exit(1);
}
