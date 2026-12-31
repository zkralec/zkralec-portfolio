/**
 * Typesetting for content strings, applied by the schemas in src/content.config.ts so every
 * page gets it without asking. MDX bodies get the same quotes from Astro's smartypants.
 *
 * - Straight quotes become curly: St. Mary's → St. Mary’s, "word" → “word”.
 * - Product names that shouldn't break across lines are joined with no-break spaces.
 *
 * Only for text people read: never run it on URLs, ids or other machine values.
 */

const unbreakable = [
  'Microsoft 365',
  'Power Platform',
  'Power Apps',
  'Power Automate',
  'Entra ID',
  'Windows 11',
  'Security+ CE',
  'Codegeist 2026',
];
const unbreakablePattern = new RegExp(
  unbreakable.map((name) => name.replace(/[+]/g, '\\+')).join('|'),
  'g',
);

export function typeset(text: string): string {
  return (
    text
      // An apostrophe inside a word or before a year: don't, Mary's, ’26.
      .replace(/(\p{L})'(\p{L})/gu, '$1’$2')
      .replace(/'(\d{2})\b/g, '’$1')
      // Opening quotes follow a space, an opening bracket, a dash or the start.
      .replace(/(^|[\s([{—–-])"/g, '$1“')
      .replace(/"/g, '”')
      .replace(/(^|[\s([{—–-])'/g, '$1‘')
      .replace(/'/g, '’')
      .replace(unbreakablePattern, (name) => name.replace(/ /g, ' '))
  );
}
