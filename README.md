# zkralec.dev

Source for [zkralec.dev](https://www.zkralec.dev/), the portfolio of Zack Kralec, software developer.

One bright point of light makes the whole site. It sweeps back and forth and builds every title and picture in fine rows, from the bottom up, and then it waits at the end of the last line. The home page shows five projects, and four of them have a page of their own.

Built with Astro 7 (static output), Tailwind CSS 4 and MDX content collections. The light is plain WebGL 2 on one canvas behind ordinary HTML: no framework, and about 43 KB of script on the home page, compressed.

## Run it locally

Requires Node.js 24 and npm. `.nvmrc` sets the version for CI and `engines` in `package.json` sets it for Vercel.

```sh
npm ci
npm run dev
```

The dev server opens at `http://localhost:4321`.

## Checks

```sh
npm run check      # astro check (types and content schemas), ESLint, Prettier, unit tests
npm run test:e2e   # Playwright against the production build
```

The first run of `test:e2e` needs a browser: `npx playwright install chromium`. The tests use every page by mouse, touch and keyboard, at phone and desktop sizes, with reduced motion, without JavaScript, without WebGL and on a slow connection. They also check every link, what search engines and shared links get, and the design rules.

`E2E_URL=https://www.zkralec.dev npm run test:e2e -- -g links` runs some of them on the live site. Don't run them all there: Vercel can take that for an attack, and then answers with a security check instead of the site.

GitHub runs the same checks for every pull request into `main`, and after every merge (`.github/workflows/ci.yml`). Its machines have no graphics card, so there the processor draws the light. `E2E_SOFTWARE=1 npm run test:e2e` does that on a Mac.

Scrolling stays native: no smooth-scroll libraries, scroll pinning, scroll-snap, wheel listeners, or non-passive touchmove listeners. ESLint rejects them in `src/`, and the end-to-end tests check the built page: no snapping or wheel interception, and the wheel, PageDown, Space, and a touch swipe all scroll it down.

## When the light can't be there

All text is HTML, and the canvas only draws over it.

- Without JavaScript, without WebGL 2, or on a computer without a graphics card, the page is its HTML, with still pictures.
- On a slow connection the words show after a second and a half. The light goes over them once it's there.
- With reduced motion everything is finished from the start, and nothing moves by itself. "Pause motion" at the bottom of the page does the second half of that for everyone else.

## Build

```sh
npm run build
npm run preview
```

`build` writes the static site to `dist/`, which expects to be served from the domain root (`/`). `preview` serves it at `http://localhost:4321`. Vercel builds it as an Astro project (`vercel.json`) and puts every push to `main` online.

## Made by a script, and kept in git

| Command           | What it makes                                                                                               | When                                               |
| ----------------- | ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| `npm run commits` | `src/data/commits.json`, the counts and dates in a project's facts. `commit-dataset.yml` runs it on Mondays | Never by hand, except after changing its settings  |
| `npm run share`   | The picture that shows where a link to the site is shared, and the icons                                    | The name, the sentence under it or the icon change |
| `npm run still`   | The CMMC tower as a still picture, for browsers that can't draw it                                          | The tower or its computers change                  |

The last two take pictures of the running site, so start `npm run dev` first.

## Where things live

| Path                                          | What it holds                                                                         |
| --------------------------------------------- | ------------------------------------------------------------------------------------- |
| `src/content/profile.yaml`                    | Contact links, the résumé's path, education and certification                         |
| `src/content/experience.yaml`                 | Jobs, newest first by `order`                                                         |
| `src/content/work/*.mdx`                      | The four projects with a page: what both pages say, and the full story                |
| `src/content/other-work.yaml`                 | Sprint Start Pro, and the titles under "More work"                                    |
| `src/content.config.ts`                       | Schemas for all of that; the build fails on a missing or misspelled field             |
| `src/pages/`                                  | The home page, one page for each project, the page for a wrong address, `/styleguide` |
| `src/components/light/`, `src/scripts/light/` | The pages' HTML, and what the light builds on them                                    |
| `src/lib/tickets.ts`, `scripts/tickets/`      | The home page's tickets, and Ticket Triage's own rules, which check them              |
| `src/assets/light/`                           | The lily, the Bay's shoreline and the tower's still picture                           |
| `src/styles/`                                 | The design tokens, and the styles built on them                                       |
| `src/layouts/BaseLayout.astro`                | Titles, descriptions, what shared links show, structured data, fonts                  |
| `public/Zachary-Kralec-Resume.pdf`            | The résumé. To replace it, save the new one over it                                   |
| `public/images/`                              | Screenshots, pictures and icons                                                       |

Most content changes only touch `src/content/`.

Older versions of the site are kept as tags: `v1-cra` (React), `archive/old-site` (the redesign before this one), and `archive/*` for studies along the way.

## Pictures of the projects

They're all in `public/images/`. To replace one, save the new picture over it under the same name. The ones for Artata have a transparent background. Its knot and Sprint Start Pro's screenshots aren't on the site right now.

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
