import { connection } from "next/server";
import { formatRelativeTime } from "@nexload-sdk/persian/relative";

export async function PostedAt({ date }: { date: string }) {
  await connection();

  return <time dateTime={date}>{formatRelativeTime(date, { now: new Date() })}</time>;
}
