/**
 * The sliced print: what PrusaSlicer made of the lily (scripts/print/slice.mjs). `facts` are the real
 * print's numbers; the pictures are one layer in every `every`, each stored as runs of lit pixels per row.
 */
export interface LayerFacts {
  printer: string;
  resin: string;
  /** Millimetres. */
  layerHeight: number;
  /** Layers in the real print. */
  total: number;
  /** One layer in this many has a picture here. */
  every: number;
  seconds: number;
  millilitres: number;
  width: number;
  height: number;
  /** Millimetres per pixel. */
  pixel: number;
  /** The lily's own x and y at the corner of the first pixel. */
  origin: [number, number];
  layers: {
    layer: number;
    at: number;
    size: number;
    /** Separate islands of resin in this layer: x, y, pixels. Largest first. */
    blobs: [number, number, number][];
  }[];
}

export class Layers {
  constructor(
    readonly facts: LayerFacts,
    private readonly bytes: Uint8Array,
  ) {}

  /** The picture nearest to a layer of the real print. */
  nearest(layer: number): number {
    const { every, layers } = this.facts;
    return Math.max(0, Math.min(layers.length - 1, Math.round(layer / every)));
  }

  /** Draws one picture into `into` (width x height, one byte a pixel). */
  draw(index: number, into: Uint8Array): void {
    const { width, height, layers } = this.facts;
    const { at, size } = layers[index]!;
    const data = this.bytes.subarray(at, at + size);
    into.fill(0);
    let p = 0;
    for (let y = 0; y < height; y++) {
      const end = p + 2 + ((data[p]! << 8) | data[p + 1]!);
      p += 2;
      while (p < end) {
        const start = (data[p]! << 8) | data[p + 1]!;
        const length = (data[p + 2]! << 8) | data[p + 3]!;
        into.set(data.subarray(p + 4, p + 4 + length), y * width + start);
        p += 4 + length;
      }
    }
  }

  /** Where the islands of a picture are, in the lily's own millimetres. */
  blobs(index: number): { x: number; y: number; size: number }[] {
    const { pixel, origin, layers } = this.facts;
    return layers[index]!.blobs.map(([x, y, size]) => ({
      x: origin[0] + (x + 0.5) * pixel,
      y: origin[1] + (y + 0.5) * pixel,
      size,
    }));
  }
}
