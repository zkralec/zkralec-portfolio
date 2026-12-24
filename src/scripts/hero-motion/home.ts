// Starts the home page's hero. This small file is all the page loads up front: the player, its
// worker and the archive file are fetched only once the poster has painted, and not at all under
// reduced motion or without WebGL2.
const composition = document.querySelector<HTMLElement>('#top .comp')!;
const poster = composition.querySelector('img')!;
const pauseButton = composition.querySelector<HTMLElement>('[data-pause]')!;
const reduced = matchMedia('(prefers-reduced-motion: reduce)');

/** Resolves after the browser has painted the page as it is now. Waits while the tab is hidden. */
const painted = () =>
  new Promise((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(resolve)),
  );

if ('WebGL2RenderingContext' in window) {
  // A poster that won't load is no reason to hold the canvas back.
  await poster.decode().catch(() => {});
  await painted();
  if (reduced.matches)
    await new Promise((resolve) =>
      reduced.addEventListener('change', resolve, { once: true }),
    );
  const { heroMotion } = await import('./player');
  const motion = heroMotion({
    composition,
    archive: '/hero-archive.json',
    loadIn: () => 'timeline',
    onChange({ paused }) {
      pauseButton.textContent = paused ? 'Play motion' : 'Pause motion';
    },
  });
  pauseButton.addEventListener('click', motion.togglePause);
}

export {};
