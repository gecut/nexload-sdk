import { createNextHealthRoute } from "@nexload-sdk/healthcheck-next";
import { health } from "@/lib/health";

export const { GET, HEAD } = createNextHealthRoute(health, {
  scope: "diagnostics",
  protect: {
    bearerToken: process.env.HEALTHCHECK_DIAGNOSTICS_TOKEN,
    onMissingToken: "unavailable",
  },
});
