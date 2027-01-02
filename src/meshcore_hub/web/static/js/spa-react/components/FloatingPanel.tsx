import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

const MARGIN = 8;
const GAP = 4;

interface FloatingPanelProps {
  /** Element that opened the panel; it gets the focus back on Escape. */
  anchor: HTMLElement;
  onClose: () => void;
  label: string;
  children: ReactNode;
  "data-testid"?: string;
}

/**
 * A panel placed beside an element but rendered at the end of the page, so that
 * scrolling containers such as tables cannot cut it off.
 */
export function FloatingPanel({
  anchor,
  onClose,
  label,
  children,
  ...rest
}: FloatingPanelProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ left: -9999, top: -9999 });
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });

  useEffect(() => {
    panelRef.current?.focus({ preventScroll: true });
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (panelRef.current?.contains(target) || anchor.contains(target)) return;
      closeRef.current();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      closeRef.current();
      anchor.focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [anchor]);

  // The content may load after opening, which changes the size to fit in.
  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    const place = () => {
      const rect = anchor.getBoundingClientRect();
      const left = Math.max(
        MARGIN,
        Math.min(
          rect.left,
          window.innerWidth - panel.offsetWidth - MARGIN,
        ),
      );
      const above = rect.top - panel.offsetHeight - GAP;
      const below = rect.bottom + GAP;
      const fitsBelow =
        below + panel.offsetHeight + MARGIN <= window.innerHeight;
      setPosition({
        left: left + window.scrollX,
        top: (fitsBelow || above < MARGIN ? below : above) + window.scrollY,
      });
    };
    place();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(place);
    observer.observe(panel);
    return () => observer.disconnect();
  }, [anchor]);

  return createPortal(
    <div
      {...rest}
      ref={panelRef}
      role="dialog"
      aria-label={label}
      tabIndex={-1}
      className="absolute z-[800] w-64 max-w-[90vw] max-h-[60vh] overflow-y-auto surface-floating outline-none"
      style={position}
      // React passes events up to the row that holds the button.
      onClick={(e) => e.stopPropagation()}
    >
      {children}
    </div>,
    document.body,
  );
}
