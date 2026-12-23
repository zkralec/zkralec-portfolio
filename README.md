# zkralec.dev

Source for [zkralec.dev](https://www.zkralec.dev/), the personal portfolio of Zachary Kralec. It covers enterprise IT, Microsoft 365, infrastructure, security, and workflow automation work, led by a case study of a CMMC software, services, and hardware audit program.

Built with Astro 7 (static output), Tailwind CSS 4, MDX content collections, and two small React islands: the navigation menu and the screenshot gallery. It's a single page with fragment-link navigation, so it needs no server-side routing.

## Run it locally

Requires Node.js 22.23.4 or later (`.nvmrc` pins 24) and npm.

```sh
npm ci
npm run dev
```

The dev server opens at `http://localhost:4321`.

## Checks

```sh
npm run check      # astro check (types and content schemas), ESLint, Prettier
npm run test:e2e   # Playwright against the production build
```

The first run of `test:e2e` needs a browser: `npx playwright install chromium`. The end-to-end tests cover section navigation, page metadata, the resume PDF and image URLs, the Request Resume fallback, contact links, the mobile menu, the screenshot gallery, the page without JavaScript, the reveal motion, and the native-scroll rule. States the real content never renders, such as the resume fallback, are test-only pages in `e2e/fixtures/`; only the Playwright build routes them (`E2E_FIXTURES=1`).

Scrolling stays native: no smooth-scroll libraries, scroll pinning, scroll-snap, wheel listeners, or non-passive touchmove listeners. ESLint rejects them in `src/`, and the end-to-end tests check the built page: no snapping or wheel interception, and the wheel, PageDown, Space, and a touch swipe all scroll it down.

## Build

```sh
npm run build
npm run preview
```

`build` writes the static site to `dist/`, which expects to be served from the domain root (`/`). `preview` serves it at `http://localhost:4321`. Vercel builds it as an Astro project (`vercel.json`).

## Where things live

| Path                                     | What it holds                                                                                                              |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `src/content/profile.yaml`               | Navigation, hero, contact links, resume path, education, certification                                                     |
| `src/content/experience.yaml`            | Roles, newest first by `order`                                                                                             |
| `src/content/tech-stack.yaml`            | Skill groups                                                                                                               |
| `src/content/projects/*.mdx`             | The case study (`kind: featured`), professional systems (`system`) and personal work (`work`); the body is the description |
| `src/content.config.ts`                  | Schemas for every content file; the build fails on a missing or misspelled field                                           |
| `src/components/sections/`, `src/pages/` | One Astro component per section, composed in `src/pages/index.astro`                                                       |
| `src/components/islands/`                | The React navigation menu and accessible screenshot gallery                                                                |
| `src/styles/`, `src/scripts/reveal.ts`   | Theme, typography, layout, focus states, and reduced-motion rules; the scroll-reveal motion                                |
| `src/layouts/BaseLayout.astro`           | Page title, description, canonical URL, social preview tags, structured data, fonts                                        |
| `astro.config.mjs`                       | Site URL, integrations, and the self-hosted fonts (Astro Fonts API)                                                        |
| `public/Zachary-Kralec-Resume.pdf`       | The resume served by the Download Resume buttons                                                                           |
| `public/images/`                         | Screenshots, logos, and the 1200 × 630 social preview image                                                                |
| `scripts/social-preview.html`            | Editable source for the social preview image                                                                               |
| `docs/LOCAL_REVIEW.md`                   | Notes from the September 2026 accessibility and browser review                                                             |

Most content changes only touch `src/content/`.

## CMMC screenshots

RMC cleared the case study's screenshots for publishing in December 2026. This repo is public and keeps its history, so cover an image before it goes anywhere near a commit:

- Cover device names, people, emails, ticket IDs, dates, internal URLs, counts and open findings with solid boxes. A blur can sometimes be reversed.
- Crop out what the screen doesn't need, such as site names, menus and the Power Apps editor.
- Save a flat PNG with no metadata, and keep the uncovered original out of the repo.
- Add it to `screenshots` in `src/content/work/cmmc-audit.mdx` with its real `width` and `height`, so the layout doesn't shift while it loads. The alt text says what's covered.

| Screen                               | File in `public/images/`   |
| ------------------------------------ | -------------------------- |
| Health                               | `cmmc-health.png`          |
| Device, Software, & Service Findings | `cmmc-findings-detail.png` |
| Catalog Bulk Review                  | `cmmc-bulk-review.png`     |
| Catalog Items list                   | `cmmc-catalog-items.png`   |
