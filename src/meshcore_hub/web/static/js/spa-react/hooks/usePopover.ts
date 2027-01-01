import { useEffect, useId, useRef, useState } from "react";
import type { FocusEvent, KeyboardEvent } from "react";

/**
 * Open state for a button that reveals a panel.
 *
 * Spread `rootProps` on the element wrapping both, and `buttonProps` on the
 * button. Escape, a click outside and tabbing away all close the panel.
 */
export function usePopover() {
  const panelId = useId();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  return {
    open,
    close: () => setOpen(false),
    panelId,
    buttonRef,
    rootProps: {
      ref: (element: HTMLElement | null) => {
        rootRef.current = element;
      },
      onKeyDown: (e: KeyboardEvent) => {
        if (e.key !== "Escape" || !open) return;
        setOpen(false);
        buttonRef.current?.focus();
      },
      onBlur: (e: FocusEvent) => {
        // Tabbing away closes; a null target is just the window losing focus.
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) {
          setOpen(false);
        }
      },
    },
    buttonProps: {
      ref: buttonRef,
      type: "button" as const,
      "aria-expanded": open,
      "aria-controls": open ? panelId : undefined,
      onClick: () => setOpen((value) => !value),
    },
  };
}
