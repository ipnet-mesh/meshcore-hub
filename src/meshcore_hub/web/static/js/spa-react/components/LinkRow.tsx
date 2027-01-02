import type { HTMLAttributes, MouseEvent } from "react";
import { useNavigate } from "react-router";

const INTERACTIVE = "a, button, input, select, label, summary, [role='button']";

interface LinkRowProps extends HTMLAttributes<HTMLElement> {
  /** Element to render: a table row or a card. */
  as?: "tr" | "div";
  /** Where a click leads; without it the row is plain. */
  to?: string | null;
}

/**
 * A row or card that opens a page when clicked anywhere.
 *
 * The click area is only a shortcut for the mouse. Always put a real `Link` to
 * the same address inside, so that keyboards, screen readers and "open in new
 * tab" work too.
 */
export function LinkRow({
  as: Tag = "tr",
  to,
  className = "",
  ...rest
}: LinkRowProps) {
  const navigate = useNavigate();

  const handleClick = (e: MouseEvent<HTMLElement>) => {
    if (!to || e.defaultPrevented) return;
    // React also reports clicks in panels opened from the row.
    if (!e.currentTarget.contains(e.target as Node)) return;
    // Links and buttons inside the row keep their own behaviour.
    if ((e.target as Element).closest(INTERACTIVE)) return;
    // Selecting text to copy it ends with a click.
    if (window.getSelection()?.toString()) return;
    if (e.ctrlKey || e.metaKey) {
      window.open(to, "_blank", "noopener");
      return;
    }
    navigate(to);
  };

  const interactive =
    Tag === "tr" ? "hover cursor-pointer" : "surface-interactive cursor-pointer";
  return (
    <Tag
      {...rest}
      className={`${className} ${to ? interactive : ""}`.trim()}
      onClick={handleClick}
    />
  );
}
