import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  it,
  vi,
} from "vitest";
import {
  newAiRun,
  verification,
  digest,
} from "../src/server/ai-repair/service";
import {
  executeSource,
  fixtureHash,
  sourceHash,
} from "../src/server/ai-repair/executor";
import { finalFixtures } from "../src/server/ai-repair/service";
import { createLocalSourceRunner } from "./helpers/ai-source-runner";
import type { StoredAiRun } from "../src/server/ai-repair/store";
import type { AiRepairVerification } from "../src/lib/ai-repair/run-types";
import { AI_MODEL, aiReadiness } from "../src/server/ai-repair/config";

const shared = vi.hoisted(() => vi.fn());
vi.mock("../src/server/ai-repair/runtime", () => ({ aiStore: { shared } }));
import { GET } from "../src/app/api/ai-runs/status/route";

const local = createLocalSourceRunner(),
  token = "p".repeat(43),
  proofUrl = `https://nightshift.example/share/ai/${token}`,
  sandboxId = "nightshift-ai-unit-public-proof";
let valid: StoredAiRun;
function cloudReceiptFixture(value: AiRepairVerification) {
  // Unit-only provider metadata. Actual source and business checks below execute in SES locally.
  value.provider = "Vercel Sandbox";
  value.sandboxId = sandboxId;
  value.execution.executionProvider = "Vercel Sandbox";
  value.execution.receipt.provider = "Vercel Sandbox";
  value.execution.receipt.sandboxId = sandboxId;
  return value;
}
beforeAll(async () => {
  const source =
      "export async function handle(event,state,api){return {total:event.items[0]};}",
    repair =
      "export async function handle(event,state,api){return {total:event.items.reduce((sum,item)=>sum+item,0)};}";
  valid = newAiRun(
    {
      contractId: "custom-json",
      source,
      examples: [{ input: { items: [3, 1, 2] }, expected: { total: 6 } }],
      relations: ["order-independent"],
    },
    "unit-proof",
    "unit-owner",
    "unit-reservation",
  );
  valid.private.finalFixtures = finalFixtures(valid, 123456);
  valid.private.sandboxId = sandboxId;
  valid.private.candidateFrozenHash = sourceHash(repair);
  valid.private.nextAction = "done";
  valid.run.status = "verified";
  valid.run.providerEvidence = "observed";
  valid.run.baseline = cloudReceiptFixture(
    verification(
      await executeSource({
        source,
        contractId: "custom-json",
        fixtures: valid.private.training,
        runner: local.runner,
      }),
    ),
  );
  const diagnostic = cloudReceiptFixture(
      verification(
        await executeSource({
          source: repair,
          contractId: "custom-json",
          fixtures: valid.private.training,
          runner: local.runner,
        }),
      ),
    ),
    final = cloudReceiptFixture(
      verification(
        await executeSource({
          source: repair,
          contractId: "custom-json",
          fixtures: valid.private.finalFixtures,
          runner: local.runner,
        }),
      ),
    );
  valid.run.candidates = [
    {
      id: "unit-candidate",
      source: repair,
      sourceHash: sourceHash(repair),
      rationale: "Sum the declared inputs.",
      evidenceIds: [],
      createdAt: new Date().toISOString(),
      verification: diagnostic,
      certification: final,
    },
  ];
  valid.run.finalVerification = final;
  valid.run.certification = {
    candidateHash: sourceHash(repair),
    fixtureHash: fixtureHash(valid.private.finalFixtures),
    committedAt: new Date().toISOString(),
  };
  valid.run.modelAttempts = [
    {
      id: "unit-model",
      at: new Date().toISOString(),
      provider: "OpenAI",
      model: AI_MODEL,
      responseId: "resp_unit_status_proof",
      status: "completed",
      inputTokens: 0,
      outputTokens: 0,
      reservedMicros: 30_000,
      chargedMicros: 30_000,
      toolActions: [
        { name: "propose_patch", arguments: { sourceBytes: repair.length } },
      ],
    },
  ];
}, 30_000);
beforeEach(() => {
  vi.stubEnv("APP_URL", "https://nightshift.example");
  vi.stubEnv("NIGHTSHIFT_PUBLIC_PROOF_URL", proofUrl);
  shared.mockReset().mockResolvedValue(structuredClone(valid));
});
afterEach(() => vi.unstubAllEnvs());
afterAll(local.cleanup);

it("adds a same-origin unexpired proof after checking stored source/corpus/model/Sandbox evidence", async () => {
  const response = await GET();
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({
    ...aiReadiness(),
    publishedProofUrl: proofUrl,
  });
  expect(shared).toHaveBeenCalledWith(digest(token));
  expect(response.headers.get("cache-control")).toBe("no-store");
});

it("does not promote archived runtime proof as evidence for current readiness", async () => {
  const archived = structuredClone(valid);
  for (const verification of [
    archived.run.baseline,
    archived.run.finalVerification,
    ...archived.run.candidates.flatMap((c) => [
      c.verification,
      c.certification,
    ]),
  ])
    if (verification)
      verification.execution.receipt.runtimeVersion =
        "nightshift-source-execution/1.0.0";
  shared.mockResolvedValueOnce(archived);
  expect(await (await GET()).json()).toEqual(aiReadiness());
});

it("omits absent, off-origin, malformed and credential-bearing links without querying storage", async () => {
  for (const value of [
    undefined,
    "",
    `https://other.example/share/ai/${token}`,
    `https://unit:password@nightshift.example/share/ai/${token}`,
    proofUrl + "?key=x",
    proofUrl + "?",
    proofUrl + "#fragment",
    proofUrl + "#",
    proofUrl + "/",
    "javascript:alert(1)",
    "https://nightshift.example/share/ai/short",
    `https://nightshift.example/share/ai/${token.slice(1)}%2F`,
    " " + proofUrl,
  ]) {
    vi.stubEnv("NIGHTSHIFT_PUBLIC_PROOF_URL", value);
    const response = await GET();
    expect(await response.json()).toEqual(aiReadiness());
  }
  expect(shared).not.toHaveBeenCalled();
});

it("preserves readiness when a configured proof expired, was revoked or storage is unavailable", async () => {
  shared.mockRejectedValue(new Error("Unavailable published proof"));
  const expected = aiReadiness();
  const response = await GET();
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual(expected);
});

it("withholds the link for tampered source, changed corpus, incomplete checks, missing model provenance or local receipts", async () => {
  const cases: ((record: StoredAiRun) => void)[] = [
    (record) => {
      record.run.status = "rejected";
    },
    (record) => {
      record.run.candidates[0].source += "\n// changed bytes";
    },
    (record) => {
      record.private.finalFixtures[0].expected = { total: 7 };
    },
    (record) => {
      record.run.finalVerification!.complete = false;
    },
    (record) => {
      record.run.finalVerification!.checks[0].passed = false;
    },
    (record) => {
      record.run.finalVerification!.execution.receipt.exitCode = 1;
    },
    (record) => {
      record.run.finalVerification!.execution.receipt.sandboxId =
        "nightshift-ai-unrelated";
    },
    (record) => {
      record.run.finalVerification!.execution.receipt.provider =
        "local-process";
    },
    (record) => {
      record.run.modelAttempts = [];
    },
    (record) => {
      record.run.modelAttempts[0].responseId = undefined;
    },
    (record) => {
      record.run.modelAttempts[0].model = "unit-unobserved-model";
    },
    (record) => {
      record.run.modelAttempts[0].toolActions = [
        { name: "inspect", arguments: {} },
      ];
    },
  ];
  for (const mutate of cases) {
    const record = structuredClone(valid);
    mutate(record);
    shared.mockResolvedValueOnce(record);
    expect(await (await GET()).json()).toEqual(aiReadiness());
  }
});
