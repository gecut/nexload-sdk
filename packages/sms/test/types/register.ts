import type { SmsMessageInput } from "../../src/index.js";

import type { templates } from "./fixture.js";

declare module "../../src/index.js" {
  interface SmsRegister {
    templates: typeof templates;
  }
}

export const registered: SmsMessageInput = { template: "otp", to: "x", tokens: { token: "1" } };
// @ts-expect-error once registered, an unknown template is refused
export const refused: SmsMessageInput = { template: "anything", to: "x", tokens: {} };
