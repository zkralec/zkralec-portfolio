// @ts-check
import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import astro from 'eslint-plugin-astro';
import jsxA11y from 'eslint-plugin-jsx-a11y-x';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

// Hard rule: native scroll only. No smooth-scroll libraries, scroll pinning, scroll-snap or
// wheel handling. e2e/site.spec.ts checks the same rule in the built page.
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
      selector: 'Property[key.name=/^(pin|pinSpacing|scrollTrigger)$/]',
      message: 'Native scroll only: no scroll pinning.',
    },
    {
      selector: 'Literal[value=/scroll-snap/]',
      message: 'Native scroll only: no scroll-snap.',
    },
  ],
};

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
