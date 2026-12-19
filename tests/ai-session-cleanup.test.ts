import { afterEach, expect, it, vi } from "vitest";
const sandbox = vi.hoisted(() => ({
  name: "nightshift-ai-setup-test",
  writeFiles: vi.fn(),
  stop: vi.fn(),
}));
vi.mock("@vercel/sandbox", () => ({
  Sandbox: {
    create: vi.fn(async () => sandbox),
    get: vi.fn(async () => sandbox),
  },
}));
import { createSourceSession } from "../src/server/ai-repair/executor";
afterEach(() => vi.resetAllMocks());
it("stops a newly created VM if runtime installation fails before the caller receives its ID", async () => {
  sandbox.writeFiles.mockRejectedValue(new Error("installation failed"));
  sandbox.stop.mockResolvedValue(undefined);
  await expect(createSourceSession()).rejects.toThrow("installation failed");
  expect(sandbox.stop).toHaveBeenCalledTimes(1);
});
it("also stops an attached VM when its runtime cannot be installed", async () => {
  sandbox.writeFiles.mockRejectedValue(new Error("installation failed"));
  sandbox.stop.mockResolvedValue(undefined);
  await expect(
    createSourceSession({ sandboxId: sandbox.name }),
  ).rejects.toThrow("installation failed");
  expect(sandbox.stop).toHaveBeenCalledTimes(1);
});
