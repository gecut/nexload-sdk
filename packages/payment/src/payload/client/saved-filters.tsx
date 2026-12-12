import { useEffect, useState } from "react";

import { type SavedFilter, savedFilterHref } from "./helpers.js";

/**
 * Preset filter links above a list table. The links are built after mount: the overdue cut-off
 * depends on the current time, which would differ between server render and hydration.
 */
export function SavedFilters({ filters }: { filters: SavedFilter[] }) {
  const [now, setNow] = useState<number | undefined>(undefined);

  useEffect(() => setNow(Date.now()), []);

  if (now === undefined) return null;

  return (
    <nav className="payment-saved-filters" aria-label="Saved filters">
      {filters.map((filter) => (
        <a key={filter.kind} className="btn btn--style-secondary btn--size-small" href={savedFilterHref(filter, now)}>
          {filter.label}
        </a>
      ))}{" "}
      <a className="btn btn--style-secondary btn--size-small" href="?">
        All
      </a>
    </nav>
  );
}
