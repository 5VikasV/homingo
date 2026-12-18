import { mkdtemp, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { portableRuntimeFiles } from "../../src/server/ai-repair/executor";
import type {
  SourceRunner,
  TrustedRunnerResult,
} from "../../src/lib/ai-repair/types";
export function createLocalSourceRunner(): {
  runner: SourceRunner;
  cleanup(): Promise<void>;
} {
  const directories: string[] = [];
  const runner: SourceRunner = async (input) => {
    const directory = await mkdtemp(join(tmpdir(), "nightshift-source-test-"));
    directories.push(directory);
    const runtime = await portableRuntimeFiles();
    await Promise.all(
      [...runtime].map(([name, content]) =>
        writeFile(join(directory, name), content),
      ),
    );
    await writeFile(join(directory, "candidate.mjs"), input.source);
    await writeFile(
      join(directory, "execution.json"),
      JSON.stringify({
        sourceFile: "candidate.mjs",
        sourceHash: input.sourceHash,
        contractId: input.contractId,
        fixtures: input.fixtures,
        fixtureTimeoutMs: input.fixtureTimeoutMs,
        outputFile: "result.json",
      }),
    );
    return new Promise<TrustedRunnerResult>((resolve, reject) => {
      const child = spawn(process.execPath, ["runner.mjs", "execution.json"], {
        cwd: directory,
        stdio: ["ignore", "pipe", "pipe"],
        env: { PATH: process.env.PATH, NODE_ENV: "test" },
      });
      let output = "",
        errors = "";
      const timer = setTimeout(() => {
        child.kill("SIGKILL");
        reject(new Error("Local execution deadline exceeded"));
      }, input.timeoutMs);
      child.stdout.on("data", (data) => {
        output += data;
        if (output.length > 2_000_000) child.kill("SIGKILL");
      });
      child.stderr.on("data", (data) => {
        errors += data;
      });
      child.once("error", (error) => {
        clearTimeout(timer);
        reject(error);
      });
      child.once("close", async (code) => {
        clearTimeout(timer);
        if (code !== 0)
          return reject(
            new Error(errors.slice(0, 1500) || "Local child failed"),
          );
        try {
          if (!output)
            output = await readFile(join(directory, "result.json"), "utf8");
          resolve({
            ...JSON.parse(output),
            exitCode: code,
            provider: "local-process",
          });
        } catch (error) {
          reject(error);
        }
      });
    });
  };
  return {
    runner,
    cleanup: async () => {
      await Promise.all(
        directories.map((path) => rm(path, { recursive: true, force: true })),
      );
    },
  };
}
