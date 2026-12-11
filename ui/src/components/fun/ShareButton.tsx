import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { t } from "../../lib/i18n";
import { CARD_H, CARD_W, copyCard, drawCard, saveCard, type CardSpec } from "../../lib/sharecard";

/**
 * Share as an image (Q89): a button that opens the card as it will look, to
 * copy for Discord or save. The card is drawn when opened, from what the
 * page shows then.
 */
export function ShareButton({ card, name, label }: { card: () => CardSpec; name: string; label?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [spec, setSpec] = useState<CardSpec | null>(null);
  // Where the preview floats: fixed to the window, so no panel clips it;
  // upwards from a button low in the window, so it is seen whole.
  const [at, setAt] = useState<React.CSSProperties>({});

  useEffect(() => {
    if (!open) return;
    const s = card();
    setSpec(s);
    if (canvas.current) void drawCard(s, canvas.current);
    const inside = (n: Node) => !!ref.current?.contains(n) || !!pop.current?.contains(n);
    const down = (e: MouseEvent) => {
      if (!inside(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    // A fixed preview would come loose from its button on a scroll.
    const scroll = (e: Event) => {
      if (!inside(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    window.addEventListener("scroll", scroll, true);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", key);
      window.removeEventListener("scroll", scroll, true);
    };
    // The card is read once per opening, from the page as it is then.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  return (
    <div className="fn-share" ref={ref}>
      <button
        className={open ? "km-chip on" : "km-chip"}
        aria-expanded={open}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const right = Math.max(8, window.innerWidth - r.right);
          setAt(r.bottom > window.innerHeight * 0.5 ? { right, bottom: window.innerHeight - r.top + 8 } : { right, top: r.bottom + 8 });
          setOpen((o) => !o);
        }}
        title={t("Share this as an image")}
      >
        <ShareIcon />
        {label ?? t("Share")}
      </button>
      {open &&
        createPortal(
          <div ref={pop} className="fn-share-pop" style={at} role="dialog" aria-label={t("Share as an image")}>
            <canvas ref={canvas} className="fn-share-preview" width={CARD_W} height={CARD_H} />
            <div className="fn-share-actions">
              <span className="hint">{t("1200 × 675, sized for Discord")}</span>
              <button className="km-chip" disabled={!spec} onClick={() => spec && void saveCard(spec, name)}>
                {t("Save…")}
              </button>
              <button className="primary" disabled={!spec} onClick={() => spec && void copyCard(spec).then(() => setOpen(false))}>
                {t("Copy image")}
              </button>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}

function ShareIcon() {
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden focusable="false">
      <path fill="currentColor" d="M18 16a3 3 0 0 0-2.4 1.2l-6.7-3.4a3 3 0 0 0 0-1.6l6.7-3.4A3 3 0 1 0 15 7l-6.7 3.4a3 3 0 1 0 0 3.2L15 17a3 3 0 1 0 3-1Z" />
    </svg>
  );
}
