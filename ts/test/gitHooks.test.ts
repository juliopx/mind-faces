import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

/*
 * The optional git hooks (CONTRIBUTING.md, "Git hooks"), run as a contributor runs them:
 * each script as a child process against a throwaway tree.
 *   scripts/check-commit-msg.mjs  the commit-msg hook: Conventional Commits
 *   scripts/scan-staged.mjs       the pre-commit hook: secrets in the staged content
 */

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const script = (name: string): string => join(ROOT, 'scripts', name);

interface Run { status: number | null; out: string }
const run = (args: string[], cwd: string = ROOT): Run => {
  const result = spawnSync(process.execPath, args, { cwd, encoding: 'utf8' });
  return { status: result.status, out: `${result.stdout}${result.stderr}` };
};

const scratch: string[] = [];
const tempDir = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'mind-faces-hooks-'));
  scratch.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const put = (root: string, path: string, text: string): void => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
};

describe('check-commit-msg: Conventional Commits', () => {
  const check = (message: string): Run => {
    const file = join(tempDir(), 'COMMIT_EDITMSG');
    writeFileSync(file, message);
    return run([script('check-commit-msg.mjs'), file]);
  };

  it.each([
    'feat(avatar): add the pear shape',
    'fix(c): keep the blink inside its box\n\nThe body explains why.\n',
    'feat(faces)!: rename the state ids\n\nBREAKING CHANGE: the ids changed.',
    'docs: link the design notes',
    'chore(deps): bump vite',
    '# a comment git strips\n\nperf(cube): skip the empty rows',
    'Revert "feat(avatar): add the pear shape"',
    'fixup! fix(c): keep the blink inside its box',
    'Merge branch \'develop\' into feat/pear',
    'fix(c): round once\n\nCo-authored-by: Jane Doe <jane@example.com>',
    'fix(c): round once\n\nCo-authored-by: Example Model (Example Agent) <noreply@example.com>',
  ])('accepts %j', (message) => {
    expect(check(message).status).toBe(0);
  });

  it.each([
    ['no type', 'add the pear shape'],
    ['an unknown type', 'feature(avatar): add the pear shape'],
    ['an empty description', 'fix(c): '],
    ['a capitalised type', 'Fix(c): round once'],
    ['no space after the colon', 'fix(c):round once'],
    ['an empty message', '# only a comment\n'],
    ['a co-author trailer with no email', 'fix(c): round once\n\nCo-authored-by: Jane Doe'],
    ['a co-author template left unfilled', 'fix(c): round once\n\nCo-authored-by: <model name> (<tool>) <noreply@example.com>'],
  ])('rejects %s and says what the form is', (_label, message) => {
    const result = check(message);
    expect(result.status).toBe(1);
    expect(result.out).toContain('Conventional Commits');
  });
});

describe('scan-staged: secrets in what is about to be committed', () => {
  // Built from pieces so this file never holds a match itself.
  const PRIVATE_KEY = `-----BEGIN ${'OPENSSH'} PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjEAAAAA\n-----END ${'OPENSSH'} PRIVATE KEY-----\n`;
  const GITHUB_TOKEN = `gh${'p'}_${'a1B2c3D4e5'.repeat(4)}`;
  const NPM_TOKEN = `np${'m'}_${'Z9y8X7w6V5'.repeat(4)}`;

  const repo = (): string => {
    const root = tempDir();
    const git = (...args: string[]) => spawnSync('git', args, { cwd: root, encoding: 'utf8' });
    git('init', '-q');
    return root;
  };
  const stage = (root: string, path: string, text: string): void => {
    put(root, path, text);
    spawnSync('git', ['add', '--', path], { cwd: root });
  };
  const scan = (root: string): Run => run([script('scan-staged.mjs'), '--root', root]);

  it('passes clean staged content', () => {
    const root = repo();
    stage(root, 'src/a.ts', 'export const greeting = "hello";\n');
    stage(root, '.env.example', 'API_TOKEN=\n');
    expect(scan(root).status).toBe(0);
  });

  it.each([
    ['a private key', 'keys/id', PRIVATE_KEY, 'keys/id:1', 'private-key'],
    ['a GitHub token', 'src/a.ts', `const t = "${GITHUB_TOKEN}";\n`, 'src/a.ts:1', 'token'],
    ['an npm token', 'notes.md', `line one\n${NPM_TOKEN}\n`, 'notes.md:2', 'token'],
    ['a secret assigned to a secret name', 'config.sh', `export API_SECRET="${'k3y'.repeat(6)}"\n`, 'config.sh:1', 'secret-assignment'],
    ['an env file', '.env', 'X=1\n', '.env', 'env-file'],
    ['a local env file', 'ts/.env.local', 'X=1\n', 'ts/.env.local', 'env-file'],
  ])('refuses %s, naming the place and the rule but never the value', (_label, path, text, where, rule) => {
    const root = repo();
    stage(root, path, text);
    const result = scan(root);
    expect(result.status).toBe(1);
    expect(result.out).toContain(where);
    expect(result.out).toContain(rule);
    expect(result.out).not.toContain(GITHUB_TOKEN);
    expect(result.out).not.toContain(NPM_TOKEN);
  });

  it('leaves references and placeholders alone', () => {
    const root = repo();
    stage(root, 'ci.yml', 'env:\n  NODE_AUTH_TOKEN: ${{ secrets.NPM_TOKEN }}\n  API_SECRET: $API_SECRET\n  PASSWORD: "<your password>"\n');
    expect(scan(root).status).toBe(0);
  });

  it('reads the index, not the working tree', () => {
    const root = repo();
    stage(root, 'src/a.ts', 'export {};\n');
    put(root, 'src/a.ts', `const t = "${GITHUB_TOKEN}";\n`);
    expect(scan(root).status).toBe(0);
  });

  it('honours an allowlist entry, which needs a reason', () => {
    const root = repo();
    stage(root, 'docs/keys.md', PRIVATE_KEY);
    stage(root, 'scripts/secret-allowlist.txt', 'docs/keys.md:private-key  a documented sample key, never used\n');
    expect(scan(root).status).toBe(0);

    stage(root, 'scripts/secret-allowlist.txt', 'docs/keys.md:private-key\n');
    const result = scan(root);
    expect(result.status).toBe(2);
    expect(result.out).toContain('reason');
  });
});
