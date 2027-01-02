import { useState } from "react";

/**
 * Open state of a filter panel. It opens whenever filters become active, for
 * example through a link, so that the reader can see what narrows the list.
 */
export function useFilterPanel(active: boolean) {
  const [open, setOpen] = useState(active);
  const [wasActive, setWasActive] = useState(active);
  if (active !== wasActive) {
    setWasActive(active);
    if (active) setOpen(true);
  }
  return { open, onChange: () => setOpen((current) => !current) };
}
