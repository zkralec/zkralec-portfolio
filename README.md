# zkralec.dev

Source for [zkralec.dev](https://www.zkralec.dev/), the personal portfolio of Zachary Kralec. It covers enterprise IT, Microsoft 365, infrastructure, security, and workflow automation work, led by a case study of a CMMC software, services, and hardware audit program.

Built with React (Create React App), Tailwind CSS, and Framer Motion. It's a single page with fragment-link navigation, so it needs no server-side routing.

## Run it locally

Requires Node.js and npm.

```sh
npm ci
npm start
```

The dev server opens at `http://localhost:3000`.

## Checks

```sh
npm run lint
CI=true npm test -- --watchAll=false --runInBand
```

The tests cover section navigation, the mobile menu, contact and resume links, and the screenshot gallery.

## Build

```sh
npm run build
```

This writes a static site to `build/`, which expects to be served from the domain root (`/`). To preview the production build locally:

```sh
python3 -m http.server 4174 --bind 127.0.0.1 --directory build
```

Then open `http://127.0.0.1:4174`.

## Where things live

| Path | What it holds |
| --- | --- |
| `src/data/portfolioData.js` | All page content: navigation, case study, projects, experience, education, skills, contact links, resume path |
| `src/components/` | One component per section, plus the navigation, resume button, and accessible screenshot gallery |
| `src/index.css`, `src/App.css`, `tailwind.config.js` | Theme, typography, layout, focus states, and reduced-motion rules |
| `public/index.html`, `public/manifest.json` | Page title, description, canonical URL, and social preview tags |
| `public/Zachary-Kralec-Resume.pdf` | The resume served by the Download Resume buttons |
| `public/images/` | Screenshots, logos, and the 1200 × 630 social preview image |
| `scripts/social-preview.html` | Editable source for the social preview image |
| `docs/LOCAL_REVIEW.md` | Notes from the September 2026 accessibility and browser review |

Most content changes only touch `src/data/portfolioData.js`.

## CMMC screenshots

The case-study gallery uses sanitized screenshots with sensitive fields redacted. When replacing one:

- Keep every redaction intact.
- Match it to its entry in `cmmcScreenshots` by the screen's visible title.
- Update that entry's `width` and `height` if the image size changes, so the layout doesn't shift while it loads.

| Screen | File in `public/images/` | Implementation |
| --- | --- | --- |
| Control review | `cmmc-control-overview.png` | Local Python application |
| Device, Software, & Service Findings | `cmmc-findings-detail.png` | Microsoft 365 pilot |
| Catalog Bulk Review | `cmmc-bulk-review.png` | Microsoft 365 pilot |
| Audit history | `cmmc-audit-history.png` | Local Python application |
