import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SERVICE_SOURCE } from "../src/server/sandbox";
import { getSources } from "../src/lib/scenarios";

let directory: string,
  child: ChildProcess,
  provider: Server,
  serviceUrl: string,
  providerUrl: string;
const ledger = new Map<
  string,
  { id: string; amount: number; tenant: string }
>();
const deliveries = new Map<string, number>();

describe("Actual Node HTTP service harness", () => {
  beforeAll(async () => {
    directory = await mkdtemp(join(tmpdir(), "nightshift-harness-"));
    for (const scenario of ["payments", "cache"] as const) {
      const sources = getSources(scenario);
      await writeFile(join(directory, `${scenario}broken.mjs`), sources.before);
      await writeFile(join(directory, `${scenario}fixed.mjs`), sources.after);
    }
    provider = createServer(async (req, res) => {
      res.setHeader("content-type", "application/json");
      if (req.headers.authorization !== "Bearer scoped-test-capability") {
        res.writeHead(403);
        res.end("{}");
        return;
      }
      let raw = "";
      for await (const chunk of req) raw += chunk;
      const body = JSON.parse(raw);
      if (body.branchId.startsWith("cache")) {
        const tenant = body.caseId === "a" ? "atlas" : "orbit";
        res.end(
          JSON.stringify({
            tenant,
            currency: "USD",
            amount: tenant === "atlas" ? 1000 : 2000,
          }),
        );
        return;
      }
      const operation = body.branchId + ":" + body.caseId;
      const key = body.branchId + ":" + body.key;
      if (!ledger.has(key))
        ledger.set(key, {
          id: `charge-${ledger.size}`,
          amount: 1000,
          tenant: "atlas",
        });
      const calls = (deliveries.get(operation) || 0) + 1;
      deliveries.set(operation, calls);
      if (calls === 1) {
        res.writeHead(504);
        res.end(
          JSON.stringify({
            error: "Gateway lost acknowledgement after commit",
          }),
        );
        return;
      }
      res.end(JSON.stringify(ledger.get(key)));
    });
    await new Promise<void>((resolve) =>
      provider.listen(0, "127.0.0.1", resolve),
    );
    providerUrl = `http://127.0.0.1:${(provider.address() as { port: number }).port}`;
    const source = SERVICE_SOURCE.replace(
      ".listen(3000,'0.0.0.0');",
      ".listen(0,'127.0.0.1',function(){ console.log(this.address().port); });",
    );
    await writeFile(join(directory, "service.mjs"), source);
    child = spawn(process.execPath, ["service.mjs"], {
      cwd: directory,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const port = await new Promise<string>((resolve, reject) => {
      let error = "";
      child.stderr?.on("data", (value) => (error += value));
      child.once("error", reject);
      child.once("exit", () =>
        reject(new Error(error || "Service exited before ready")),
      );
      child.stdout?.once("data", (value) => resolve(String(value).trim()));
    });
    serviceUrl = `http://127.0.0.1:${port}`;
  });
  afterAll(async () => {
    child?.kill();
    await new Promise<void>(
      (resolve) => provider?.close(() => resolve()) || resolve(),
    );
    if (directory) await rm(directory, { recursive: true, force: true });
  });
  async function checkout(
    branchId: string,
    input: object,
    scenario = "payments",
  ) {
    const response = await fetch(`${serviceUrl}/checkout`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        branchId,
        token: "scoped-test-capability",
        provider: providerUrl,
        input,
        scenario,
      }),
      signal: AbortSignal.timeout(5000),
    });
    return { status: response.status, body: await response.json() };
  }
  it("both replies can be HTTP200 while only the repaired retry preserves one charge", async () => {
    const input = {
      id: "payment-a",
      tenant: "atlas",
      orderId: "order-1",
      currency: "INR",
      amount: 1000,
    };
    expect((await checkout("paymentsbroken", input)).status).toBe(200);
    expect((await checkout("paymentsfixed", input)).status).toBe(200);
    expect(
      [...ledger.keys()].filter((key) => key.startsWith("paymentsbroken:"))
        .length,
    ).toBe(2);
    expect(
      [...ledger.keys()].filter((key) => key.startsWith("paymentsfixed:"))
        .length,
    ).toBe(1);
  });
  it("executes the patched cache identity against two tenants", async () => {
    const first = {
      id: "a",
      tenant: "atlas",
      currency: "USD",
      productId: "shared",
      version: 1,
    };
    const second = { ...first, id: "b", tenant: "orbit" };
    await checkout("cachebroken", first, "cache");
    const broken = await checkout("cachebroken", second, "cache");
    await checkout("cachefixed", first, "cache");
    const fixed = await checkout("cachefixed", second, "cache");
    expect(broken.body.amount).toBe(1000);
    expect(fixed.body.amount).toBe(2000);
    expect(fixed.body.tenant).toBe("orbit");
  });
});
