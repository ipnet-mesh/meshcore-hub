import { useSyncExternalStore } from "react";

function subscribeTheme(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme"],
  });
  return () => observer.disconnect();
}

/** Re-render on theme change so colors read from CSS variables stay current. */
export function useThemeColors() {
  useSyncExternalStore(subscribeTheme, () =>
    document.documentElement.getAttribute("data-theme"),
  );
}
