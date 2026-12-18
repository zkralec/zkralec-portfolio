/**
 * Dates are stored as data (YYYY-MM in the content files) and formatted here, never typed as
 * labels by hand. Rendered at build time in UTC, so "2026-05" is May 2026 in every time zone.
 */

const monthYear = new Intl.DateTimeFormat('en-US', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

/** "2026-05" → "May 2026". */
export function formatYearMonth(value: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(value);
  if (!match) throw new Error(`Expected YYYY-MM, got "${value}"`);
  return monthYear.format(
    new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 1)),
  );
}
