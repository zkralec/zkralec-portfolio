// PreToolUse hook for Edit|Write: denies an edit that adds a native-scroll violation.
// It runs the project's own rules: the `nativeScrollOnly` ESLint rules (through the project
// config, so they apply only where eslint.config.js applies them, to src/**) and the exported
// `nativeScrollStylesheetRules` for CSS, which ESLint can't parse. It compares the file before
// and after the edit, so only violations the edit introduces are denied.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const SCRIPT = /\.(?:[cm]?[jt]sx?|astro)$/;
const STYLESHEET = /\.(?:css|astro)$/;
const MARKER = 'Native scroll only';

const input = JSON.parse(readFileSync(0, 'utf8'));
const root = process.env.CLAUDE_PROJECT_DIR || input.cwd;
const filePath = path.resolve(input.cwd ?? root, input.tool_input?.file_path ?? '');
const rel = path.relative(root, filePath);
const inSrc = rel.startsWith(`src${path.sep}`);

if (!inSrc || !(SCRIPT.test(filePath) || STYLESHEET.test(filePath))) process.exit(0);

const before = existsSync(filePath) ? readFileSync(filePath, 'utf8') : '';
const after = proposedContent(input.tool_name, input.tool_input, before);
// Not an edit this hook understands, or one the tool itself will reject.
if (after === null) process.exit(0);

const [eslintBefore, eslintAfter] = SCRIPT.test(filePath)
  ? await lintBoth(before, after)
  : [[], []];
const findings = [
  ...introduced(eslintBefore, eslintAfter),
  ...introduced(await stylesheetFindings(before), await stylesheetFindings(after)),
];
if (findings.length === 0) process.exit(0);

const reason = [
  `Blocked: this edit to ${rel} breaks the native-scroll rule (CLAUDE.md, "Scroll: native only").`,
  // A selector can match twice at one spot (an import's imported and local names).
  ...new Set(findings.map((f) => `  ${rel}:${f.line}:${f.column}  ${f.message}`)),
  'Reach the same goal with native scroll: see the ALLOWED list in CLAUDE.md.',
].join('\n');
process.stdout.write(
  JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: reason,
    },
  }),
);

/** The file's content after the edit, or null when the edit can't apply. */
function proposedContent(tool, args, current) {
  if (tool === 'Write') return typeof args.content === 'string' ? args.content : null;
  if (tool !== 'Edit') return null;
  const { old_string: from, new_string: to, replace_all: all } = args;
  if (typeof from !== 'string' || typeof to !== 'string' || !current.includes(from)) return null;
  if (all) return current.split(from).join(to);
  const at = current.indexOf(from);
  return current.slice(0, at) + to + current.slice(at + from.length);
}

async function lintBoth(...texts) {
  const { ESLint } = await import('eslint');
  const eslint = new ESLint({
    cwd: root,
    ruleFilter: ({ ruleId }) =>
      ruleId === 'no-restricted-imports' || ruleId === 'no-restricted-syntax',
  });
  if (await eslint.isPathIgnored(filePath)) return [[], []];
  return Promise.all(
    texts.map(async (text) => {
      if (!text) return [];
      const [result] = await eslint.lintText(text, { filePath });
      return result.messages.filter((m) => m.message.includes(MARKER));
    }),
  );
}

async function stylesheetFindings(text) {
  if (!text || !STYLESHEET.test(filePath)) return [];
  const { nativeScrollStylesheetRules } = await import(
    pathToFileURL(path.join(root, 'eslint.config.js')).href
  );
  // In .astro files only <style> blocks are CSS; keep offsets so line numbers stay right.
  const blocks = filePath.endsWith('.astro')
    ? [...text.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)].map((m) => ({
        css: m[1],
        offset: m.index + m[0].indexOf(m[1]),
      }))
    : [{ css: text, offset: 0 }];
  return blocks.flatMap(({ css, offset }) =>
    nativeScrollStylesheetRules.flatMap(({ pattern, message }) =>
      [...css.matchAll(new RegExp(pattern.source, 'g'))].map((m) => ({
        message,
        ...position(text, offset + m.index),
      })),
    ),
  );
}

function position(text, index) {
  const lines = text.slice(0, index).split('\n');
  return { line: lines.length, column: lines.at(-1).length + 1 };
}

/** Findings in `after` beyond the count of the same message in `before`. */
function introduced(beforeList, afterList) {
  const budget = new Map();
  for (const f of beforeList) budget.set(f.message, (budget.get(f.message) ?? 0) + 1);
  return afterList.filter((f) => {
    const left = budget.get(f.message) ?? 0;
    budget.set(f.message, left - 1);
    return left <= 0;
  });
}
