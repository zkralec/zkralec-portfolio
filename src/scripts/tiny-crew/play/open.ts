/** Opens a set by its name. */
import type { Name } from '../layouts';
import { load } from './assets';
import { Hello } from './hello';
import { Hero } from './hero';
import { breath } from './math';
import { Triage } from './triage';

type Which<N extends Name> = N extends `triage-${string}`
  ? Triage
  : N extends `hello-${string}`
    ? Hello
    : Hero;

/** `keep` holds on to the picture, so that it can be saved. */
export async function open<N extends Name>(
  canvas: HTMLCanvasElement,
  name: N,
  keep = false,
): Promise<Which<N>> {
  const assets = await load(name);
  await breath();
  const Set = name.startsWith('triage') ? Triage : name.startsWith('hello') ? Hello : Hero; // prettier-ignore
  return new Set(canvas, name, assets, keep) as Which<N>;
}
