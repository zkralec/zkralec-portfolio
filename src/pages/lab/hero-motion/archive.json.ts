// The commit archive as /lab/hero-motion's worker reads it: numbers only, no messages or names,
// with the design tokens the particles use. Built once, as a static file.
import type { APIRoute } from 'astro';
import dataset from '../../../data/commits.json';
import {
  paintStyleFromTokens,
  styleFromTokens,
} from '../../../lib/archive-form';
import { toRows } from '../../../lib/archive';
import { readTokens } from '../../../lib/color';
import type { ArchiveFile } from '../../../scripts/hero-motion/messages';
import tokensCss from '../../../styles/tokens.css?raw';

const tokens = readTokens(tokensCss);

export const GET: APIRoute = () =>
  Response.json({
    rows: toRows(dataset),
    form: styleFromTokens(tokens),
    paint: paintStyleFromTokens(tokens),
  } satisfies ArchiveFile);
