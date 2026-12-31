/**
 * How the light colors a screenshot. Each spot goes from black through the project's color to nearly white,
 * by how bright it is, or how dark if the screenshot is light. So its text is always the brightest thing in it.
 *
 * The canvas does this in src/scripts/light/shot.ts. Without the canvas it's an SVG filter,
 * src/components/light/LitFilter.astro.
 */
type Color = readonly [number, number, number];

/** Dark parts are lifted, so panels still show: FLOOR + (1 - FLOOR) * value ^ CURVE. */
export const FLOOR = 0.075;
export const CURVE = 0.62;
/** The value that gets the project's color as it is, and how much of it is left at the bright end. */
export const KNEE = 0.72;
export const LEFT = 0.12;
/** What red, green and blue add to how bright a spot is. */
export const GRAY: Color = [0.299, 0.587, 0.114];

/** A value's color, 0 to 1 each. */
export function lit(value: number, color: Color): Color {
  const lifted = FLOOR + (1 - FLOOR) * value ** CURVE;
  const up = Math.max(0, lifted - KNEE) / (1 - KNEE);
  const down = Math.min(1, lifted / KNEE);
  const mix = (part: number) =>
    part * down + (1 - LEFT * (1 - part) - part) * up;
  return [mix(color[0]), mix(color[1]), mix(color[2])];
}
