import { defineCollection } from 'astro:content';
import { file, glob } from 'astro/loaders';
import { z } from 'astro/zod';

const yearMonth = z.string().regex(/^\d{4}-\d{2}$/, 'Use YYYY-MM');
const link = z.object({ label: z.string(), href: z.string() });

const profile = defineCollection({
  loader: file('src/content/profile.yaml'),
  schema: z.object({
    nav: z.array(link),
    contactLinks: z.array(link.extend({ value: z.string() })),
    resume: z.object({
      // Leave href empty to swap the download button for a mailto request.
      href: z.string().nullish(),
      publicPath: z.string(),
      requestHref: z.string(),
    }),
    hero: z.object({
      eyebrow: z.string(),
      title: z.string(),
      specialization: z.string(),
      description: z.string(),
      primaryCta: link,
    }),
    heroNotes: z.array(z.object({ label: z.string(), value: z.string() })),
    education: z.object({
      school: z.string(),
      degree: z.string(),
      minor: z.string(),
      gpa: z.string(),
      graduated: yearMonth,
      graduatedLabel: z.string(),
    }),
    certification: z.object({
      name: z.string(),
      earned: z.string(),
      date: yearMonth,
    }),
  }),
});

const experience = defineCollection({
  loader: file('src/content/experience.yaml'),
  schema: z.object({
    order: z.number().int(),
    company: z.string(),
    role: z.string(),
    start: yearMonth,
    startLabel: z.string(),
    end: yearMonth.nullable(),
    endLabel: z.string(),
    location: z.string().optional(),
    details: z.array(z.string()),
  }),
});

const techStack = defineCollection({
  loader: file('src/content/tech-stack.yaml'),
  schema: z.object({
    order: z.number().int(),
    category: z.string(),
    items: z.array(z.string()),
  }),
});

// Every project's MDX body is its description paragraph.
const featuredProject = z.object({
  kind: z.literal('featured'),
  order: z.number().int(),
  eyebrow: z.string(),
  title: z.string(),
  subtitle: z.string(),
  metrics: z.array(z.object({ value: z.string(), label: z.string() })),
  problem: z.string(),
  constraints: z.string(),
  design: z.string(),
  stack: z.array(z.string()),
  implementations: z.array(
    z.object({ label: z.string(), title: z.string(), description: z.string() }),
  ),
  scope: z.string(),
  demonstrates: z.string(),
  architectureSteps: z.array(
    z.object({ step: z.string(), title: z.string(), detail: z.string() }),
  ),
  screenshots: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      implementation: z.string(),
      src: z.string(),
      available: z.boolean(),
      width: z.number().int(),
      height: z.number().int(),
      alt: z.string(),
      caption: z.string(),
    }),
  ),
});

const professionalSystem = z.object({
  kind: z.literal('system'),
  order: z.number().int(),
  number: z.string(),
  title: z.string(),
  status: z.string(),
  details: z.array(z.object({ title: z.string(), text: z.string() })),
  outcome: z.string(),
  tech: z.array(z.string()),
});

const personalWork = z.object({
  kind: z.literal('work'),
  order: z.number().int(),
  title: z.string(),
  eyebrow: z.string(),
  tech: z.array(z.string()),
  links: z.array(link),
  // A project shows either an app-screen gallery or a list of highlights.
  gallery: z.array(z.object({ src: z.string(), alt: z.string() })).optional(),
  logo: z.string().optional(),
  highlights: z.array(z.string()).optional(),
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
