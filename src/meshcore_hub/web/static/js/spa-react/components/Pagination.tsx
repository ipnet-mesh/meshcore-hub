import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router";

const PAGE_SIZES = [20, 50, 100];

interface PaginationProps {
  page: number;
  totalPages: number;
  /** Length of the list; with it, readers can choose the page size. */
  total?: number | null;
  basePath: string;
  params?: Record<string, string | string[]>;
}

export function Pagination({
  page,
  totalPages,
  total,
  basePath,
  params = {},
}: PaginationProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const limit = Number(params.limit);
  const showSizes = !!total && (total > PAGE_SIZES[0] || totalPages > 1);
  if (totalPages <= 1 && !showSizes) return null;

  const queryParts: string[] = [];
  for (const [k, v] of Object.entries(params)) {
    if (k === "page" || v === null || v === undefined || v === "") continue;
    if (Array.isArray(v)) {
      v.forEach((item) =>
        queryParts.push(
          `${encodeURIComponent(k)}=${encodeURIComponent(item)}`,
        ),
      );
    } else {
      queryParts.push(`${encodeURIComponent(k)}=${encodeURIComponent(v)}`);
    }
  }
  const extraQuery = queryParts.length > 0 ? "&" + queryParts.join("&") : "";

  const pageUrl = (p: number) => `${basePath}?page=${p}${extraQuery}`;

  const pageNumbers: React.ReactNode[] = [];
  for (let p = 1; p <= totalPages; p++) {
    if (p === page) {
      pageNumbers.push(
        <button
          key={p}
          data-testid="pagination-page"
          data-page={p}
          className="join-item btn btn-sm btn-active"
        >
          {p}
        </button>,
      );
    } else if (
      p === 1 ||
      p === totalPages ||
      (p >= page - 2 && p <= page + 2)
    ) {
      pageNumbers.push(
        <Link
          key={p}
          to={pageUrl(p)}
          data-testid="pagination-page"
          data-page={p}
          className="join-item btn btn-sm"
        >
          {p}
        </Link>,
      );
    } else if (p === 2 || p === totalPages - 1) {
      pageNumbers.push(
        <button
          key={p}
          className="join-item btn btn-sm btn-disabled"
          disabled
        >
          ...
        </button>,
      );
    }
  }

  const sizes = (
    <label className="flex items-center gap-2 text-sm">
      <span className="opacity-70">{t("common.per_page")}</span>
      <select
        className="select select-sm w-auto"
        data-testid="page-size"
        value={limit}
        onChange={(e) => {
          const query = new URLSearchParams(extraQuery);
          query.set("limit", e.currentTarget.value);
          navigate(`${basePath}?${query}`);
        }}
      >
        {[...new Set([...PAGE_SIZES, limit])]
          .sort((a, b) => a - b)
          .map((size) => (
            <option key={size} value={size}>
              {size}
            </option>
          ))}
      </select>
    </label>
  );

  return (
    <div className="flex flex-wrap items-center justify-center gap-4 mt-6">
      {totalPages > 1 && (
      <div className="join" data-testid="pagination">
        {page > 1 ? (
          <Link
            to={pageUrl(page - 1)}
            data-testid="pagination-prev"
            className="join-item btn btn-sm"
          >
            {t("common.previous")}
          </Link>
        ) : (
          <button
            data-testid="pagination-prev"
            className="join-item btn btn-sm btn-disabled"
            disabled
          >
            {t("common.previous")}
          </button>
        )}
        {pageNumbers}
        {page < totalPages ? (
          <Link
            to={pageUrl(page + 1)}
            data-testid="pagination-next"
            className="join-item btn btn-sm"
          >
            {t("common.next")}
          </Link>
        ) : (
          <button
            data-testid="pagination-next"
            className="join-item btn btn-sm btn-disabled"
            disabled
          >
            {t("common.next")}
          </button>
        )}
      </div>
      )}
      {showSizes && sizes}
    </div>
  );
}
