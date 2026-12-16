# zkralec.dev

Astro 7 + React 19 islands + Tailwind 4 + MDX content. Islands today: the nav menu and the
screenshot gallery; the redesign adds an R3F hero.
Check before saying done: `npm run check && npm run build && npm run test:e2e`
Project skills aren't committed. If `.claude/skills/` is missing or empty, restore them from
skills-lock.json: `npx skills install --agent claude-code`

## Scroll: native only, no exceptions

- The browser owns scroll position, speed, direction and inertia.
- BANNED: Lenis, Locomotive, GSAP ScrollSmoother; ScrollTrigger `pin`; vertical-to-horizontal
  scroll; page-level scroll-snap; virtual scroll; wheel listeners of any kind; non-passive
  touchmove listeners; overflow:hidden on html/body outside open dialogs; a canvas that reacts
  to the wheel.
- ALLOWED: CSS scroll-driven animations inside @supports; IntersectionObserver / whileInView
  triggers that play at their own speed; a fixed scene driven by native scrollY (read only);
  sticky labels; native cross-document view transitions.
- Continuous, scroll-linked and entrance animation uses only transform, opacity and filter.
  Short hover and focus transitions (<= 200 ms) on color, background-color and border-color
  are fine.
- Enforced in three places: `nativeScrollOnly` in eslint.config.js, the PreToolUse hook
  `.claude/hooks/native-scroll-guard.mjs` (runs those ESLint rules on every edit), and the
  "native scroll only" tests in e2e/site.spec.ts. A blocked edit means change the approach.

## Performance budgets (mobile, 4x CPU, Slow 4G)

- LCP <= 2.0 s, CLS <= 0.05, INP <= 200 ms.
- 0 KB framework JS on text pages. Hero island <= 250 KB gz, client:idle or client:only.
- Hero LCP is a static poster `<img>`: AVIF/WebP, width/height, fetchpriority="high", never lazy,
  never faded from opacity 0. Canvas fades in over it.
- R3F: frameloop="demand" where possible, dpr={[1, 1.5]}, PerformanceMonitor, pause offscreen
  and when the tab is hidden, dispose on unmount. No WebGL2 -> keep the poster.

## Motion

- Every animation respects prefers-reduced-motion. Under reduce: no parallax, no large travel,
  particles hold their rest pose, transitions become short fades.

## Accessibility

- Landmarks, one h1 per page, skip link, visible :focus-visible, full keyboard use.
- Canvas is aria-hidden; all meaning lives in DOM text. WCAG AA contrast; works at 200% zoom.

## Progressive enhancement and stability

- Every page readable with JS off. Reserve space for all media and islands.
- No content inserted above existing content after load. scrollbar-gutter: stable.

## Design

Targets for new and redesigned UI. The design-system step turns them into rules.

- Follow the frontend-design skill. Tokens go in src/styles/tokens.css. No Inter, Roboto,
  Space Grotesk or purple gradients. Palette: Artata graphite + copper-to-ice accent.
- Fonts: self-hosted, one display face preloaded, size-adjusted fallbacks.
- Until the design system replaces them, the current site keeps Space Grotesk and Manrope, with
  `optimizedFallbacks: false` in astro.config.mjs (the comment there says why). Leave them as
  they are.

## Definition of done (show evidence)

1. Checks above pass.
2. chrome-devtools trace on / and one case study under emulation; report LCP/CLS/INP.
3. Reduced-motion screenshots.
4. Lighthouse a11y >= 95.
5. Screenshots at 390 / 768 / 1440 px.
6. web-design-guidelines on changed files.
