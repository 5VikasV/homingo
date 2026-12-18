import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";
// Only an explicitly selected canary may create synthetic account records.
const accountCanarySelected = process.argv.some(
  (argument, index) =>
    ["-t", "--testNamePattern"].includes(argument) &&
    process.argv[index + 1] === "@account-canary",
);
const actualModelLocalSelected = process.argv.some(
  (argument, index) =>
    ["-t", "--testNamePattern"].includes(argument) &&
    process.argv[index + 1] === "@ai-model-local-canary",
);
const aiCloudSelected = process.argv.some(
  (argument, index) =>
    ["-t", "--testNamePattern"].includes(argument) &&
    process.argv[index + 1] === "@ai-cloud-canary",
);
const aiCloudCustomSelected = process.argv.some(
  (argument, index) =>
    ["-t", "--testNamePattern"].includes(argument) &&
    process.argv[index + 1] === "@ai-cloud-custom-canary",
);
const jsonbHashSelected = process.argv.some(
  (argument, index) =>
    ["-t", "--testNamePattern"].includes(argument) &&
    process.argv[index + 1] === "@jsonb-hash-canary",
);
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    env: {
      NIGHTSHIFT_ACCOUNT_CANARY: accountCanarySelected ? "1" : "0",
      NIGHTSHIFT_JSONB_HASH_CANARY: jsonbHashSelected ? "1" : "0",
      NIGHTSHIFT_AI_CLOUD_CANARY: aiCloudSelected ? "1" : "0",
      NIGHTSHIFT_AI_CLOUD_CUSTOM_CANARY: aiCloudCustomSelected ? "1" : "0",
      NIGHTSHIFT_ACTUAL_MODEL_LOCAL_CANARY: actualModelLocalSelected
        ? "1"
        : "0",
    },
  },
});
