import { createSealer, isSealError } from "@nexload-sdk/seal";
import { createOpener } from "@nexload-sdk/seal/open";
import { sealedCredentialsField } from "@nexload-sdk/seal/payload";
import { z } from "zod";

// ============================================================================
// 1. CMS: seal with the public key only
// ============================================================================

const kavenegarCredentials = z.object({ apiKey: z.string().min(10), sender: z.string().optional() });

export const smsCredentials = sealedCredentialsField({
  publicKey: "<NEXLOAD_SEAL_PUBLIC_KEY>",
  purpose: "nexload:sms",
  schemas: { kavenegar: kavenegarCredentials },
  discriminatorField: "provider",
});

export const smsProviders = {
  slug: "sms-providers",
  hooks: { beforeChange: [smsCredentials.hooks.beforeChange], afterRead: [smsCredentials.hooks.afterRead] },
  fields: [{ name: "provider", type: "select" as const, required: true, options: ["kavenegar"] }, ...smsCredentials.fields],
};

export const sealer = createSealer({ publicKey: "<NEXLOAD_SEAL_PUBLIC_KEY>", purpose: "nexload:sms" });

// ============================================================================
// 2. API: open with the private keys (current first)
// ============================================================================

const opener = createOpener({
  privateKeys: ["<NEXLOAD_SEAL_PRIVATE_KEY>"],
  purpose: "nexload:sms",
  cacheTtlMs: 5 * 60_000,
});

export async function readCredentials(token: string): Promise<z.infer<typeof kavenegarCredentials> | undefined> {
  try {
    return kavenegarCredentials.parse(await opener.open(token));
  } catch (error) {
    if (isSealError(error) && error.code === "SEAL_KEY_UNKNOWN") return undefined;
    throw error;
  }
}
