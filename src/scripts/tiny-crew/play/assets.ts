/** What a scene needs from the server: the models once, and the pictures of the set it plays in. */
import { LinearFilter, LinearMipmapLinearFilter, Texture } from 'three';
import crewUrl from '../../../assets/lab/tiny-crew/models/crew.bin?url';
import lettersUrl from '../../../assets/lab/tiny-crew/models/letters.bin?url';
import whenWide from '../../../assets/lab/tiny-crew/plates/when-wide.webp?url';
import whenWideBare from '../../../assets/lab/tiny-crew/plates/when-wide-bare.webp?url';
import workWide from '../../../assets/lab/tiny-crew/plates/work-wide.webp?url';
import workWideBare from '../../../assets/lab/tiny-crew/plates/work-wide-bare.webp?url';
import type { Name } from '../layouts';
import { Pack } from './pack';

const plates: Partial<Record<Name, [string, string]>> = {
  'when-wide': [whenWide, whenWideBare],
  'work-wide': [workWide, workWideBare],
};

let models: Promise<[Pack, Pack]> | undefined;

export interface Assets {
  crew: Pack;
  letters: Pack;
  base: Texture;
  bare: Texture;
}

async function picture(url: string): Promise<Texture> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`No picture at ${url}`);
  const bitmap = await createImageBitmap(await response.blob(), {
    colorSpaceConversion: 'none',
    premultiplyAlpha: 'none',
  });
  const texture = new Texture(bitmap);
  texture.flipY = false; // Its first row is the top
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

export async function load(name: Name): Promise<Assets> {
  const [base, bare] = plates[name] ?? [];
  if (!base || !bare) throw new Error(`No pictures for ${name}`);
  models ??= Promise.all([Pack.load(crewUrl), Pack.load(lettersUrl)]);
  const [[crew, letters], ...pictures] = await Promise.all([
    models,
    picture(base),
    picture(bare),
  ]);
  return { crew, letters, base: pictures[0], bare: pictures[1] };
}
