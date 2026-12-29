/**
 * The Bay as water. A grid over the drawing knows which cells are wet, waves run through those and come back
 * from the real shore, and it finds the way by water from anywhere to anywhere. Shared by the takes on the Bay.
 */
import type { Picture } from '../ink';
import type { Renderer } from '../render';
import type { Box, Place } from '../rest';

/** About how wide a cell is, how fast waves run, both in px, and how long they last in seconds. */
const CELL = 4;
const RUNS = 150;
const LASTS = 1.5;
/** Seconds between two looks at the water. */
const STEP = 1 / 120;
/** How long the shore keeps the light's glow. */
const KEEPS = 1.6;
/** And how long the water stays dark where something was in the way. */
const DARK = 0.12;
/** What it costs to go through a cell this close to the shore, on top of 10. */
const CLOSE = [0, 30, 8, 2];

export function createWater() {
  let columns = 0;
  let rows = 0;
  let left = 0;
  let top = 0;
  let wide = 1;
  let tall = 1;
  /** 0 on land, or how many cells it is to the shore, up to 4. */
  let depth = new Uint8Array(0);
  /** The wet cells, each one's four neighbors (itself where there's land) and how calm it is. */
  let cells = new Int32Array(0);
  let beside = new Int32Array(0);
  let calm = new Float32Array(0);
  let height = new Float32Array(0);
  let speed = new Float32Array(0);
  let data = new Float32Array(0);
  /** For every cell on the grid, the closest one a boat can get to. */
  let harbor = new Int32Array(0);
  /** What it costs from every cell to the goal. */
  let cost = new Int32Array(0);
  let goal = -1;
  let texture: WebGLTexture | undefined;
  let late = 0;

  const cellAt = (x: number, y: number) => {
    const column = Math.min(
      columns - 1,
      Math.max(0, Math.floor((x - left) / wide)),
    );
    const row = Math.min(rows - 1, Math.max(0, Math.floor((y - top) / tall)));
    return row * columns + column;
  };
  const middle = (cell: number): Place => ({
    x: left + ((cell % columns) + 0.5) * wide,
    y: top + (Math.floor(cell / columns) + 0.5) * tall,
  });
  const wet = (x: number, y: number) =>
    x > left &&
    y > top &&
    x < left + columns * wide &&
    y < top + rows * tall &&
    depth[cellAt(x, y)] > 0;

  /** Goes outward from some cells, closest first, through those `through` lets it. */
  function spread(
    from: number[],
    through: (cell: number) => boolean,
    visit: (cell: number, before: number) => void,
  ) {
    const seen = new Uint8Array(columns * rows);
    let edge = from;
    for (const cell of from) seen[cell] = 1;
    while (edge.length) {
      const next: number[] = [];
      for (const cell of edge) {
        const column = cell % columns;
        for (const to of [
          column > 0 ? cell - 1 : -1,
          column < columns - 1 ? cell + 1 : -1,
          cell - columns,
          cell + columns,
        ]) {
          if (to < 0 || to >= seen.length || seen[to] || !through(to)) continue;
          seen[to] = 1;
          visit(to, cell);
          next.push(to);
        }
      }
      edge = next;
    }
  }

  return {
    get texture() {
      return texture;
    },
    wet,
    /** Lays the grid over a painted Bay. `inside`: a spot that's surely in open water. */
    fit(painted: Picture, inside: Place) {
      columns = Math.ceil(painted.width / CELL);
      rows = Math.ceil(painted.height / CELL);
      left = painted.x;
      top = painted.y;
      wide = painted.width / columns;
      tall = painted.height / rows;
      const count = columns * rows;
      const density = painted.columns / painted.width;
      const cover = new Uint8Array(count);
      depth = new Uint8Array(count);
      for (let i = 0; i < count; i++) {
        let sum = 0;
        for (const u of [0.2, 0.5, 0.8])
          for (const v of [0.2, 0.5, 0.8]) {
            const x = Math.floor(((i % columns) + u) * wide * density);
            const y = Math.floor(
              (Math.floor(i / columns) + v) * tall * density,
            );
            sum += painted.pixels[(y * painted.columns + x) * 2] ?? 0;
          }
        cover[i] = sum / 9;
        depth[i] = cover[i] > 70 ? 4 : 0;
      }
      // Only what a boat can reach from the open Bay.
      const open = new Uint8Array(count);
      const start = cellAt(inside.x, inside.y);
      open[start] = 1;
      spread(
        [start],
        (cell) => depth[cell] > 0,
        (cell) => (open[cell] = 1),
      );
      const all = Array.from({ length: count }, (_, i) => i);
      // How far it is to the shore. The drawing's soft edge out at sea isn't one.
      let shore = all.filter((i) => depth[i] === 0);
      for (let far = 1; far < 4; far++) {
        const next: number[] = [];
        for (const cell of shore)
          for (const to of [cell - 1, cell + 1, cell - columns, cell + columns])
            if (depth[to] === 4) {
              depth[to] = far;
              next.push(to);
            }
        shore = next;
      }
      harbor = new Int32Array(count).fill(-1);
      const reachable = all.filter((i) => open[i] && depth[i] > 1);
      for (const cell of reachable) harbor[cell] = cell;
      spread(
        reachable,
        () => true,
        (cell, before) => {
          if (harbor[cell] < 0) harbor[cell] = harbor[before];
        },
      );
      cells = Int32Array.from(all.filter((i) => depth[i] > 0));
      beside = new Int32Array(cells.length * 4);
      calm = new Float32Array(cells.length);
      cells.forEach((cell, k) => {
        [cell - 1, cell + 1, cell - columns, cell + columns].forEach(
          (to, n) => {
            beside[k * 4 + n] = depth[to] > 0 ? to : cell;
          },
        );
        // Out at sea the waves run off instead of coming back.
        const fades = 1 - cover[cell] / 255;
        calm[k] = Math.exp(-STEP / LASTS) * (1 - 0.09 * fades);
      });
      height = new Float32Array(count);
      speed = new Float32Array(count);
      data = new Float32Array(count * 2);
      cost = new Int32Array(count);
      goal = -1;
    },
    /** Moves the water on, and hands it to the graphics card. */
    flow(dt: number, renderer: Renderer) {
      if (!cells.length) return;
      late = Math.min(late + dt, STEP * 6);
      const stiff = ((RUNS * STEP) / wide) ** 2;
      for (; late >= STEP; late -= STEP) {
        for (let k = 0; k < cells.length; k++) {
          const i = cells[k];
          const n = k * 4;
          const pull =
            height[beside[n]] +
            height[beside[n + 1]] +
            height[beside[n + 2]] +
            height[beside[n + 3]] -
            4 * height[i];
          speed[i] = (speed[i] + stiff * pull - height[i] * 0.0006) * calm[k];
        }
        for (let k = 0; k < cells.length; k++) {
          const i = cells[k];
          height[i] += speed[i];
        }
      }
      const cools = Math.exp(-dt / KEEPS);
      const clears = Math.exp(-dt / DARK);
      for (let k = 0; k < cells.length; k++) {
        const i = cells[k];
        data[i * 2] = Math.max(-9, Math.min(9, height[i]));
      }
      // The shoreline is as much on land as on the water.
      for (let at = 1; at < data.length; at += 2)
        data[at] *= data[at] < 0 ? clears : cools;
      texture = renderer.field(columns, rows, data, texture);
    },
    still() {
      height.fill(0);
      speed.fill(0);
      data.fill(0);
    },
    /** Pushes the water up (or down) around a spot, by so many px. */
    push(x: number, y: number, radius: number, by: number) {
      const reach = Math.ceil((radius * 2) / wide);
      const cell = cellAt(x, y);
      const column = cell % columns;
      const row = Math.floor(cell / columns);
      for (
        let r = Math.max(0, row - reach);
        r <= Math.min(rows - 1, row + reach);
        r++
      )
        for (
          let c = Math.max(0, column - reach);
          c <= Math.min(columns - 1, column + reach);
          c++
        ) {
          const i = r * columns + c;
          if (!depth[i]) continue;
          const dx = left + (c + 0.5) * wide - x;
          const dy = top + (r + 0.5) * tall - y;
          height[i] += by * Math.exp(-(dx * dx + dy * dy) / (radius * radius));
        }
    },
    /** The light is here: the shore around it keeps some of that for a while. */
    light(x: number, y: number, radius: number, level: number) {
      const reach = Math.ceil((radius * 1.8) / wide);
      const cell = cellAt(x, y);
      const column = cell % columns;
      const row = Math.floor(cell / columns);
      for (
        let r = Math.max(0, row - reach);
        r <= Math.min(rows - 1, row + reach);
        r++
      )
        for (
          let c = Math.max(0, column - reach);
          c <= Math.min(columns - 1, column + reach);
          c++
        ) {
          const dx = left + (c + 0.5) * wide - x;
          const dy = top + (r + 0.5) * tall - y;
          const at = (r * columns + c) * 2 + 1;
          const glow =
            level * Math.exp(-(dx * dx + dy * dy) / (radius * radius));
          if (glow > data[at]) data[at] = glow;
        }
    },
    /** Something stands in the water here: it's darker around that. */
    shade(x: number, y: number, radius: number, level: number) {
      const reach = Math.ceil((radius * 1.6) / wide);
      const cell = cellAt(x, y);
      const column = cell % columns;
      const row = Math.floor(cell / columns);
      for (
        let r = Math.max(0, row - reach);
        r <= Math.min(rows - 1, row + reach);
        r++
      )
        for (
          let c = Math.max(0, column - reach);
          c <= Math.min(columns - 1, column + reach);
          c++
        ) {
          const i = r * columns + c;
          if (!depth[i]) continue;
          const dx = left + (c + 0.5) * wide - x;
          const dy = top + (r + 0.5) * tall - y;
          const off = (dx * dx + dy * dy) / (radius * radius);
          const dark = -level * Math.exp(-off * off);
          if (dark < data[i * 2 + 1]) data[i * 2 + 1] = dark;
        }
    },
    /** The same behind a name, all of it, so it can be read where it crosses a river. */
    veil(
      { left: from, right: to, top: high, bottom: low }: Box,
      level: number,
    ) {
      const soft = 7;
      for (let y = high - soft; y < low + soft; y += tall)
        for (let x = from - soft; x < to + soft; x += wide) {
          if (x < left || y < top || x >= left + columns * wide) continue;
          if (y >= top + rows * tall) continue;
          const off = Math.max(from - x, x - to, high - y, y - low, 0);
          const at = cellAt(x, y) * 2 + 1;
          data[at] = Math.min(data[at], -level * (1 - off / soft));
        }
    },
    height: (x: number, y: number) => height[cellAt(x, y)] ?? 0,
    /** The closest spot to this one that a boat can get to. */
    nearest(x: number, y: number): Place {
      const cell = harbor[cellAt(x, y)];
      return cell >= 0 ? middle(cell) : { x, y };
    },
    /** Sets where to go: from then on `ahead` knows the way there from anywhere. */
    aim(to: Place) {
      const cell = harbor[cellAt(to.x, to.y)];
      if (cell < 0 || cell === goal) return;
      goal = cell;
      cost.fill(-1);
      // Closest first, with a list for every price on the way.
      const lists: number[][] = Array.from({ length: 64 }, () => []);
      cost[cell] = 0;
      lists[0].push(cell);
      let waiting = 1;
      for (let price = 0; waiting > 0; price++) {
        const list = lists[price & 63];
        while (list.length) {
          const at = list.pop() as number;
          waiting--;
          if (cost[at] !== price) continue;
          for (let r = -1; r <= 1; r++)
            for (let c = -1; c <= 1; c++) {
              if (!r && !c) continue;
              const next = at + r * columns + c;
              const own = depth[next];
              if (!own) continue;
              const sum = price + (r && c ? 14 : 10) + (CLOSE[own] ?? 0);
              if (cost[next] >= 0 && cost[next] <= sum) continue;
              cost[next] = sum;
              lists[sum & 63].push(next);
              waiting++;
            }
        }
      }
    },
    /** How far it still is to the goal by water, in px. */
    far(from: Place) {
      const cell = harbor[cellAt(from.x, from.y)];
      return cell < 0 || cost[cell] < 0 ? 0 : (cost[cell] / 10) * wide;
    },
    /** The furthest spot on the way to the goal that can be reached from here in a straight line. */
    ahead(from: Place, furthest = 110): Place {
      let cell = harbor[cellAt(from.x, from.y)];
      if (cell < 0 || goal < 0) return from;
      let best = middle(cell);
      const clear = (to: Place) => {
        const far = Math.hypot(to.x - from.x, to.y - from.y);
        const steps = Math.ceil(far / (wide * 0.5));
        for (let i = 1; i <= steps; i++) {
          const u = i / steps;
          const at = cellAt(
            from.x + (to.x - from.x) * u,
            from.y + (to.y - from.y) * u,
          );
          if (depth[at] < 2) return false;
        }
        return true;
      };
      for (let i = 0; i < 80 && cell !== goal; i++) {
        let next = cell;
        for (let r = -1; r <= 1; r++)
          for (let c = -1; c <= 1; c++) {
            const to = cell + r * columns + c;
            if (cost[to] >= 0 && cost[to] < cost[next]) next = to;
          }
        if (next === cell) break;
        cell = next;
        const spot = middle(cell);
        const far = Math.hypot(spot.x - from.x, spot.y - from.y);
        if (far > furthest) break;
        if (i < 2 || clear(spot)) best = spot;
      }
      return best;
    },
  };
}

export type Water = ReturnType<typeof createWater>;
