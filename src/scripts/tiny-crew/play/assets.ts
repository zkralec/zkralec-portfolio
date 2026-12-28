/** What a scene needs from the server: its models, and the pictures of the set it plays in. */
import { LinearFilter, LinearMipmapLinearFilter, Texture } from 'three';
import cartUrl from '../../../assets/lab/tiny-crew/models/cart.bin?url';
import crewUrl from '../../../assets/lab/tiny-crew/models/crew.bin?url';
import lettersUrl from '../../../assets/lab/tiny-crew/models/letters.bin?url';
import helloTall from '../../../assets/lab/tiny-crew/plates/hello-tall.webp?url';
import helloTallBare from '../../../assets/lab/tiny-crew/plates/hello-tall-bare.webp?url';
import helloWide from '../../../assets/lab/tiny-crew/plates/hello-wide.webp?url';
import helloWideBare from '../../../assets/lab/tiny-crew/plates/hello-wide-bare.webp?url';
import triageTall from '../../../assets/lab/tiny-crew/plates/triage-tall.webp?url';
import triageTallBare from '../../../assets/lab/tiny-crew/plates/triage-tall-bare.webp?url';
import triageWide from '../../../assets/lab/tiny-crew/plates/triage-wide.webp?url';
import triageWideBare from '../../../assets/lab/tiny-crew/plates/triage-wide-bare.webp?url';
import whenTall from '../../../assets/lab/tiny-crew/plates/when-tall.webp?url';
import whenTallBare from '../../../assets/lab/tiny-crew/plates/when-tall-bare.webp?url';
import whenWide from '../../../assets/lab/tiny-crew/plates/when-wide.webp?url';
import whenWideBare from '../../../assets/lab/tiny-crew/plates/when-wide-bare.webp?url';
import workTall from '../../../assets/lab/tiny-crew/plates/work-tall.webp?url';
import workTallBare from '../../../assets/lab/tiny-crew/plates/work-tall-bare.webp?url';
import workWide from '../../../assets/lab/tiny-crew/plates/work-wide.webp?url';
import workWideBare from '../../../assets/lab/tiny-crew/plates/work-wide-bare.webp?url';
import { layouts, type Name } from '../layouts';
import { Pack } from './pack';

const plates: Record<Name, [base: string, bare: string]> = {
  'when-wide': [whenWide, whenWideBare],
  'work-wide': [workWide, workWideBare],
  'when-tall': [whenTall, whenTallBare],
  'work-tall': [workTall, workTallBare],
  'hello-wide': [helloWide, helloWideBare],
  'hello-tall': [helloTall, helloTallBare],
  'triage-wide': [triageWide, triageWideBare],
  'triage-tall': [triageTall, triageTallBare],
};

/** Every model is loaded once, by whoever needs it first. */
const packs = new Map<string, Promise<Pack>>();
function pack(url: string): Promise<Pack> {
  let loading = packs.get(url);
  if (!loading) packs.set(url, (loading = Pack.load(url)));
  return loading;
}

export interface Assets {
  crew: Pack;
  /** The headline's letters, or what the crew carries tickets with. */
  own: Pack;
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
  const [base, bare] = plates[name];
  const [crew, own, ...pictures] = await Promise.all([
    pack(crewUrl),
    pack(layouts[name].shed ? cartUrl : lettersUrl),
    picture(base),
    picture(bare),
  ]);
  return { crew, own, base: pictures[0], bare: pictures[1] };
}
