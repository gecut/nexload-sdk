import { logger } from "@nexload-sdk/logger";
import { formatRelativeTime } from "@nexload-sdk/persian/relative";
import { Suspense } from "react";

import { LaterLabel, RenderedLabel } from "./_labels";
import { PostedAt } from "./_posted-at";

const log = logger.child({ module: "relative-page" });
const OLD_DATE = "2024-03-20";

async function readCachedNow() {
  "use cache";

  return new Date();
}

async function RecentLabels({ searchParams }: Pick<PageProps<"/relative">, "searchParams">) {
  const { at } = await searchParams;
  const date = typeof at === "string" ? at : OLD_DATE;

  // Written at request time, so the test sees which configuration a page uses on the server.
  log.info({ event: "fixture.page.rendered" }, "Page rendered");

  return (
    <>
      <PostedAt date={date} />
      <LaterLabel date={date} />
    </>
  );
}

export default async function RelativePage({ searchParams }: PageProps<"/relative">) {
  return (
    <>
      <p id="cached">{formatRelativeTime(OLD_DATE, { now: await readCachedNow() })}</p>
      <Suspense><PostedAt date={OLD_DATE} /></Suspense>
      <Suspense><RenderedLabel date={OLD_DATE} /></Suspense>
      <Suspense><RecentLabels searchParams={searchParams} /></Suspense>
    </>
  );
}
