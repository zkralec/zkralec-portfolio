/**
 * The commit archive in its hero form: one ring per repo, earliest first commit innermost, chosen
 * from the study at /lab/archive. Each line a commit added or deleted is a particle, and each
 * commit is a star. This module turns src/data/commits.json into the plain arrays a renderer
 * needs: scripts/poster draws the static poster from them, and the particle engine will take them
 * as its rest pose. It has no DOM, no clock and no Math.random, so the same data and style always
 * give the same arrays.
 *
 * Every ring runs clockwise through its repo's history, each from its own starting angle. In the
 * study about half the stars were lost among their lines; here three things keep every star
 * visible:
 * - Spacing. A ring widens with its lines and commits, and each commit owns a cell of its ring
 *   big enough for its star, so stars never overlap, however many small commits come in a row.
 * - Halo. No line comes within --particle-star-halo of a star. A line that would is moved to the
 *   edge of that clearing, so no line is lost and the clearing gets a bright rim.
 * - Size. A star is three to ten times as wide as a line, by how many lines its commit has.
 */
import {
  families,
  fromRows,
  random,
  type Commit,
  type Row,
} from './archive.ts';

/** One draw call's worth of particles, index-aligned. */
export interface ParticleArrays {
  count: number;
  /** particleId() of each particle. */
  ids: Float64Array;
  /** Rest positions, x y z per particle, in disc units: radius 1, centered on 0, y up, z 0. */
  positions: Float32Array;
  /** sRGB bytes, r g b per particle, exactly as in tokens.css. */
  colors: Uint8Array;
  /** Diameters, in disc units. */
  sizes: Float32Array;
}

/** A repo's ring, in disc units. */
export interface Ring {
  /** Index into the dataset's repos. */
  repo: number;
  inner: number;
  outer: number;
}

export interface ArchiveForm {
  /** Every line, in commit order. Draw first, at --particle-line-alpha. */
  lines: ParticleArrays;
  /** Every commit, oldest first. Draw on top, at full strength. */
  stars: ParticleArrays;
  /** Innermost first. */
  rings: Ring[];
}

/** Colors and sizes; styleFromTokens reads them from tokens.css. Sizes are in disc units. */
export interface FormStyle {
  /** #rrggbb per language family, in `families` order. */
  ramp: string[];
  /** #rrggbb of a private repo's star. */
  private: string;
  line: number;
  starMin: number;
  starMax: number;
  /** The clear space between a star's edge and the nearest line. */
  halo: number;
}

/** The form's style from readTokens(tokens.css). */
export function styleFromTokens(tokens: Record<string, string>): FormStyle {
  const read = (name: string) => {
    if (!tokens[name]) throw new Error(`tokens.css has no value for ${name}`);
    return tokens[name];
  };
  return {
    ramp: families.map((family) => read(`--color-ramp-${family.stop}`)),
    private: read('--color-particle-private'),
    line: Number(read('--particle-line-scale')),
    starMin: Number(read('--particle-star-scale-min')),
    starMax: Number(read('--particle-star-scale-max')),
    halo: Number(read('--particle-star-halo')),
  };
}

/** How a renderer paints the form. The poster script and the live canvas share it. */
export interface PaintStyle {
  /** #rrggbb of the page canvas. */
  canvas: string;
  lineAlpha: number;
  /** The least a line and a star may measure across, in CSS pixels. */
  lineFloor: number;
  starFloor: number;
  /** The clear space around a star, in disc radii, and the least it may measure, in CSS pixels. */
  halo: number;
  haloFloor: number;
  /** The glow's alpha at the star's edge. */
  glow: number;
}

/** What the painter needs from readTokens(tokens.css). */
export function paintStyleFromTokens(
  tokens: Record<string, string>,
): PaintStyle {
  const read = (name: string) => {
    if (!tokens[name]) throw new Error(`tokens.css has no value for ${name}`);
    return tokens[name];
  };
  return {
    canvas: read('--color-canvas'),
    lineAlpha: parseFloat(read('--particle-line-alpha')),
    lineFloor: parseFloat(read('--particle-line-size')),
    starFloor: parseFloat(read('--particle-star-floor')),
    halo: parseFloat(read('--particle-star-halo')),
    haloFloor: parseFloat(read('--particle-star-halo-floor')),
    glow: parseFloat(read('--particle-star-glow')),
  };
}

// ----------------------------------------------------------------------------------------- IDs

const SLOTS = 2 ** 20;

/**
 * A particle's stable id: its commit's first 32 bits, then its slot in that commit (0 is the
 * star, n is the nth line). It depends on nothing else, so a particle keeps its id when new
 * commits or repos join the dataset, whatever its index becomes. 52 bits: a plain, exact number.
 */
export const particleId = (seed: number, slot: number) => seed * SLOTS + slot;

/** The commit (the first 8 characters of its id) and slot behind a particle id. */
export function parseParticleId(id: number): { commit: string; slot: number } {
  return {
    commit: Math.floor(id / SLOTS)
      .toString(16)
      .padStart(8, '0'),
    slot: id % SLOTS,
  };
}

// ------------------------------------------------------------------------------------- Geometry

const TAU = Math.PI * 2;
const GOLDEN = (Math.sqrt(5) - 1) / 2;

/** The disc's hole, and the gap between two rings. */
export const HOLE = 0.4;
const GAP = 0.0045;
/** How much of the disc's width the rings share equally; the rest goes by weight. */
const EVEN = 0.3;
/** A commit widens its ring as much as this many square-rooted lines. */
const STAR_WEIGHT = 0.8;
/** A commit's cell is this many times the square around its star and halo. */
const CELL = 1.15;
/** The most of a ring that cells may take before they shrink. */
const MAX_CELLS = 0.8;
/** Above 1, only the big commits get the big stars. */
const SIZE_CURVE = 1.7;
/** Lines within this many clearings of a star are pressed outward, into its rim. */
const RIM = 1.5;
const MAX_PASSES = 200;
/** How far a star strays from its even spacing, as a share of the star and its halo. */
const JITTER = 0.5;

/** Clockwise from 12 o'clock, y up. */
function place(out: Float32Array, i: number, radius: number, turn: number) {
  out[i * 3] = radius * Math.sin(turn * TAU);
  out[i * 3 + 1] = radius * Math.cos(turn * TAU);
}

function particleArrays(count: number): ParticleArrays {
  return {
    count,
    ids: new Float64Array(count),
    positions: new Float32Array(count * 3),
    colors: new Uint8Array(count * 3),
    sizes: new Float32Array(count),
  };
}

const bytes = (hex: string) =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** Rows come from toRows(commits.json); the page can inline them without any messages. */
export function archiveForm(rows: Row[], style: FormStyle): ArchiveForm {
  const archive = fromRows(rows);
  const { commits, repos } = archive;
  if (new Set(commits.map((commit) => commit.seed)).size !== commits.length)
    throw new Error(
      'Two commits share their first 32 bits, so ids would clash.',
    );
  const crowded = commits.find((commit) => commit.lines >= SLOTS);
  if (crowded)
    throw new Error(
      `A commit has ${crowded.lines} lines; ids hold ${SLOTS - 1}.`,
    );

  const lines = particleArrays(archive.lines);
  const stars = particleArrays(commits.length);

  // Ring widths: an equal share each, plus one that grows with the repo's lines and commits.
  const weights = repos.map(
    (repo) => Math.sqrt(repo.lines) + STAR_WEIGHT * repo.commits,
  );
  const weightSum = weights.reduce((sum, weight) => sum + weight, 0);
  const width = 1 - HOLE - GAP * (repos.length - 1);
  let edge = HOLE;
  const rings = repos.map((repo, i): Ring => {
    const inner = edge;
    const outer =
      inner +
      width * (EVEN / repos.length + ((1 - EVEN) * weights[i]) / weightSum);
    edge = outer + GAP;
    return { repo: repo.index, inner, outer };
  });

  const mostLines = Math.log1p(Math.max(...commits.map((c) => c.lines))) || 1;
  const diameter = (commit: Commit) =>
    style.starMin +
    (style.starMax - style.starMin) *
      (Math.log1p(commit.lines) / mostLines) ** SIZE_CURVE;
  const ramp = style.ramp.map(bytes);
  const grey = bytes(style.private);

  // Lines are laid out ring by ring but stored in commit order.
  const firstLine = new Map<Commit, number>();
  let next = 0;
  for (const commit of commits) {
    firstLine.set(commit, next);
    next += commit.lines;
  }

  rings.forEach((ring, r) => {
    const radius = (ring.inner + ring.outer) / 2;
    const half = (ring.outer - ring.inner) / 2;
    const own = commits.flatMap((commit, index) =>
      commit.repo === ring.repo ? [{ commit, index }] : [],
    );
    // Each commit's cell, as a share of the ring; the lines share the rest equally.
    const cells = own.map(
      ({ commit }) =>
        (CELL * (diameter(commit) + 2 * style.halo) ** 2) /
        (2 * half * TAU * radius),
    );
    const asked = cells.reduce((sum, cell) => sum + cell, 0);
    const room = repos[r].lines ? MAX_CELLS : 1;
    const fit = Math.min(1, room / asked);
    const perLine = repos[r].lines ? (1 - asked * fit) / repos[r].lines : 0;

    // Rings start a golden angle apart; from one shared angle, first commits line up as a seam.
    let turn = r * GOLDEN;
    own.forEach(({ commit, index }, k) => {
      const cell = cells[k] * fit;
      const share = commit.lines * perLine + cell;
      const size = diameter(commit);

      // The star closes its commit's arc. Across the ring, golden-ratio steps keep a run of
      // small commits evenly spaced, and a little jitter keeps them from reading as rows.
      const slack = Math.max(0, half - size / 2);
      const jitter =
        (random(commit.seed, 0, 2) - 0.5) * JITTER * (size + 2 * style.halo);
      const across = (((k * GOLDEN) % 1) * 2 - 1) * slack + jitter;
      place(
        stars.positions,
        index,
        radius + Math.min(slack, Math.max(-slack, across)),
        turn + share - cell / 2,
      );
      stars.ids[index] = particleId(commit.seed, 0);
      stars.sizes[index] = size;
      stars.colors.set(commit.private ? grey : ramp[commit.family], index * 3);

      let family = 0;
      let familyEnd = commit.perFamily[0];
      const first = firstLine.get(commit)!;
      for (let line = 0; line < commit.lines; line++) {
        const p = first + line;
        // Added lines take their file's family, deleted ones their commit's.
        if (line < commit.added)
          while (line >= familyEnd) familyEnd += commit.perFamily[++family];
        else family = commit.family;
        place(
          lines.positions,
          p,
          radius + (random(commit.seed, line, 1) * 2 - 1) * half,
          turn + ((line + random(commit.seed, line, 0)) / commit.lines) * share,
        );
        lines.ids[p] = particleId(commit.seed, line + 1);
        lines.sizes[p] = style.line;
        lines.colors.set(ramp[family], p * 3);
      }
      turn += share;
    });
  });

  clearHalos(lines, stars, style.halo);
  return { lines, stars, rings };
}

/** Moves every line that falls within `halo` of a star to the rim of that star's clearing. */
function clearHalos(
  lines: ParticleArrays,
  stars: ParticleArrays,
  halo: number,
) {
  const clearing = Array.from(
    stars.sizes,
    (size) => size / 2 + halo + (lines.sizes[0] ?? 0) / 2,
  );
  const reach = Math.max(...clearing) * RIM;
  const cellOf = (value: number) => Math.floor((value + 2) / reach);
  const grid = new Map<number, number[]>();
  for (let s = 0; s < stars.count; s++) {
    const key =
      cellOf(stars.positions[s * 3]) * 4096 +
      cellOf(stars.positions[s * 3 + 1]);
    grid.set(key, [...(grid.get(key) ?? []), s]);
  }
  /** The star whose clearing (times `scale`) the point is deepest in. */
  const deepest = (x: number, y: number, scale: number) => {
    let found: { star: number; dx: number; dy: number; d: number } | undefined;
    let depth = 0;
    for (let i = cellOf(x) - 1; i <= cellOf(x) + 1; i++)
      for (let j = cellOf(y) - 1; j <= cellOf(y) + 1; j++)
        for (const star of grid.get(i * 4096 + j) ?? []) {
          const dx = x - stars.positions[star * 3];
          const dy = y - stars.positions[star * 3 + 1];
          const d = Math.hypot(dx, dy);
          const inside = 1 - d / (clearing[star] * scale);
          if (inside > depth) {
            depth = inside;
            found = { star, dx, dy, d };
          }
        }
    return found;
  };

  for (let p = 0; p < lines.count; p++) {
    let x = lines.positions[p * 3];
    let y = lines.positions[p * 3 + 1];
    // First press the disc around the star into its rim, then step out of any other clearing.
    // Most lines need one step; a few between overlapping clearings zigzag out in dozens.
    for (let pass = 0; pass < MAX_PASSES; pass++) {
      const hit = deepest(x, y, pass === 0 ? RIM : 1);
      if (!hit) break;
      const c = clearing[hit.star];
      const to = pass === 0 ? c + (hit.d * (RIM - 1)) / RIM : c * 1.02;
      const [ux, uy] = hit.d ? [hit.dx / hit.d, hit.dy / hit.d] : [0, 1];
      x += ux * (to - hit.d);
      y += uy * (to - hit.d);
    }
    lines.positions[p * 3] = x;
    lines.positions[p * 3 + 1] = y;
  }
}
