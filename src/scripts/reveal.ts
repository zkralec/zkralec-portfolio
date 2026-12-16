// Marks each [data-reveal] block once, the first time 12% of it is visible; CSS runs the
// rise animation. One IntersectionObserver, no scroll or wheel listeners.
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

if (!reducedMotion.matches && 'IntersectionObserver' in window) {
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.add('is-revealed');
        observer.unobserve(entry.target);
      }
    },
    { threshold: 0.12 },
  );
  document
    .querySelectorAll('[data-reveal]')
    .forEach((element) => observer.observe(element));
}
