import { defineCollection } from 'astro:content';
import { file, glob } from 'astro/loaders';
import { z } from 'astro/zod';
import { typeset } from './lib/typeset';

/** Text people read: curly quotes and unbreakable product names (src/lib/typeset.ts). */
const text = z.string().transform(typeset);
/** A month as data. Pages format it with src/lib/dates.ts; never store a typed label. */
const yearMonth = z.string().regex(/^\d{4}-\d{2}$/, 'Use YYYY-MM');
const link = z.object({ label: text, href: z.string() });

const profile = defineCollection({
  loader: file('src/content/profile.yaml'),
  schema: z.object({
    nav: z.array(link),
    contactLinks: z.array(link.extend({ value: text })),
    resume: z.object({
      // Leave href empty to swap the download button for a mailto request.
      href: z.string().nullish(),
      publicPath: z.string(),
      requestHref: z.string(),
    }),
    hero: z.object({
      title: text,
      specialization: text,
      description: text,
      primaryCta: link,
    }),
    heroNotes: z.array(z.object({ label: text, value: text })),
    education: z.object({
      school: text,
      degree: text,
      minor: text,
      gpa: text,
      graduated: yearMonth,
    }),
    certification: z.object({
      name: text,
      date: yearMonth,
    }),
  }),
});

const experience = defineCollection({
  loader: file('src/content/experience.yaml'),
  schema: z.object({
    order: z.number().int(),
    company: text,
    role: text,
    start: yearMonth,
    /** null while the role is current. */
    end: yearMonth.nullable(),
    location: text.optional(),
    details: z.array(text),
  }),
});

const techStack = defineCollection({
  loader: file('src/content/tech-stack.yaml'),
  schema: z.object({
    order: z.number().int(),
    category: text,
    items: z.array(text),
  }),
});

/** A month range from content data; `end: null` while the work is ongoing. */
const period = z.object({ start: yearMonth, end: yearMonth.nullable() });
/**
 * Repos in src/data/commits.json that a project's counts and dates come from: "owner/name" for
 * a public repo, or a private repo's label (scripts/commits/config.ts, labeledPrivate).
 */
const repos = z.array(z.string()).default([]);

/** A [column, row] cell in a diagram layout, counted from 0. */
const cell = z.tuple([z.number().int().min(0), z.number().int().min(0)]);

/**
 * An architecture diagram, drawn as inline SVG by src/components/work/ArchitectureDiagram.astro.
 * Each node sits in a grid cell twice: `at` in the wide layout (up to 4 columns) and `narrow` in
 * the one for small screens (up to 2 columns).
 */
const architecture = z
  .object({
    /** What the diagram shows, in a sentence or two: the figure's caption and its name. */
    caption: text,
    nodes: z
      .array(
        z.object({
          id: z.string(),
          /** One to three words. */
          label: text,
          /** A short line under the label. */
          note: text.optional(),
          /** A person, platform or service outside the project: drawn dashed. */
          external: z.boolean().default(false),
          /** On a team project, the part I built: drawn in the highlight color. */
          mine: z.boolean().default(false),
          at: cell,
          narrow: cell,
        }),
      )
      .min(2),
    edges: z.array(
      z.object({
        from: z.string(),
        to: z.string(),
        /**
         * When the nodes don't line up: bend horizontally first (hv), vertically first (vh), or
         * leave sideways, run up or down the gap beside the target, and enter its side (hvh).
         */
        route: z.enum(['hv', 'vh', 'hvh']).default('hv'),
      }),
    ),
  })
  .superRefine((value, ctx) => {
    const ids = new Set(value.nodes.map((node) => node.id));
    for (const edge of value.edges)
      for (const end of [edge.from, edge.to])
        if (!ids.has(end))
          ctx.addIssue({
            code: 'custom',
            message: `Edge ${edge.from} → ${edge.to}: no node "${end}"`,
          });
    for (const layout of ['at', 'narrow'] as const) {
      const cells = value.nodes.map((node) => node[layout].join(','));
      if (new Set(cells).size !== cells.length)
        ctx.addIssue({
          code: 'custom',
          message: `Two nodes share a cell in the ${layout} layout`,
        });
      const maxColumn = layout === 'at' ? 3 : 1;
      for (const node of value.nodes)
        if (node[layout][0] > maxColumn)
          ctx.addIssue({
            code: 'custom',
            message: `${node.id}: the ${layout} layout has columns 0–${maxColumn}`,
          });
    }
  });

/** A part of a picture, in its own pixels: from its left, from its top, how wide and how tall. */
const crop = z.tuple([
  z.number().int().min(0),
  z.number().int().min(0),
  z.number().int().positive(),
  z.number().int().positive(),
]);
/** A screenshot on a project's page, and the parts of it that the light points out. */
const shot = z.object({
  src: z.string(),
  /** What it's called where it can't be seen. */
  title: text,
  /** Not needed for one of `screenshots` below, which has it. */
  alt: text.optional(),
  /** What shows of it on a wide screen. */
  crop,
  /**
   * What shows on a phone: parts of it one under the other, in a picture this wide, which is little enough that
   * its text can be read there. A part that's wider has to be one line of text, and that wraps.
   */
  small: z.object({ width: z.number().int().positive(), parts: z.array(crop) }),
  /** Each has a caption under the picture. `at` is just what it's about, in the original's pixels. */
  spots: z
    .array(z.object({ caption: text, at: crop }))
    .min(2)
    .max(3),
});
/** A picture that the project made itself. It keeps its colors, and where it's clear the page shows. */
const picture = z.object({
  src: z.string(),
  title: text,
  alt: text,
  caption: text.optional(),
});
/** What a project's page says before its full story: about 300 words, the title and the lines included. */
const short = z.object({
  problem: text,
  /** On a team project, what all of us built. `built` is then what I did. */
  team: text.optional(),
  built: text,
  shots: z.array(shot).max(3).default([]),
  pictures: z.array(picture).default([]),
  decision: text,
  result: text,
});

/**
 * A project with a page of its own, /work/<id>/. Its MDX body is the full story, which waits behind a button:
 * Problem and constraints, My role, Architecture, Key decisions and tradeoffs, Results, What's next. The page
 * renders everything else from this data.
 */
const work = defineCollection({
  loader: glob({ base: './src/content/work', pattern: '*.mdx' }),
  schema: z.object({
    order: z.number().int(),
    title: text,
    /** A designation for the card and the page header, such as where or for what it was built. */
    context: text,
    /** One sentence: what came out of it. The page's lead and the home card's text. */
    outcome: text,
    /** What the home page and its own say about it, in one sentence, and one plain line of proof under that. */
    line: text,
    proof: text,
    short,
    /** A few words for the facts list; the body's "My role" section says the rest. */
    role: text,
    /** For work without repos in the dataset. Repo-backed work takes its dates from commits. */
    period: period.optional(),
    repos,
    stack: z.array(text),
    links: z.array(link),
    /** Shown under the links, or alone when there are none (a private repo, say). */
    linksNote: text.optional(),
    architecture,
    /** Sanitized screenshots, shown in the body with <Screenshots>. */
    screenshots: z
      .array(
        z.object({
          src: z.string(),
          width: z.number().int(),
          height: z.number().int(),
          alt: text,
          caption: text,
        }),
      )
      .default([]),
  }),
});

/** The compact list under the case studies on the home page. */
const otherWork = defineCollection({
  loader: file('src/content/other-work.yaml'),
  schema: z.object({
    order: z.number().int(),
    title: text,
    /** A short status or setting, such as "Production workflow" or "Released on the App Store". */
    status: text,
    /** One plain sentence. */
    description: text,
    /** The same two lines as a case study's, for a project /lab/light shows. */
    line: text.optional(),
    proof: text.optional(),
    tech: z.array(text),
    period: period.optional(),
    repos,
    links: z.array(link).default([]),
  }),
});

export const collections = {
  profile,
  experience,
  techStack,
  work,
  otherWork,
};
