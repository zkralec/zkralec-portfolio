# Design review: home page, December 16, 2026

Input for the design-system step. The design system replaces the current styles, so these findings are left open on purpose, except the two marked under Status.

- **Page:** `/`, the site's only page, served by `npm run preview` from a production build of commit `dfa978d`.
- **Reviewer:** the `design-reviewer` subagent (`.claude/agents/design-reviewer.md`), with the web-design-guidelines and frontend-design skills and chrome-devtools. Both skills loaded.
- **Scope:** `src/pages/index.astro` and everything it renders: `src/layouts/BaseLayout.astro`, `src/components/sections/*.astro`, `src/components/ui/*.astro`, `src/components/islands/Navigation.tsx` and `ScreenshotGallery.tsx`, `src/styles/global.css` and `src/styles/app.css`.
- **Excluded by the brief:** the fonts (Space Grotesk, Manrope), the palette and the missing `tokens.css`. CLAUDE.md's Design section lists them as targets, not current rules. The performance trace was skipped too.

## Status

| Finding                                   | Status                                                                                                                                                                                                                         |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `global.css:27` no `scrollbar-gutter`     | Fixed in `1e51bdf`: `scrollbar-gutter: stable` on `html`.                                                                                                                                                                      |
| `app.css:60`, `:158`, `:391` transitions  | No longer a violation. CLAUDE.md now allows hover and focus transitions of up to 200 ms on color, background-color and border-color (`57c6ada`). These run 0.18–0.2 s; `app.css:60` uses the `background` shorthand.          |
| Everything else                           | Open. Left for the design system.                                                                                                                                                                                              |

## Findings

Most severe first. Format: `file:line [severity] rule — what is wrong → fix`.

### Blockers

- `src/styles/global.css:27` [blocker] CLAUDE.md stability, "scrollbar-gutter: stable" — not set anywhere (computed `auto`); `ScreenshotGallery.tsx:34` sets body `overflow: hidden` while the dialog is open, so pages with classic scrollbars shift sideways → add `scrollbar-gutter: stable` to `html`
- `src/styles/app.css:60` [blocker] CLAUDE.md "Animate only transform, opacity and filter" (also a web-design-guidelines Animation rule) — `.button` transitions background, border-color and color; the same at `app.css:158` (`.primary-nav a` color) and `app.css:391` (`.screenshot-button` border-color) → remove these transitions or move the hover feedback to opacity/filter

### Major

- `src/styles/app.css:318` [major] layout, metric rhythm — `.results > div` uses `column-reverse` with `justify-content: end`, which bottom-aligns the labels; at 768 the third label wraps, so "20+ hours" sits 22px above "100+" and "< 30 min" → `justify-content: flex-end`, or a two-row grid so the values share a top line
- `src/styles/app.css:1200` [major] content handling — at 390, "20+ hours" breaks onto two lines inside the 125px value column (the value comes from `cmmc-audit.mdx:12`) → `white-space: nowrap` on `.results dd`, or a wider column
- `src/styles/app.css:916` [major] layout shift on interaction — below 1100px `.nav-shell` has `min-height: 74px` plus `flex-wrap`; opening the menu moves the toggle from top 15px to 0 and the brand from 17px to 2px, so both jump under the pointer and sit flush with the viewport edge (measured at 768) → give the brand/toggle row its own fixed height or padding so the wrapped nav can't pull it up
- `src/components/islands/Navigation.tsx:66` [major] CLAUDE.md progressive enhancement and keyboard use — the server HTML ships `class="primary-nav"` without `is-open`, and `app.css:936` hides it below 1100px, so with JS off the "Menu" button does nothing and the section links can't be reached → keep the nav visible until hydration (e.g. a `.js` hook class), or use a native `<details>` disclosure
- `src/components/ui/SectionHeading.astro:13` [major] frontend-design (template chrome, numbering only for sequences) — every section opens with a tracked ALL-CAPS numbered eyebrow ("01 / Featured case study" … "06 / Contact"; styles at `app.css:15-21`). The sections aren't a sequence, and the count skips Education (04, then an unnumbered section, then 05; `Education.astro:20`) → drop the numbers and most eyebrows; keep labels only where they carry information
- `src/styles/app.css:840` [major] visual defect at 1440 and 768 — the "/" separator is `li::after`, so it dangles at the end of wrapped lines ("Microsoft 365 /", "SCSS /", "REST APIs /") → put the separator on `li:not(:first-child)::before`, or use gap spacing without separators

### Minor

- `src/components/sections/Hero.astro:42` [minor] semantic HTML before ARIA — `aria-label` on a plain `<div>` (generic role) is prohibited and ignored; same at `ProjectGrid.astro:83` (`.sprint-gallery`) → use `<nav aria-label>`, `<ul>` or `role="group"`, or drop the label
- `src/components/islands/Navigation.tsx:44` [minor] accessibility (Lighthouse label-content-name-mismatch, the only failed audit) — the brand link's `aria-label` overrides its visible text → remove the aria-label and let "Zachary Kralec" name the link
- `src/styles/global.css:132` [minor] Animation (motion polish) — delayed reveals (`Hero.astro:34` and `:56`, delays of 0.06s and 0.12s) run with `animation-fill-mode: none`, so they show at rest, jump down 12px when the delay ends, then rise → add `backwards` to the animation shorthand
- `src/components/ui/Reveal.astro:12` [minor] frontend-design (motion sparingly, one orchestrated moment) — the same rise runs on 29 separate blocks down the page → keep it for the hero only, or drop it
- `src/components/sections/Hero.astro:29` [minor] frontend-design (single-word headline accent) — "Automation" is muted and the full stop is accent-coloured; same treatment at `Contact.astro:26` ("work better.") and `FeaturedProject.astro:59` → set the headline in one colour and let the type carry it
- `src/components/sections/Hero.astro:52` [minor] link affordance — "Contact ↗" is an in-page anchor but uses the external-link arrow; the mailto row at `Contact.astro:55` and the gallery label at `ScreenshotGallery.tsx:77` (which opens a dialog) do the same. Arrows on every link and button is also a frontend-design tell → keep ↗ for external links only
- `src/components/islands/ScreenshotGallery.tsx:75` [minor] frontend-design (numbering only for sequences) — the screenshots are labelled "01 / … 04 /" and aren't a sequence; the same goes for the two project numbers at `Capabilities.astro:38-40` → drop the numbers
- `src/components/islands/ScreenshotGallery.tsx:63` [minor] frontend-design (middle-dot meta strings) — "Sanitized screens · Select an image to enlarge" → two plain sentences or one short line
- `src/components/islands/ScreenshotGallery.tsx:209` [minor] copy — the dialog help ("Use left and right arrow keys… Press Escape") also shows on touch at 390, where it doesn't apply → show it only under `(hover: hover) and (pointer: fine)`, or reword
- `src/components/islands/ScreenshotGallery.tsx:79` [minor] progressive enhancement — the enlarge buttons do nothing with JS off → wrap each image in `<a href={src}>` that the island upgrades
- `src/components/sections/ArchitectureDiagram.astro:16` [minor] layout — at 768 and 390 the steps sit in a 2×2 grid (`app.css:1041`), so the arrows on 02 point off the row edge at nothing → hide the arrow at row ends below 800px, or stack the steps
- `src/styles/app.css:531` [minor] alignment — `.demonstrates` uses 0.65fr/1.35fr while the rows above in the same box use 1fr/1fr, so its text starts at x=528 instead of 738 at 1440 → use `1fr 1fr`
- `src/styles/global.css:69` [minor] Typography: `text-wrap: balance` on headings, `pretty` on paragraphs — orphans seen: "Automation" alone on a line at 390 (hero specialization, `app.css:1114`), "talk." at 768 (`Contact.astro:33-36`), and "—all" starting a line at 1440 (`cmmc-audit.mdx:33`) → add `balance` to h1–h4 and `pretty` to `p`
- `src/content/profile.yaml:42` [minor] Typography: non-breaking spaces in brand names — "Microsoft / 365" splits in the hero notes at 768, as do "Power / Platform" (`profile.yaml:44`) and "Microsoft / 365" in the contact text at 390 (`Contact.astro:30-31`) → join them with U+00A0
- `src/styles/app.css:776` [minor] frontend-design (line length under 80 characters) — experience bullets run about 98 characters per line at 1440; case prose (`app.css:450`) runs about 88 at 1440 and about 99 at 768 in a single column → `max-width: ~68ch` on body paragraphs and list items
- `src/styles/app.css:1316` [minor] legibility — the dialog label is 0.6rem (9.6px); `.eyebrow` is 0.63rem at 390 (`app.css:1106`), `.small-label` 0.65rem (`app.css:1158`) and `.hero-footnote` 0.66rem (`app.css:1166`) → set a floor of about 0.75rem
- `src/content/projects/cmmc-audit.mdx:51` [minor] Content & copy (consistent case) — gallery titles mix sentence case and Title Case ("Control review", "Audit history" at `:79` vs "Device, Software, & Service Findings" at `:61`, "Catalog Bulk Review" at `:70`) → pick one case for all
- `src/content/profile.yaml:48` [minor] Typography: curly quotes — "St. Mary's" uses a straight apostrophe (U+0027) → ’
- `src/content/profile.yaml:53` [minor] Locale: dates via `Intl.DateTimeFormat` — "May 2026", "Earned August 2026" (`:56`) and the role labels used at `Experience.astro:33-35` are hand-written next to machine dates that already exist → format them from those dates with `Intl.DateTimeFormat`
- `src/styles/app.css:942` [minor] Touch: `overscroll-behavior: contain` in drawers and modals — the mobile nav panel scrolls without it, and `.image-dialog` (`app.css:540`; computed overflow auto) doesn't set it either → add `overscroll-behavior: contain` to both
- `src/styles/app.css:920` [minor] Hover states — `.menu-toggle` and `.brand` (`app.css:124`) have no hover feedback → add a border or colour change on hover
- `src/styles/global.css:31` [minor] Touch & interaction — no `touch-action: manipulation` and no intentional `-webkit-tap-highlight-color` → set both on interactive elements

## Coverage

Screenshots of `/` at 1440, 768 and 390 (390 emulated as mobile, touch, DPR 2), with lazy images loaded by scrolling first. No horizontal overflow at any width.

- **Reduced motion** (1440): no reveal classes added, no running animations, transitions 0s, scroll-behavior auto. Passes CLAUDE.md Motion.
- **Keyboard:**
  - Real Tab reaches the skip link first, and it shows a ring.
  - All 27 focusables get the 2px accent `:focus-visible` outline. Apart from the skip link (real Tab) and one Shift+Tab, this was checked by focusing each one from script after a real keypress, not by pressing Tab 27 times.
  - A real Shift+Tab centres the target clear of the sticky header.
  - The menu (768) closes on Escape and returns focus to the toggle.
  - The gallery dialog (390) opens with focus on Close, closes on Escape, returns focus to its trigger, restores body overflow and keeps the scroll position.
- **Native scroll:** no element has `scroll-snap-type` other than none; html and body overflow is visible with no dialog open; PageDown scrolled 780px.
- **Console and network:** no console messages; every request returned 200 or 304.
- **Lighthouse snapshot (desktop):** accessibility 100, best practices 100, SEO 100. The only failed audit is the brand-link name mismatch above.

Not run or partial:

- The performance trace, which the brief said to skip.
- JS-off behaviour was checked by reading the server HTML, not in a browser with JS disabled, because the tools can't turn JS off.
- Reduced motion was checked at 1440 only.
