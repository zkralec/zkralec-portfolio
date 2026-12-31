// /work/shots/<name>.avif: each part of a screenshot that a project's page shows (`short.shots` in
// src/content/work), cut from the original in public/images. Built once, as static files.
import type { APIRoute, GetStaticPaths } from 'astro';
import { getWork } from '../../../lib/content';
import { compress, nameOf, type Crop } from '../../../lib/shots';

interface Props {
  src: string;
  crop: Crop;
}

export const getStaticPaths: GetStaticPaths = async () =>
  (await getWork()).flatMap(({ data }) =>
    (data.short?.shots ?? []).flatMap(({ src, crop, small }) => [
      { params: { name: nameOf(src) }, props: { src, crop } },
      { params: { name: nameOf(src, true) }, props: { src, crop: small } },
    ]),
  );

export const GET: APIRoute<Props> = async ({ props: { src, crop } }) =>
  new Response(new Uint8Array(await compress(src, crop)), {
    headers: { 'Content-Type': 'image/avif' },
  });
