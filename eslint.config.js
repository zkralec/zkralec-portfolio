// @ts-check
import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import astro from 'eslint-plugin-astro';
import jsxA11y from 'eslint-plugin-jsx-a11y-x';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

// Hard rule: native scroll only. No smooth-scroll libraries, scroll pinning, scroll-snap,
// wheel handling or non-passive touchmove listeners. e2e/site.spec.ts checks the same rule in
// the built page, and .claude/hooks/native-scroll-guard.mjs runs these rules (and the
// stylesheet patterns below) on Claude's edits. Every message contains "Native scroll only";
// that hook relies on it.
/** @type {import('eslint').Linter.RulesRecord} */
const nativeScrollOnly = {
  'no-restricted-imports': [
    'error',
    {
      patterns: [
        {
          group: [
            'lenis',
            'lenis/*',
            '@studio-freight/*',
            'locomotive-scroll',
            'smooth-scrollbar',
            'gsap/ScrollTrigger',
            'gsap/ScrollSmoother',
            'gsap/Observer',
          ],
          message:
            'Native scroll only: no smooth-scroll, pinning or scroll-hijacking libraries.',
        },
      ],
    },
  ],
  'no-restricted-syntax': [
    'error',
    {
      selector:
        "CallExpression[callee.property.name='addEventListener'][arguments.0.value=/^(wheel|mousewheel|DOMMouseScroll)$/]",
      message: 'Native scroll only: no wheel listeners.',
    },
    {
      selector: 'JSXAttribute[name.name=/^onWheel(Capture)?$/]',
      message: 'Native scroll only: no wheel handlers.',
    },
    {
      selector: "AssignmentExpression[left.property.name='onwheel']",
      message: 'Native scroll only: no wheel handlers.',
    },
    {
      // A touchmove listener must pass { passive: true } as an object literal.
      selector:
        "CallExpression[callee.property.name='addEventListener'][arguments.0.value='touchmove']:not(:has(> ObjectExpression:has(> Property[key.name='passive'][value.value=true])))",
      message:
        'Native scroll only: touchmove listeners must be { passive: true }.',
    },
    {
      selector: "AssignmentExpression[left.property.name='ontouchmove']",
      message:
        'Native scroll only: use addEventListener with { passive: true } for touchmove.',
    },
    {
      // Catches ScrollSmoother from any entry point, e.g. gsap/all.
      selector: "Identifier[name='ScrollSmoother']",
      message: 'Native scroll only: no ScrollSmoother.',
    },
    {
      selector: 'Property[key.name=/^(pin|pinSpacing|scrollTrigger)$/]',
      message: 'Native scroll only: no scroll pinning.',
    },
    {
      // Matches scroll-snap in strings and Tailwind's snap-x / snap-y / snap-both utilities.
      selector:
        'Literal[value=/scroll-snap|(^|\\s)snap-(x|y|both)(\\s|$)/], TemplateElement[value.raw=/scroll-snap|(^|\\s)snap-(x|y|both)(\\s|$)/]',
      message: 'Native scroll only: no scroll-snap.',
    },
    {
      selector: "Identifier[name='scrollSnapType']",
      message: 'Native scroll only: no scroll-snap.',
    },
  ],
};

// ESLint doesn't parse CSS, so the hook applies these to stylesheets in src/ and to <style>
// blocks in .astro files. The e2e test catches the same thing in the built page.
export const nativeScrollStylesheetRules = [
  {
    pattern: /scroll-snap-type\s*:\s*(?!none\b)/g,
    message: 'Native scroll only: no scroll-snap.',
  },
  {
    pattern: /@apply\b[^;]*\bsnap-(?:x|y|both)\b/g,
    message: 'Native scroll only: no scroll-snap.',
  },
];

export default defineConfig(
  {
    ignores: [
      'dist/',
      '.astro/',
      'build/',
      'config/',
      '.agents/',
      '.claude/',
      '.continue/',
      'playwright-report/',
      'test-results/',
    ],
  },
  js.configs.recommended,
  tseslint.configs.recommended,
  astro.configs['flat/recommended'],
  astro.configs['flat/jsx-a11y-recommended'],
  {
    files: ['**/*.astro'],
    rules: {
      // A wide table scrolls inside a labelled role="region" that takes keyboard focus, so it
      // can be scrolled without a mouse (WCAG 2.1.1). The plugin's default allows tabpanel only.
      'astro/jsx-a11y/no-noninteractive-tabindex': [
        'error',
        {
          tags: [],
          roles: ['tabpanel', 'region'],
          allowExpressionValues: true,
        },
      ],
    },
  },
  {
    files: ['**/*.tsx'],
    ...jsxA11y.configs.recommended,
  },
  {
    files: ['**/*.tsx'],
    ...reactHooks.configs.flat.recommended,
  },
  {
    languageOptions: {
      globals: { ...globals.browser, ...globals.node },
    },
  },
  {
    files: ['src/**'],
    rules: nativeScrollOnly,
  },
);
