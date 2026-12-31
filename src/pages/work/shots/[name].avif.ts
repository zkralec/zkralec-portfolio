// /work/shots/<name>.avif: what a project's page shows of a picture in public/images (`short` in
// src/content/work). A screenshot is cut to what matters, and <name>-small.avif is for phones. Artata's own
// pictures come in several widths. All are made once, as static files.
import type { APIRoute, GetStaticPaths } from 'astro';
import { getWork } from '../../../lib/content';
import {
  compress,
  compressOwn,
  compressSmall,
  nameOf,
  versionsOf,
} from '../../../lib/shots';

interface Props {
  make: () => Promise<Buffer>;
}

export const getStaticPaths = (async () => {
  const files = (await getWork()).map(async ({ data: { short } }) => {
    const shots = short.shots.flatMap(({ src, crop, small }) => [
      { name: nameOf(src), make: () => compress(src, crop) },
      { name: nameOf(src, 'small'), make: () => compressSmall(src, small) },
    ]);
    const pictures = short.pictures.map(async ({ src }) =>
      (await versionsOf(src)).widths.map((width) => ({
        name: nameOf(src, width),
        make: () => compressOwn(src, width),
      })),
    );
    return [...shots, ...(await Promise.all(pictures)).flat()];
  });
  return (await Promise.all(files))
    .flat()
    .map(({ name, make }) => ({ params: { name }, props: { make } }));
}) satisfies GetStaticPaths;

export const GET: APIRoute<Props> = async ({ props }) =>
  new Response(new Uint8Array(await props.make()), {
    headers: { 'Content-Type': 'image/avif' },
  });
