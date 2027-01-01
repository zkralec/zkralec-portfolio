/**
 * Whether the processor draws the pages, a few frames a second. It does on GitHub's machines, which have no graphics
 * card, and wherever E2E_SOFTWARE is set, to see what they see.
 */
export const software =
  process.platform !== 'darwin' || !!process.env.E2E_SOFTWARE;
/** How many times as long as usual something may take. */
export const patience = software ? 6 : 1;
