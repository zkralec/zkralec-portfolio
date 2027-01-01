/**
 * Artata's lily as a file: src/assets/light/artata-lily.bin, written by scripts/lily/export.ts and
 * unpacked by the ribbon's worker. Particles are in an order that puts neighbors next to each other
 * and stored as steps from one to the next, one column of bytes at a time, which gzip likes.
 *
 * Header: the count as a 32-bit number. Then per particle x low, x high, y low, y high, z low,
 * z high (steps, zigzag), red, green, blue (steps, wrapping).
 */

export interface Lily {
  /** x, y and z per particle, between -1 and 1. y goes up and z toward the viewer. */
  positions: Float32Array;
  /** r g b per particle. */
  colors: Uint8Array;
}

/** Positions are rounded to one of this many places across the flower. */
export const STEPS = 1024;
/** Colors keep this many of their 8 bits. */
const SHADES = 5;
const COLUMNS = 9;

/** How far along a Hilbert curve through a square of STEPS by STEPS a place is. */
function hilbert(x: number, y: number) {
  let at = 0;
  for (let s = STEPS / 2; s > 0; s /= 2) {
    const rx = x & s ? 1 : 0;
    const ry = y & s ? 1 : 0;
    at += s * s * ((3 * rx) ^ ry);
    if (ry === 0) {
      if (rx === 1) [x, y] = [STEPS - 1 - x, STEPS - 1 - y];
      [x, y] = [y, x];
    }
  }
  return at;
}

export function packLily({ positions, colors }: Lily): Uint8Array {
  const count = positions.length / 3;
  let reach = 0;
  for (let i = 0; i < count; i++)
    reach = Math.max(
      reach,
      Math.hypot(positions[i * 3], positions[i * 3 + 1]),
      Math.abs(positions[i * 3 + 2]),
    );
  const places = Array.from({ length: count }, (_, i) =>
    Array.from({ length: 3 }, (_, k) =>
      Math.min(
        STEPS - 1,
        Math.floor(((positions[i * 3 + k] / reach + 1) / 2) * STEPS),
      ),
    ),
  );
  const order = places
    .map(([x, y], i) => ({ i, at: hilbert(x, y) }))
    .sort((a, b) => a.at - b.at)
    .map(({ i }) => i);
  const out = new Uint8Array(4 + count * COLUMNS);
  new DataView(out.buffer).setUint32(0, count, true);
  const before = new Array<number>(6).fill(0);
  order.forEach((from, i) => {
    const put = (column: number, value: number) => {
      out[4 + column * count + i] = value;
    };
    places[from].forEach((place, k) => {
      const step = place - before[k];
      const zigzag = step < 0 ? -2 * step - 1 : 2 * step;
      put(k * 2, zigzag & 255);
      put(k * 2 + 1, zigzag >> 8);
      before[k] = place;
    });
    for (let c = 0; c < 3; c++) {
      const shade = colors[from * 3 + c] >> (8 - SHADES);
      put(6 + c, shade - before[3 + c]);
      before[3 + c] = shade;
    }
  });
  return out;
}

export function unpackLily(bytes: Uint8Array): Lily {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = view.getUint32(0, true);
  const positions = new Float32Array(count * 3);
  const colors = new Uint8Array(count * 3);
  const before = new Array<number>(6).fill(0);
  for (let i = 0; i < count; i++) {
    const get = (column: number) => bytes[4 + column * count + i];
    for (let k = 0; k < 3; k++) {
      const zigzag = get(k * 2) | (get(k * 2 + 1) << 8);
      before[k] += zigzag & 1 ? -(zigzag + 1) / 2 : zigzag / 2;
      positions[i * 3 + k] = ((before[k] + 0.5) / STEPS) * 2 - 1;
    }
    for (let c = 0; c < 3; c++) {
      before[3 + c] = (before[3 + c] + get(6 + c)) & 255;
      colors[i * 3 + c] = (before[3 + c] * 255) / ((1 << SHADES) - 1);
    }
  }
  return { positions, colors };
}
