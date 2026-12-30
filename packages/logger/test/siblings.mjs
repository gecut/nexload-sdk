import { createRequire } from "node:module";

/**
 * Loads the pino that Payload uses. Payload builds its own logger from `getPayloadLoggerConfig()`,
 * with another major version of pino than this package. `payload-preset` is the package that installs Payload.
 */
export function payloadPino() {
  const fromPreset = createRequire(new URL("../../payload-preset/package.json", import.meta.url));
  const fromPayload = createRequire(fromPreset.resolve("payload"));

  return fromPayload("pino");
}
