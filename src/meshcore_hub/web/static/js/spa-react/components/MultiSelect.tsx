import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

export interface MultiSelectOption {
  id: string;
  name: string;
  title?: string;
}

interface MultiSelectProps {
  label: string;
  /** Button text while nothing is selected. */
  allLabel: string;
  groups: { label: string; options: MultiSelectOption[] }[];
  selected: string[];
  onChange: (selected: string[]) => void;
}

/** Dropdown of grouped checkboxes that stays open while several are picked. */
export function MultiSelect({
  label,
  allLabel,
  groups,
  selected,
  onChange,
}: MultiSelectProps) {
  const { t } = useTranslation();
  const panelId = useId();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  const shownGroups = groups.filter((group) => group.options.length > 0);
  const only =
    selected.length === 1
      ? shownGroups
          .flatMap((group) => group.options)
          .find((option) => option.id === selected[0])
      : undefined;
  const summary =
    selected.length === 0
      ? allLabel
      : (only?.name ?? t("common.n_selected", { count: selected.length }));

  const toggle = (id: string) =>
    onChange(
      selected.includes(id)
        ? selected.filter((other) => other !== id)
        : [...selected, id],
    );

  return (
    <div
      ref={rootRef}
      className="relative inline-block max-w-full"
      data-testid="multi-select"
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !open) return;
        setOpen(false);
        buttonRef.current?.focus();
      }}
      onBlur={(e) => {
        // Tabbing away closes; a null target is just the window losing focus.
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) {
          setOpen(false);
        }
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        className={`select select-sm w-64 max-w-full cursor-pointer ${
          selected.length > 0 ? "select-primary" : ""
        }`}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="truncate">
          <span className="opacity-70">{label}:</span>{" "}
          <span className={selected.length > 0 ? "font-medium" : ""}>
            {summary}
          </span>
        </span>
      </button>
      {open && (
        <div
          id={panelId}
          className="absolute left-0 top-full z-40 mt-1 w-72 max-w-[calc(100vw-2rem)] max-h-80 flex flex-col surface-floating"
          data-testid="multi-select-panel"
        >
          <div className="min-h-0 overflow-y-auto p-2">
            {shownGroups.map((group) => (
              <fieldset key={group.label} className="mb-1 min-w-0">
                <legend className="px-2 py-1 text-xs font-semibold opacity-60">
                  {group.label}
                </legend>
                {group.options.map((option) => (
                  <label
                    key={option.id}
                    title={option.title}
                    className="flex items-center gap-2 px-2 py-1.5 rounded cursor-pointer hover:bg-base-content/10"
                  >
                    <input
                      type="checkbox"
                      className="checkbox checkbox-sm checkbox-primary"
                      checked={selected.includes(option.id)}
                      onChange={() => toggle(option.id)}
                    />
                    <span className="truncate text-sm">{option.name}</span>
                  </label>
                ))}
              </fieldset>
            ))}
          </div>
          {selected.length > 0 && (
            <button
              type="button"
              className="btn btn-ghost btn-sm shrink-0 m-2 mt-1"
              onClick={() => {
                onChange([]);
                // This button is about to go; keep keyboard users in place.
                buttonRef.current?.focus();
              }}
            >
              {t("common.clear")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
