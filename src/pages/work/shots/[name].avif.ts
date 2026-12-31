// /work/shots/<name>.avif: what a project's page shows of a screenshot (`short.shots` in src/content/work), cut
// from the original in public/images, and <name>-small.avif for phones. Built once, as static files.
import type { APIRoute, GetStaticPaths } from 'astro';
import { getWork, type Shot } from '../../../lib/content';
import { compress, compressSmall, nameOf } from '../../../lib/shots';

interface Props {
  shot: Shot;
  phone: boolean;
}

export const getStaticPaths: GetStaticPaths = async () =>
  (await getWork()).flatMap(({ data }) =>
    (data.short?.shots ?? []).flatMap((shot) =>
      [false, true].map((phone) => ({
        params: { name: nameOf(shot.src, phone) },
        props: { shot, phone },
      })),
    ),
  );

export const GET: APIRoute<Props> = async ({ props: { shot, phone } }) => {
  const { src, crop, small } = shot;
  const picture = await (phone
    ? compressSmall(src, small)
    : compress(src, crop));
  return new Response(new Uint8Array(picture), {
    headers: { 'Content-Type': 'image/avif' },
  });
};
