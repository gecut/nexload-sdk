import { createRevalidator } from "@nexload-sdk/payload-revalidate";
import { createRevalidateHandler } from "@nexload-sdk/payload-revalidate/next";
import { createTestRevalidator } from "@nexload-sdk/payload-revalidate/testing";

export const revalidator = createRevalidator({
  url: "https://example.com",
  secret: "example-secret",
});

export const POST = createRevalidateHandler({
  secret: "example-secret",
});

export const testHarness = createTestRevalidator();
