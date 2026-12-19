/** NIGHTSHIFT trusted runner v2. Candidate source executes only inside SES. */
import {
  Worker,
  isMainThread,
  parentPort,
  workerData,
} from "node:worker_threads";
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { parse } from "./acorn.mjs";
import "./ses.cjs";
export const RUNTIME_VERSION = "nightshift-source-execution/2.0.0";
const clone = (value) => JSON.parse(JSON.stringify(value ?? null));
function functionSource(source) {
  const tree = parse(source, { ecmaVersion: "latest", sourceType: "module" });
  const item = tree.body[0],
    fn = item?.declaration;
  if (
    tree.body.length !== 1 ||
    item.type !== "ExportNamedDeclaration" ||
    fn?.type !== "FunctionDeclaration" ||
    !fn.async ||
    fn.id?.name !== "handle" ||
    fn.params.length !== 3
  )
    throw new Error("Export exactly async function handle(event, state, api).");
  function walk(node) {
    if (!node || typeof node !== "object") return;
    if (node.type === "ImportExpression" || node.type === "ImportDeclaration")
      throw new Error("Candidate imports are unavailable.");
    for (const value of Object.values(node))
      if (Array.isArray(value)) value.forEach(walk);
      else if (value && typeof value === "object") walk(value);
  }
  walk(fn);
  return source.slice(fn.start, fn.end) + "\nhandle;";
}
function errorText(error) {
  return String(error?.message ?? error ?? "Candidate execution failed").slice(
    0,
    300,
  );
}
async function executeFixture(source, contractId, fixture) {
  const started = performance.now();
  const input =
    fixture.input &&
    typeof fixture.input === "object" &&
    !Array.isArray(fixture.input)
      ? fixture.input
      : {};
  const events =
    contractId === "custom-json"
      ? fixture.relation?.kind === "retry-idempotency"
        ? [fixture.input, fixture.input]
        : [fixture.input]
      : Array.isArray(input.events)
        ? input.events
        : [];
  if (!events.length || events.length > 40)
    throw new Error("A fixture needs 1–40 events.");
  const initial =
    input.initial && typeof input.initial === "object"
      ? clone(input.initial)
      : {};
  const observations = {
    charges: [],
    orders: [],
    reservations: [],
    refunds: [],
    journals: [],
    stock: Number(initial.stock ?? 0),
    stockVersion: 0,
    captured: Number(initial.captured ?? 0),
    applied: [],
  };
  const captureKeys = new Map(),
    refundKeys = new Map(),
    journalKeys = new Map();
  const trace = [],
    outputs = new Array(events.length);
  let calls = 0;
  const record = (kind, event, detail) => {
    if (++calls > 160)
      throw new Error("Fixture operation allowance exhausted.");
    if (trace.length < 160)
      trace.push({
        index: trace.length,
        kind,
        eventId: typeof event?.id === "string" ? event.id : undefined,
        detail: clone(detail),
      });
  };
  const boundedKey = (value) => {
    const key = String(value ?? "");
    if (key.length > 512)
      throw new Error("Identity key exceeds 512 characters.");
    return key;
  };
  const safeResult = (value) => harden(clone(value));
  const state = {};
  const handle = new Compartment({}).evaluate(functionSource(source));
  async function invoke(event, index) {
    const current = clone(event);
    const objectEvent =
      current && typeof current === "object" && !Array.isArray(current)
        ? current
        : {};
    let lost = false;
    const api = {
      capture: async (keyValue) => {
        if (contractId !== "payments")
          throw new Error("capture is unavailable for this contract.");
        const key = boundedKey(keyValue);
        let charge = captureKeys.get(key);
        if (!charge) {
          charge = {
            id: `charge-${observations.charges.length + 1}`,
            key,
            tenant: objectEvent.tenant,
            orderId: objectEvent.orderId,
            currency: objectEvent.currency,
            amount: objectEvent.amount,
          };
          observations.charges.push(charge);
          captureKeys.set(key, charge);
        }
        record("capture", objectEvent, charge);
        if (objectEvent.loseAck && !lost) {
          lost = true;
          record("acknowledgement-lost", objectEvent, { committed: true });
          throw new Error("Acknowledgement lost after capture committed.");
        }
        return safeResult(charge);
      },
      catalog: async () => {
        if (contractId !== "cache")
          throw new Error("catalog is unavailable for this contract.");
        const found = (initial.catalog ?? []).find((row) =>
          ["tenant", "currency", "productId", "version"].every(
            (key) => row[key] === objectEvent[key],
          ),
        );
        if (!found) throw new Error("Authoritative catalog record missing.");
        record("catalog-read", objectEvent, found);
        return safeResult(found);
      },
      apply: async () => {
        if (contractId !== "webhooks")
          throw new Error("apply is unavailable for this contract.");
        let order = observations.orders.find(
          (row) => row.orderId === objectEvent.orderId,
        );
        if (!order) {
          order = {
            orderId: objectEvent.orderId,
            sequence: 0,
            status: "created",
            fulfillments: 0,
          };
          observations.orders.push(order);
        }
        const priorSequence = order.sequence;
        order.sequence = Number(objectEvent.sequence);
        order.status = objectEvent.status;
        if (objectEvent.status === "settled") order.fulfillments++;
        const entry = {
          eventId: objectEvent.id,
          orderId: objectEvent.orderId,
          previousSequence: priorSequence,
          sequence: order.sequence,
          status: order.status,
        };
        observations.applied.push(entry);
        record("webhook-applied", objectEvent, entry);
        return safeResult(order);
      },
      readStock: async () => {
        if (contractId !== "inventory")
          throw new Error("readStock is unavailable for this contract.");
        const snapshot = {
          available: observations.stock,
          version: observations.stockVersion,
        };
        record("stock-read", objectEvent, snapshot);
        return safeResult(snapshot);
      },
      writeReservation: async (args) => {
        if (contractId !== "inventory")
          throw new Error("writeReservation is unavailable for this contract.");
        if (
          !args ||
          !Number.isSafeInteger(args.available) ||
          args.available < 0
        )
          throw new Error(
            "Reservation availability must be a non-negative integer.",
          );
        if (
          args.expectedVersion !== undefined &&
          args.expectedVersion !== observations.stockVersion
        ) {
          record("reservation-conflict", objectEvent, {
            ok: false,
            conflict: true,
          });
          return safeResult({ ok: false, conflict: true });
        }
        observations.stock = args.available;
        observations.stockVersion++;
        const row = {
          requestId: objectEvent.id,
          quantity: objectEvent.quantity,
          remaining: observations.stock,
          version: observations.stockVersion,
        };
        observations.reservations.push(row);
        record("reservation-committed", objectEvent, row);
        return safeResult({ ok: true, ...row });
      },
      yield: async () => {
        record("yield", objectEvent, {});
        await Promise.resolve();
      },
      balance: async () => {
        if (contractId !== "refunds")
          throw new Error("balance is unavailable for this contract.");
        return safeResult({
          captured: observations.captured,
          refunded: observations.refunds.reduce(
            (sum, row) => sum + row.amount,
            0,
          ),
        });
      },
      refund: async (keyValue) => {
        if (contractId !== "refunds")
          throw new Error("refund is unavailable for this contract.");
        const key =
          keyValue === undefined ? `unkeyed-${calls}` : boundedKey(keyValue);
        let row = refundKeys.get(key);
        if (!row) {
          row = {
            id: `refund-${observations.refunds.length + 1}`,
            refundId: objectEvent.refundId,
            amount: objectEvent.amount,
            key,
          };
          observations.refunds.push(row);
          refundKeys.set(key, row);
        }
        record("refund-committed", objectEvent, row);
        return safeResult({ ok: true, ...row });
      },
      post: async (args) => {
        if (contractId !== "accounting")
          throw new Error("post is unavailable for this contract.");
        if (
          !args ||
          !Number.isSafeInteger(args.debit) ||
          !Number.isSafeInteger(args.credit)
        )
          throw new Error("Journal amounts must be integer minor units.");
        const key =
          args.key === undefined ? `unkeyed-${calls}` : boundedKey(args.key);
        let row = journalKeys.get(key);
        if (!row) {
          row = {
            id: `journal-${observations.journals.length + 1}`,
            tenant: objectEvent.tenant,
            invoiceId: objectEvent.invoiceId,
            currency: objectEvent.currency,
            debit: args.debit,
            credit: args.credit,
            key,
          };
          observations.journals.push(row);
          journalKeys.set(key, row);
        }
        record("journal-posted", objectEvent, row);
        return safeResult({ ok: true, ...row });
      },
    };
    const available =
      contractId === "custom-json"
        ? {}
        : Object.fromEntries(
            Object.entries(api).filter(([name]) =>
              (
                ({
                  payments: ["capture"],
                  cache: ["catalog"],
                  webhooks: ["apply"],
                  inventory: ["readStock", "writeReservation", "yield"],
                  refunds: ["balance", "refund"],
                  accounting: ["post"],
                })[contractId] ?? []
              ).includes(name),
            ),
          );
    record("request", objectEvent, current);
    const value = await handle(harden(current), state, harden(available));
    const encoded = JSON.stringify(value ?? null);
    if (encoded.length > 16384 || JSON.stringify(state).length > 32768)
      throw new Error(
        "Candidate response or state exceeds the execution bound.",
      );
    outputs[index] = JSON.parse(encoded);
    record("response", objectEvent, outputs[index]);
  }
  let failure;
  try {
    const seen = new Set();
    for (let index = 0; index < events.length; index++) {
      if (seen.has(index)) continue;
      const group = events[index]?.concurrentGroup;
      if (
        typeof group === "string" &&
        ["inventory", "payments"].includes(contractId)
      ) {
        const peers = events
          .map((event, i) => ({ event, i }))
          .filter(({ event }) => event.concurrentGroup === group);
        peers.forEach(({ i }) => seen.add(i));
        // Retain final records only after every operation in this wave settles.
        const settled = await Promise.allSettled(
          peers.map(({ event, i }) => invoke(event, i)),
        );
        const rejected = settled.find(
          (outcome) => outcome.status === "rejected",
        );
        if (rejected) throw rejected.reason;
      } else {
        seen.add(index);
        await invoke(events[index], index);
      }
    }
  } catch (error) {
    failure = errorText(error);
  }
  return {
    fixtureId: fixture.id,
    outputs,
    observations,
    trace,
    durationMs: Math.round(performance.now() - started),
    ...(failure ? { error: failure } : {}),
  };
}
if (!isMainThread) {
  lockdown({
    errorTaming: "safe",
    consoleTaming: "safe",
    stackFiltering: "concise",
  });
  executeFixture(workerData.source, workerData.contractId, workerData.fixture)
    .then((result) => parentPort.postMessage(result))
    .catch((error) =>
      parentPort.postMessage({
        fixtureId: workerData.fixture.id,
        outputs: [],
        observations: {},
        trace: [],
        durationMs: 0,
        error: errorText(error),
      }),
    );
} else if (process.argv[2]) {
  const specification = JSON.parse(readFileSync(process.argv[2], "utf8"));
  const source = readFileSync(
    specification.sourceFile ?? "candidate.mjs",
    "utf8",
  );
  const installedSourceHash = createHash("sha256").update(source).digest("hex");
  if (installedSourceHash !== specification.sourceHash)
    throw new Error("Installed candidate source hash differs.");
  const results = [];
  for (const fixture of specification.fixtures) {
    const result = await new Promise((resolve) => {
      const baselineRss = process.memoryUsage().rss;
      const worker = new Worker(new URL(import.meta.url), {
        workerData: { source, contractId: specification.contractId, fixture },
        resourceLimits: {
          maxOldGenerationSizeMb: 48,
          maxYoungGenerationSizeMb: 12,
          stackSizeMb: 4,
        },
      });
      let done = false;
      const settle = (value) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        clearInterval(memoryMonitor);
        if (process.memoryUsage().rss - baselineRss > 128 * 1024 * 1024)
          value = {
            ...value,
            error: "Candidate exceeded its process memory growth allowance.",
          };
        worker.terminate().then(
          () => resolve(value),
          () =>
            resolve({ ...value, error: "Candidate worker cleanup failed." }),
        );
      };
      const timer = setTimeout(
        () =>
          settle({
            fixtureId: fixture.id,
            outputs: [],
            observations: {},
            trace: [],
            durationMs: specification.fixtureTimeoutMs,
            error: "Candidate exceeded its fixture time allowance.",
          }),
        specification.fixtureTimeoutMs ?? 1500,
      );
      // Heap limits do not cover all native/ArrayBuffer allocations. Watch total
      // process growth as an additional guard; the VM has its own hard lifetime.
      const memoryMonitor = setInterval(() => {
        if (process.memoryUsage().rss - baselineRss > 128 * 1024 * 1024)
          settle({
            fixtureId: fixture.id,
            outputs: [],
            observations: {},
            trace: [],
            durationMs: 0,
            error: "Candidate exceeded its process memory growth allowance.",
          });
      }, 25);
      worker.on("message", settle);
      worker.on("error", (error) =>
        settle({
          fixtureId: fixture.id,
          outputs: [],
          observations: {},
          trace: [],
          durationMs: 0,
          error: errorText(error),
        }),
      );
      worker.on("exit", (code) => {
        if (code !== 0)
          settle({
            fixtureId: fixture.id,
            outputs: [],
            observations: {},
            trace: [],
            durationMs: 0,
            error: "Candidate worker stopped before producing evidence.",
          });
      });
    });
    results.push(result);
  }
  const encoded = JSON.stringify({
    runtimeVersion: RUNTIME_VERSION,
    installedSourceHash,
    completed: results.length === specification.fixtures.length,
    results,
  });
  if (specification.outputFile)
    writeFileSync(specification.outputFile, encoded);
  await new Promise((resolve, reject) =>
    process.stdout.write(encoded, (error) =>
      error ? reject(error) : resolve(),
    ),
  );
}
