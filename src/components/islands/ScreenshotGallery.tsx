import { useEffect, useId, useRef, useState } from 'react';

export interface Screenshot {
  id: string;
  title: string;
  implementation: string;
  src: string;
  width: number;
  height: number;
  alt: string;
  caption: string;
}

export default function ScreenshotGallery({
  images,
}: {
  images: Screenshot[];
}) {
  const [active, setActive] = useState<number | null>(null);
  const [zoomed, setZoomed] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const captionId = useId();
  const helpId = useId();
  const current = active === null ? null : images[active];
  const isOpen = active !== null;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!isOpen || !dialog) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    if (!dialog.open) dialog.showModal();
    closeRef.current?.focus();
    return () => {
      if (dialog.open) dialog.close();
      document.body.style.overflow = previousOverflow;
    };
    // Keep the same modal open when navigating between images.
  }, [isOpen]);

  const close = () => {
    dialogRef.current?.close();
    setActive(null);
    setZoomed(false);
    triggerRef.current?.focus();
  };
  const move = (direction: number) => {
    setActive(
      (index) => ((index ?? 0) + direction + images.length) % images.length,
    );
    setZoomed(false);
  };

  if (!images.length) return null;

  return (
    <div className="case-gallery">
      <div className="gallery-heading">
        <h3>Inside the workflow</h3>
        <p>Screens are sanitized. Select one to enlarge it.</p>
      </div>
      <div className="screenshot-grid">
        {images.map((item, index) => (
          <figure
            key={item.id}
            className={
              index === 0 ? 'screenshot screenshot-lead' : 'screenshot'
            }
          >
            <p className="screenshot-label label">{item.implementation}</p>
            <button
              className="screenshot-button"
              type="button"
              aria-label={`Enlarge ${item.title}`}
              aria-haspopup="dialog"
              onClick={(event) => {
                triggerRef.current = event.currentTarget;
                setZoomed(false);
                setActive(index);
              }}
            >
              <img
                src={item.src}
                alt={item.alt}
                width={item.width}
                height={item.height}
                loading="lazy"
                decoding="async"
              />
            </button>
            <figcaption>
              <strong>{item.title}</strong>
              <p>{item.caption}</p>
            </figcaption>
          </figure>
        ))}
      </div>
      {/* Clicking the backdrop closes the dialog; keyboard users have Escape and Close. */}
      {/* eslint-disable-next-line jsx-a11y-x/no-noninteractive-element-interactions */}
      <dialog
        ref={dialogRef}
        className="image-dialog"
        aria-labelledby={titleId}
        aria-describedby={`${captionId} ${helpId}`}
        onCancel={(event) => {
          event.preventDefault();
          close();
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget) close();
        }}
        onKeyDown={(event) => {
          if (event.key === 'Tab') {
            const controls = event.currentTarget.querySelectorAll<HTMLElement>(
              'button:not([disabled]), [href], [tabindex="0"]',
            );
            const first = controls[0];
            const last = controls[controls.length - 1];
            if (event.shiftKey && document.activeElement === first) {
              event.preventDefault();
              last?.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
              event.preventDefault();
              first?.focus();
            }
          }
          if (!zoomed && event.key === 'ArrowRight') {
            event.preventDefault();
            move(1);
          }
          if (!zoomed && event.key === 'ArrowLeft') {
            event.preventDefault();
            move(-1);
          }
        }}
      >
        {current && (
          <div className="dialog-content">
            <div className="dialog-header">
              <div>
                <p className="small-label">{current.implementation}</p>
                <h4 id={titleId}>{current.title}</h4>
              </div>
              <button
                type="button"
                className="button button-secondary"
                ref={closeRef}
                onClick={close}
                aria-label="Close enlarged screenshot"
              >
                Close <span aria-hidden="true">×</span>
              </button>
            </div>
            {/* At actual size this region scrolls, so it must take keyboard focus. */}
            <div
              className={`dialog-image${zoomed ? ' is-zoomed' : ''}`}
              // eslint-disable-next-line jsx-a11y-x/no-noninteractive-tabindex
              tabIndex={0}
              role="region"
              aria-label="Screenshot view"
            >
              <img
                src={current.src}
                alt={current.alt}
                width={current.width}
                height={current.height}
              />
            </div>
            <p className="dialog-caption" id={captionId}>
              {current.caption}
            </p>
            <div className="dialog-controls">
              <button
                className="button button-secondary"
                type="button"
                onClick={() => move(-1)}
                aria-label="Previous screenshot"
              >
                <Arrow direction="left" /> <span>Previous</span>
              </button>
              <button
                className="button button-secondary"
                type="button"
                onClick={() => setZoomed(!zoomed)}
                aria-pressed={zoomed}
              >
                {zoomed ? 'Fit image' : 'Actual size'}
              </button>
              <p aria-live="polite" aria-atomic="true">
                {(active ?? 0) + 1} / {images.length}
              </p>
              <button
                className="button button-secondary"
                type="button"
                onClick={() => move(1)}
                aria-label="Next screenshot"
              >
                <span>Next</span> <Arrow direction="right" />
              </button>
            </div>
            <p className="dialog-help" id={helpId}>
              {zoomed
                ? 'Scroll the image to explore at actual size.'
                : 'Use left and right arrow keys to browse.'}{' '}
              Press Escape to close.
            </p>
          </div>
        )}
      </dialog>
    </div>
  );
}

/** The same arrow as src/components/ui/Arrow.astro, for this island. */
function Arrow({ direction }: { direction: 'left' | 'right' }) {
  return (
    <svg
      className="arrow"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="square"
      aria-hidden="true"
      focusable="false"
    >
      <g transform={`rotate(${direction === 'left' ? 180 : 0} 8 8)`}>
        <path d="M2.5 8h10.25M9 3.75 13.25 8 9 12.25" />
      </g>
    </svg>
  );
}
