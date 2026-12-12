#!/usr/bin/env node
// The pre-commit hook's check (.githooks/pre-commit): no secret in what is about to be committed. It reads
// the staged content (the index, never the working tree) of every added or changed file and refuses:
//
//   env-file            a .env file (.env, .env.local, …; .env.example, .env.sample and .env.template pass)
//   private-key         a private key block
//   token               a token with a well-known prefix (GitHub, npm, AWS, Slack, Google, Stripe, OpenAI-style)
//   secret-assignment   a literal of 12+ characters assigned to an UPPER_CASE name with KEY, TOKEN, SECRET or
//                       PASSWORD in it (a reference such as $NAME or ${{ secrets.NAME }} passes)
//
// A finding names the file, the line and the rule, never the text. A reviewed exception goes in
// scripts/secret-allowlist.txt (read from the index too): one `<path>:<rule|line>  <reason>` per line.
//
//   node scripts/scan-staged.mjs [--root DIR]
//
// Exit 0 clean, 1 findings, 2 the scan could not run (a gate that cannot run is not a pass).

import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

const ALLOWLIST = 'scripts/secret-allowlist.txt';
const SNIFF_BYTES = 8000;
const TOKEN_PATTERNS = [
  /\bgh[pousr]_[A-Za-z0-9]{36,}/,
  /\bgithub_pat_[A-Za-z0-9_]{22,}/,
  /\bnpm_[A-Za-z0-9]{36,}/,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/,
  /\bAIza[0-9A-Za-z_-]{35}\b/,
  /\b[rs]k_live_[0-9A-Za-z]{24,}/,
  /\bsk-[A-Za-z0-9_-]{32,}/,
];
const PRIVATE_KEY = /-----BEGIN [A-Z ]*PRIVATE KEY(?: BLOCK)?-----/;
const ASSIGNMENT = /\b[A-Z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD)[A-Z0-9_]*["']?\s*[:=]\s*["']?([A-Za-z0-9][A-Za-z0-9_\-+/=.]{11,})/;
const ENV_FILE = /(?:^|\/)\.env(?:\.(?!example$|sample$|template$)[^/]+)?$/;

const argv = process.argv.slice(2);
const at = argv.indexOf('--root');
const root = resolve(at >= 0 && argv[at + 1] ? argv[at + 1] : '.');

const git = (args, input) => execFileSync('git', args, { cwd: root, input, maxBuffer: 1 << 30 });

function fail(message) {
  console.error(`scan-staged: the scan could not run: ${message}`);
  process.exit(2);
}

let staged;
try {
  staged = git(['diff', '--cached', '--name-only', '-z', '--diff-filter=ACMRT']).toString('utf8').split('\0').filter(Boolean);
} catch (error) {
  fail(error.message);
}

/** A file's staged content, or null when it is not in the index. */
function stagedText(path) {
  try {
    return git(['show', `:${path}`]);
  } catch {
    return null;
  }
}

function readAllowlist() {
  const raw = stagedText(ALLOWLIST);
  const entries = [];
  if (!raw) return entries;
  raw.toString('utf8').split(/\r?\n/).forEach((line, index) => {
    const text = line.trim();
    if (!text || text.startsWith('#')) return;
    const match = /^(\S+):([a-z-]+|\d+)(?:\s+(.*))?$/.exec(text);
    if (!match || !match[3]?.trim()) fail(`${ALLOWLIST}:${index + 1}: each entry is \`<path>:<rule|line>  <reason>\`, and the reason is required`);
    entries.push({ path: match[1], selector: match[2] });
  });
  return entries;
}

const allowlist = readAllowlist();
const allowed = (path, line, rule) =>
  allowlist.some((entry) => entry.path === path && (entry.selector === rule || entry.selector === String(line)));

const findings = [];
const report = (path, line, rule, what) => {
  if (!allowed(path, line, rule)) findings.push(`${path}${line ? `:${line}` : ''}: ${rule}: ${what}`);
};

for (const path of staged) {
  if (ENV_FILE.test(path)) report(path, 0, 'env-file', 'an environment file; keep it local (.gitignore) and commit a .env.example');
  const content = stagedText(path);
  if (!content || content.subarray(0, SNIFF_BYTES).includes(0)) continue;
  content.toString('utf8').split('\n').forEach((text, index) => {
    const line = index + 1;
    if (PRIVATE_KEY.test(text)) report(path, line, 'private-key', 'a private key block');
    if (TOKEN_PATTERNS.some((pattern) => pattern.test(text))) report(path, line, 'token', 'a token with a well-known prefix');
    const assigned = ASSIGNMENT.exec(text);
    if (assigned && /\d/.test(assigned[1]) && /[A-Za-z]/.test(assigned[1])) {
      report(path, line, 'secret-assignment', 'a literal assigned to a secret-looking name');
    }
  });
}

if (findings.length) {
  for (const finding of findings) console.error(finding);
  console.error(`scan-staged: ${findings.length} possible secret(s) in the staged content. Remove them (and rotate any real one),`);
  console.error(`or, for a reviewed false positive, add \`<path>:<rule>  <reason>\` to ${ALLOWLIST}.`);
  process.exit(1);
}
