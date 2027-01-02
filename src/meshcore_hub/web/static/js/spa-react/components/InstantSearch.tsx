import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router";

/** Search in a list that is already loaded, kept in the address. */
export function useInstantSearch() {
  const [searchParams, setSearchParams] = useSearchParams();
  const search = searchParams.get("search") ?? "";
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  return {
    search,
    setSearch: (value: string) =>
      setSearchParams(
        (current) => {
          const next = new URLSearchParams(current);
          if (value) next.set("search", value);
          else next.delete("search");
          return next;
        },
        { replace: true },
      ),
    /** Whether every word occurs in one of the texts. */
    matches: (...texts: (string | null | undefined)[]) => {
      const all = texts.filter(Boolean).join("\n").toLowerCase();
      return words.every((word) => all.includes(word));
    },
  };
}

export function InstantSearch({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <input
      type="search"
      value={value}
      onChange={(e) => onChange(e.currentTarget.value)}
      placeholder={t("common.search")}
      aria-label={t("common.search")}
      className="input input-sm w-64 max-w-full"
      data-testid="instant-search"
    />
  );
}
