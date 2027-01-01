/**
 * What keeps moving on a page for as long as it's open: the lily and the water sway, and the computers blink. The
 * button at the end of the page stops all of that, which is kept for the next visit. The light still builds
 * what's next, and it and what it plays with still follow the visitor.
 */
const KEY = 'motion';

export const motion = { paused: false };

/** The choice from before, if the browser keeps such things. */
function recall() {
  try {
    motion.paused = localStorage.getItem(KEY) === 'paused';
  } catch {
    // Then it's only for this visit.
  }
}

/** Shows the button. With reduced motion there's nothing to stop. */
export function offerPause(still: MediaQueryList) {
  recall();
  const button = document.querySelector<HTMLButtonElement>('[data-pause]');
  if (!button) return;
  const show = () => {
    button.textContent = motion.paused ? 'Play motion' : 'Pause motion';
    button.hidden = still.matches;
  };
  button.addEventListener('click', () => {
    motion.paused = !motion.paused;
    try {
      localStorage.setItem(KEY, motion.paused ? 'paused' : 'plays');
    } catch {
      // As above.
    }
    show();
  });
  still.addEventListener('change', show);
  // Back on a page that the browser kept as it was, while the choice was made on another.
  addEventListener('pageshow', ({ persisted }) => {
    if (!persisted) return;
    recall();
    show();
  });
  show();
}
