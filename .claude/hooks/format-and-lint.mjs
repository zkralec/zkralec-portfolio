// PostToolUse hook for Edit|Write: formats the changed file with Prettier, then lints it with
// ESLint. Both use the project config and ignore files. A failure goes back to Claude.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const LINTABLE = /\.(?:[cm]?[jt]sx?|astro)$/;

const input = JSON.parse(readFileSync(0, 'utf8'));
const root = process.env.CLAUDE_PROJECT_DIR || input.cwd;
const filePath = path.resolve(input.cwd ?? root, input.tool_input?.file_path ?? '');
const rel = path.relative(root, filePath);
if (rel.startsWith('..') || path.isAbsolute(rel) || !existsSync(filePath)) process.exit(0);

const bin = (name) => path.join(root, 'node_modules', '.bin', name);
const run = (name, args) =>
  spawnSync(bin(name), args, { cwd: root, encoding: 'utf8' });

const problems = [];
// --ignore-unknown skips files Prettier can't parse; .prettierignore still applies.
const prettier = run('prettier', ['--write', '--ignore-unknown', '--log-level', 'warn', rel]);
if (prettier.status !== 0) problems.push(`prettier:\n${prettier.stderr || prettier.stdout}`);

if (LINTABLE.test(filePath)) {
  const eslint = run('eslint', ['--no-warn-ignored', '--max-warnings=0', rel]);
  if (eslint.status !== 0) problems.push(`eslint:\n${eslint.stdout || eslint.stderr}`);
}

if (problems.length) {
  process.stdout.write(
    JSON.stringify({
      decision: 'block',
      reason: `Fix these in ${rel}:\n${problems.join('\n').trim()}`,
    }),
  );
}
