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
      eyebrow: text,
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

// Every project's MDX body is its description paragraph.
const featuredProject = z.object({
  kind: z.literal('featured'),
  order: z.number().int(),
  eyebrow: text,
  title: text,
  subtitle: text,
  metrics: z.array(z.object({ value: text, label: text })),
  problem: text,
  constraints: text,
  design: text,
  stack: z.array(text),
  implementations: z.array(
    z.object({ label: text, title: text, description: text }),
  ),
  scope: text,
  demonstrates: text,
  // A real sequence, so its steps keep their numbers.
  architectureSteps: z.array(
    z.object({ step: z.string(), title: text, detail: text }),
  ),
  screenshots: z.array(
    z.object({
      id: z.string(),
      title: text,
      implementation: text,
      src: z.string(),
      available: z.boolean(),
      width: z.number().int(),
      height: z.number().int(),
      alt: text,
      caption: text,
    }),
  ),
});

const professionalSystem = z.object({
  kind: z.literal('system'),
  order: z.number().int(),
  title: text,
  status: text,
  details: z.array(z.object({ title: text, text })),
  outcome: text,
  tech: z.array(text),
});

const personalWork = z.object({
  kind: z.literal('work'),
  order: z.number().int(),
  title: text,
  eyebrow: text,
  tech: z.array(text),
  links: z.array(link),
  // A project shows either an app-screen gallery or a list of highlights.
  gallery: z.array(z.object({ src: z.string(), alt: text })).optional(),
  logo: z.string().optional(),
  highlights: z.array(text).optional(),
});

const projects = defineCollection({
  loader: glob({ base: './src/content/projects', pattern: '**/*.mdx' }),
  schema: z.discriminatedUnion('kind', [
    featuredProject,
    professionalSystem,
    personalWork,
  ]),
});

export const collections = { profile, experience, techStack, projects };
