/**
 * The ways the ribbon at /lab/ribbon can be drawn. A style is how much of each effect it takes, 0 to
 * 1, so one turns into another without a cut, and the last one is a mix.
 */
export interface Amounts {
  /** Threads weave over and under each other. */
  braid: number;
  /** Light runs down the threads. */
  current: number;
  /** The ribbon opens across whatever room there is. */
  burst: number;
  /** Stretches of it swing toward the viewer. */
  near: number;
  /** It comes apart, and every thread finds its own way around the text. */
  river: number;
}

const plain: Amounts = { braid: 0, current: 0, burst: 0, near: 0, river: 0 };

export const styles = {
  base: { name: 'Base', amounts: plain },
  braid: { name: 'A Braid', amounts: { ...plain, braid: 1 } },
  current: { name: 'B Current', amounts: { ...plain, current: 1 } },
  burst: { name: 'C Burst', amounts: { ...plain, burst: 1 } },
  close: { name: 'D Close pass', amounts: { ...plain, near: 1 } },
  river: { name: 'E River', amounts: { ...plain, current: 0.7, river: 1 } },
  mix: {
    name: 'F Best mix',
    amounts: { braid: 1, current: 0.6, burst: 1, near: 0, river: 0 },
  },
} satisfies Record<string, { name: string; amounts: Amounts }>;

export type StyleName = keyof typeof styles;
export const styleNames = Object.keys(styles) as StyleName[];
