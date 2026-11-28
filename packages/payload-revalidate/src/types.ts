import type { Logger } from "@nexload-sdk/logger";

export type PathTarget = string | { path: string; type?: "layout" | "page" };

export type WirePath = { path: string; type?: "layout" | "page" };

export type Targets = { tags?: string[]; paths?: PathTarget[] };

export type WireBatch = { tags: string[]; paths: WirePath[] };

export type RevalidatorOptions = {
  url: string | undefined;
  secret?: string;
  enabled?: boolean;
  logger?: Logger;
  endpoint?: string;
  timeoutMs?: number;
  retries?: number;
};

export type Transport = (batch: WireBatch) => Promise<void>;

export type Revalidator = {
  send(targets: Targets): Promise<void>;
  flush(): Promise<void>;
};
