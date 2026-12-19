// sitemap.xml, built from the pages that ship: home and every case study. /styleguide and /lab
// stay out (both are noindex).
import type { APIRoute } from 'astro';
import { getWork } from '../lib/content';

export const GET: APIRoute = async ({ site }) => {
  const paths = [
    '/',
    ...(await getWork()).map((entry) => `/work/${entry.id}/`),
  ];
  const urls = paths
    .map((path) => `  <url>\n    <loc>${new URL(path, site)}</loc>\n  </url>`)
    .join('\n');
  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`,
    { headers: { 'Content-Type': 'application/xml; charset=utf-8' } },
  );
};
