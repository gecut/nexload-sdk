"use client";

import { formatJalali } from "@nexload-sdk/persian/date";
import { formatRelativeTime } from "@nexload-sdk/persian/relative";
import { useEffect, useState } from "react";

/** The server and the browser render the same date first. The browser then puts the relative time in its place. */
export function LaterLabel({ date }: { date: string }) {
  const [label, setLabel] = useState(() => formatJalali(date));

  useEffect(() => {
    setLabel(formatRelativeTime(date));
  }, [date]);

  return <span id="later">{label}</span>;
}

/** Reads the clock while it renders, so it needs `<Suspense>` around it. */
export function RenderedLabel({ date }: { date: string }) {
  return <span id="rendered">{formatRelativeTime(date)}</span>;
}
