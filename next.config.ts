import type { NextConfig } from "next";
import { withWorkflow } from "workflow/next";

const config: NextConfig = {
  poweredByHeader: false,
  allowedDevOrigins: ["localhost", "127.0.0.1"],
  outputFileTracingExcludes: {
    "/*": [
      "./.env",
      "./.env.*",
      "./.local-data/**/*",
      "./artifacts/**/*",
      "./test-results/**/*",
      "./playwright-report/**/*",
      "./.git/**/*",
    ],
  },
  outputFileTracingIncludes: {
    "/api/ai-runs/**": [
      "./public/ai-repair-runner-v1.mjs",
      "./public/ai-repair-oracle-v1.mjs",
      "./public/ai-repair-runner-v2.mjs",
      "./public/ai-repair-oracle-v2.mjs",
      "./node_modules/ses/dist/ses.cjs",
      "./node_modules/acorn/dist/acorn.mjs",
      "./node_modules/ses/LICENSE",
      "./node_modules/acorn/LICENSE",
    ],
    "/api/paradox/sandbox": [
      "./public/replay-runtime.mjs",
      "./public/paradox-commerce.mjs",
      "./public/paradox-oracle.mjs",
    ],
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
        ],
      },
    ];
  },
};
export default withWorkflow(config);
