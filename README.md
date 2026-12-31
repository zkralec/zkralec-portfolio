# zkralec.dev

Source for [zkralec.dev](https://www.zkralec.dev/), the personal portfolio of Zachary Kralec. It covers enterprise IT, Microsoft 365, infrastructure, security, and workflow automation work, led by a case study of a CMMC software, services, and hardware audit program.

Built with Astro 7 (static output), Tailwind CSS 4 and MDX content collections: a home page and one page per case study, with no framework JavaScript.

The home page's hero is drawn from Zachary's commits: every star is a commit, every speck is a line, and every ring is a repo. It paints as a still image first. Where the browser has WebGL2 and motion isn't reduced, a small plain-WebGL2 script then draws the same picture on a canvas over it and moves it.

## Run it locally

Requires Node.js 24 and npm. `.nvmrc` sets the version for CI and `engines` in `package.json` sets it for Vercel.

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

The first run of `test:e2e` needs a browser: `npx playwright install chromium`. The end-to-end tests cover section navigation, page metadata, the resume PDF and image URLs, the Request Resume fallback, contact links, the hero and its fallbacks, the pages without JavaScript, the reveal motion, and the native-scroll rule. They also use `/lab/light` and the four project pages by mouse, touch and keyboard. States the real content never renders, such as the resume fallback, are test-only pages in `e2e/fixtures/`; only the Playwright build routes them (`E2E_FIXTURES=1`).

Scrolling stays native: no smooth-scroll libraries, scroll pinning, scroll-snap, wheel listeners, or non-passive touchmove listeners. ESLint rejects them in `src/`, and the end-to-end tests check the built page: no snapping or wheel interception, and the wheel, PageDown, Space, and a touch swipe all scroll it down.

## The hero's data and still image

```sh
npm run commits          # rebuild src/data/commits.json from the repos
npm run poster -- eye    # draw the home hero's still image from it
```

`.github/workflows/commit-dataset.yml` rebuilds the data every week and commits it if it changed. The image isn't in git: `npm run dev`, `npm run check` and `npm run build` draw it first, which takes a few seconds, so it matches the data everywhere, Vercel included.

## The tower's still image

`/lab/light` and the project pages in `/work/` are ordinary HTML with a canvas behind it, where a light builds the titles and pictures. The CMMC tower is only on the canvas, so there's a picture of it for browsers without JavaScript or WebGL 2, and for the moment before the canvas is ready. It's in git. If the tower changes, shoot it again while `npm run dev` is running:

```sh
npm run still
```

## Build

```sh
npm run build
npm run preview
```

`build` writes the static site to `dist/`, which expects to be served from the domain root (`/`). `preview` serves it at `http://localhost:4321`. Vercel builds it as an Astro project (`vercel.json`).

## Where things live

| Path                                                | What it holds                                                                               |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `src/content/profile.yaml`                          | Navigation, hero, contact links, resume path, education, certification                      |
| `src/content/experience.yaml`                       | Roles, newest first by `order`                                                              |
| `src/content/tech-stack.yaml`                       | Skill groups                                                                                |
| `src/content/work/*.mdx`                            | One case study per file; the body is the page                                               |
| `src/content/other-work.yaml`                       | The compact list under the case studies on the home page                                    |
| `src/content.config.ts`                             | Schemas for every content file; the build fails on a missing or misspelled field            |
| `src/components/sections/`, `src/pages/`            | One Astro component per section, composed in `src/pages/index.astro`                        |
| `src/components/hero/`, `src/scripts/hero-motion/`  | The hero: its poster, headline and links; the WebGL2 player and its worker                  |
| `src/components/light/`, `src/scripts/light/`       | The light's pages: their HTML, and what the light builds on them                            |
| `src/lib/tickets.ts`, `scripts/tickets/`            | The tickets on `/lab/light`, and Ticket Triage's own rules, which check them                |
| `src/assets/light/`, `scripts/light/`               | The tower's still image, and the script that shoots it                                      |
| `src/lib/archive-form.ts`, `src/lib/hero-motion.ts` | Where every particle rests, and how it gets there                                           |
| `src/data/commits.json`                             | The commit dataset, generated by `npm run commits`; never edited by hand                    |
| `src/assets/hero/`, `scripts/poster/`               | The hero's still images, and the script that draws them                                     |
| `src/styles/`, `src/scripts/reveal.ts`              | Theme, typography, layout, focus states, and reduced-motion rules; the scroll-reveal motion |
| `src/layouts/BaseLayout.astro`                      | Page title, description, canonical URL, social preview tags, structured data, fonts         |
| `astro.config.mjs`                                  | Site URL, integrations, and the self-hosted fonts (Astro Fonts API)                         |
| `public/Zachary-Kralec-Resume.pdf`                  | The resume served by the Download Resume buttons                                            |
| `public/images/`                                    | Screenshots, logos, and the 1200 × 630 social preview image                                 |
| `scripts/social-preview.html`                       | Editable source for the social preview image                                                |
| `docs/LOCAL_REVIEW.md`                              | Notes from the September 2026 accessibility and browser review                              |

Most content changes only touch `src/content/`.

## Pictures of the projects

They're all in `public/images/`. To replace one, save the new picture over it under the same name. The ones for Artata have a transparent background.

| Project          | Files                                                                                   |
| ---------------- | --------------------------------------------------------------------------------------- |
| Artata           | `artata-plant.webp`, `artata-galaxy.webp`, `artata-knot.webp`                           |
| Ticket Triage    | `ticket-triage-team.webp`, `ticket-triage-question.webp`, `ticket-triage-conflict.webp` |
| CMMC             | `cmmc-*.png`, below                                                                     |
| Sprint Start Pro | `sprint-start-*.png`                                                                    |

A project's page opens with a short version of about 300 words: `short` in its file in `src/content/work/`. The full story under it is the file's body.

`short` also says which pictures the page shows. Under `pictures` are the ones a project made itself, as Artata's, which keep their own colors. Under `shots` are screenshots, which get the project's color. Every place in one is `[left, top, width, height]` in the original's own pixels:

- `crop` is the part that shows on wide screens.
- `small` is for phones, where small text is only readable if there's little else in the picture. Its `parts` go one under the other in a picture as wide as `width`, and a long line of text wraps.
- `spots` are the two or three things the light points out, each with a short `caption` and where it is (`at`).

The build cuts the pictures out. If a new screenshot has another size or layout, its places need setting again.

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
