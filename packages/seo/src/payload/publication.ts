import type { Config } from "payload";

import type { NexloadSeoOptions } from "./options";

/** No-op stub; Task 3.2 implements public publication date hooks here. */
export function applyPublication(config: Config, _options: NexloadSeoOptions): Config {
  return config;
}
