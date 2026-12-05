import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  CONNECTED_STEPS,
  type ConnectedInvestigation,
  type InvestigationResearch,
} from "../src/lib/connected/types";
import { createInvestigationService } from "../src/server/connected/service";
import {
  N8nInvestigationStore,
  type InvestigationStore,
  type StoredInvestigation,
} from "../src/server/connected/store";
import { ConnectedError } from "../src/server/connected/errors";
import {
  fetchIncidentResearch,
  officialResearchSources,
} from "../src/server/connected/research";
import {
  assertConnectedOrigin,
  authorizeInternal,
  connectedConfig,
  connectedReadiness,
} from "../src/server/connected/config";
import {
  boundedJson,
  investigationOwnerCookie,
  parseCallback,
  parseInvestigationInput,
  parseStep,
  requireInvestigationOwner,
} from "../src/server/connected/http";

class MemoryStore implements InvestigationStore {
  records = new Map<string, string>();
  async get(id: string) {
    const revision = this.records.get(id);
    return revision
      ? { record: JSON.parse(revision) as ConnectedInvestigation, revision }
      : null;
  }
  async list(since?: string) {
    return [...this.records.values()]
      .map((revision) => ({
        record: JSON.parse(revision) as ConnectedInvestigation,
        revision,
      }))
      .filter((item) => !since || item.record.createdAt >= since)
      .sort((a, b) => b.record.createdAt.localeCompare(a.record.createdAt));
  }
  async insert(record: ConnectedInvestigation) {
    const revision = JSON.stringify(record);
    this.records.set(record.id, revision);
    return (await this.get(record.id))!;
  }
  async replace(previous: StoredInvestigation, record: ConnectedInvestigation) {
    if (this.records.get(record.id) !== previous.revision) return null;
    this.records.set(record.id, JSON.stringify(record));
    return this.get(record.id);
  }
}

const date = "2026-12-05T12:00:00.000Z";
const citedResearch = (): InvestigationResearch => ({
  provider: "Olostep",
  answerId: "answer-test",
  query: "Reference payment identity research",
  hypothesis: "Retrying an uncertain payment can record a second charge.",
  recommendation: "Preserve an unambiguous operation identity across attempts.",
  caveat:
    "Documentation is supporting context; replay checks decide acceptance.",
  sources: [
    {
      url: "https://docs.stripe.com/api/idempotent_requests",
      title: "Stripe documentation",
      retrievedAt: date,
    },
  ],
  retrievedAt: date,
  kind: "external-context",
});
const setup = (
  options: {
    research?: () => Promise<InvestigationResearch>;
    trigger?: () => Promise<void>;
  } = {},
) => {
  const store = new MemoryStore();
  let clock = new Date(date);
  const research = vi.fn(options.research ?? (async () => citedResearch()));
  const trigger = vi.fn(options.trigger ?? (async () => {}));
  const service = createInvestigationService({
    store,
    research,
    trigger,
    now: () => clock,
    id: randomUUID,
  });
  return {
    store,
    service,
    research,
    trigger,
    setClock: (next: string) => {
      clock = new Date(next);
    },
  };
};

describe("Connected investigation execution", () => {
  it.each(["payments", "cache"] as const)(
    "runs the actual %s kernel through the retained failure and all 32 stronger conditions",
    async (scenario) => {
      const { service, research } = setup();
      const created = await service.create(scenario, 1842);
      let record = created.investigation;
      for (const stage of CONNECTED_STEPS)
        record = await service.advance(created.id, stage);
      expect(record.status).toBe("completed");
      expect(record.incident?.passed).toBe(false);
      expect(record.candidate?.passed).toBe(true);
      expect(
        record.candidateCampaign?.cells.filter((cell) => !cell.result.passed),
      ).toHaveLength(8);
      expect(record.witness?.reducedCount).toBe(2);
      expect(record.witness?.before.passed).toBe(false);
      expect(record.witness?.after.passed).toBe(true);
      expect(record.strengthenedCampaign?.completed).toBe(32);
      expect(
        record.strengthenedCampaign?.cells.every((cell) => cell.result.passed),
      ).toBe(true);
      expect(record.candidateExploration?.completed).toBe(24);
      expect(record.strengthenedExploration?.completed).toBe(24);
      expect(
        record.strengthenedExploration?.branches.every(
          (branch) => branch.result.passed,
        ),
      ).toBe(true);
      expect(
        record.candidateExploration?.branches.every(
          (branch) => !("trace" in branch.result),
        ),
      ).toBe(true);
      expect(record.incident?.trace).toBeUndefined();
      expect(JSON.stringify(record).length).toBeLessThan(1_500_000);
      expect((await service.get(created.id)).status).toBe("completed");
      expect(research).toHaveBeenCalledTimes(1);
    },
  );

  it("rejects out-of-order callbacks and does not rerun a completed research step", async () => {
    const { service, research } = setup();
    const { id } = await service.create("payments", 1842);
    await expect(service.advance(id, "research")).rejects.toMatchObject({
      code: "STAGE_OUT_OF_ORDER",
    });
    expect(research).not.toHaveBeenCalled();
    await service.advance(id, "reproduce");
    await service.advance(id, "research");
    const before = await service.get(id);
    const retry = await service.advance(id, "research");
    expect(retry).toEqual(before);
    expect(research).toHaveBeenCalledTimes(1);
  });

  it("reuses an existing request before starting another workflow", async () => {
    const { service, trigger, store } = setup();
    const first = await service.create("payments", 1842);
    const repeat = await service.create("payments", 1842);
    expect(repeat.id).toBe(first.id);
    expect(repeat.reused).toBe(true);
    expect(trigger).toHaveBeenCalledTimes(1);
    expect(store.records.size).toBe(1);
  });

  it("reserves at most eight new requests daily before any research can be billed", async () => {
    const { service, research, trigger } = setup();
    for (let index = 0; index < 8; index++)
      await service.create("payments", index);
    await expect(service.create("payments", 20)).rejects.toMatchObject({
      status: 429,
      code: "DAILY_LIMIT",
    });
    expect(trigger).toHaveBeenCalledTimes(8);
    expect(research).not.toHaveBeenCalled();
  });

  it("caches general external context for a second same-day incident without reusing its execution evidence", async () => {
    const { service, research } = setup();
    const first = await service.create("payments", 1842);
    await service.advance(first.id, "reproduce");
    await service.advance(first.id, "research");
    const second = await service.create("payments", 1984);
    await service.advance(second.id, "reproduce");
    const result = await service.advance(second.id, "research");
    expect(result.research?.cachedFrom).toBe(first.id);
    expect(result.incident?.seed).toBe(1984);
    expect(result.candidateCampaign).toBeUndefined();
    expect(research).toHaveBeenCalledTimes(1);
  });

  it("claims a persistent lease before research and rejects concurrent retries", async () => {
    let resolve!: (value: InvestigationResearch) => void;
    const pending = new Promise<InvestigationResearch>((done) => {
      resolve = done;
    });
    const { service, research } = setup({ research: () => pending });
    const { id } = await service.create("payments", 1842);
    await service.advance(id, "reproduce");
    const first = service.advance(id, "research");
    await vi.waitFor(() => expect(research).toHaveBeenCalledTimes(1));
    await expect(service.advance(id, "research")).rejects.toMatchObject({
      code: "STAGE_IN_PROGRESS",
    });
    resolve(citedResearch());
    await first;
    expect(research).toHaveBeenCalledTimes(1);
  });

  it("does not accept late research or resume verification after cancellation", async () => {
    let resolve!: (value: InvestigationResearch) => void;
    const pending = new Promise<InvestigationResearch>((done) => {
      resolve = done;
    });
    const { service, research } = setup({ research: () => pending });
    const { id } = await service.create("payments", 1842);
    await service.advance(id, "reproduce");
    const first = service.advance(id, "research");
    await vi.waitFor(() => expect(research).toHaveBeenCalledTimes(1));
    expect((await service.cancel(id)).status).toBe("cancelled");
    resolve(citedResearch());
    await expect(first).rejects.toMatchObject({ code: "STAGE_CHANGED" });
    expect((await service.get(id)).status).toBe("cancelled");
    expect((await service.get(id)).research).toBeUndefined();
    await expect(service.advance(id, "challenge")).rejects.toMatchObject({
      code: "INVESTIGATION_TERMINAL",
    });
  });

  it("marks ambiguous provider failure terminal and never retries it automatically", async () => {
    const { service, research } = setup({
      research: async () => {
        throw new ConnectedError(
          502,
          "RESEARCH_UNAVAILABLE",
          "No research result was accepted.",
        );
      },
    });
    const { id } = await service.create("payments", 1842);
    await service.advance(id, "reproduce");
    await expect(service.advance(id, "research")).rejects.toMatchObject({
      code: "RESEARCH_UNAVAILABLE",
    });
    expect((await service.get(id)).status).toBe("failed");
    await expect(service.advance(id, "research")).rejects.toMatchObject({
      code: "INVESTIGATION_TERMINAL",
    });
    expect(research).toHaveBeenCalledTimes(1);
  });

  it("expires an abandoned queued workflow into an explicit failure without starting new work", async () => {
    const { service, trigger, research, setClock } = setup();
    const { id } = await service.create("payments", 1842);
    setClock("2026-12-05T12:11:00.000Z");
    expect((await service.get(id)).status).toBe("failed");
    await expect(service.advance(id, "reproduce")).rejects.toMatchObject({
      code: "INVESTIGATION_TERMINAL",
    });
    expect(trigger).toHaveBeenCalledTimes(1);
    expect(research).not.toHaveBeenCalled();
  });

  it("cannot reopen a damaged campaign as a completed recovery", async () => {
    const { service, store } = setup();
    const { id } = await service.create("payments", 1842);
    for (const stage of CONNECTED_STEPS) await service.advance(id, stage);
    const stored = (await store.get(id))!;
    stored.record.strengthenedCampaign!.cells[0].result.passed = false;
    await store.replace(stored, stored.record);
    expect((await service.get(id)).status).toBe("failed");
  });

  it("continues and reopens an archived v2 proof without rewriting its history", async () => {
    const { service, store } = setup();
    const { id } = await service.create("payments", 1842);
    const queued = (await store.get(id))!;
    await store.replace(queued, {
      ...queued.record,
      runtimeVersion: "nightshift-replay/2.0.0",
      explorationVersion: undefined,
    });
    for (const stage of CONNECTED_STEPS) await service.advance(id, stage);
    const original = (await store.get(id))!;
    const record = await service.get(id);
    expect(record.status).toBe("completed");
    expect(record.witness?.runtimeVersion).toBe("nightshift-replay/2.0.0");
    expect(record.witness?.before.trace).toBeUndefined();
    expect(record.proofValidation).toMatchObject({
      status: "verified",
      runtimeVersion: "nightshift-replay/2.0.0",
      current: false,
    });
    expect((await store.get(id))!.revision).toBe(original.revision);
  });

  it("preserves an unavailable runtime as an unsupported archived proof", async () => {
    const { service, store } = setup();
    const { id } = await service.create("payments", 1842);
    for (const stage of CONNECTED_STEPS) await service.advance(id, stage);
    const stored = (await store.get(id))!;
    await store.replace(stored, {
      ...stored.record,
      runtimeVersion: "nightshift-replay/unknown",
    });
    const original = (await store.get(id))!;
    const record = await service.get(id);
    expect(record.status).toBe("completed");
    expect(record.proofValidation?.status).toBe("unsupported");
    expect((await service.list())[0].proofValidation?.status).toBe(
      "unsupported",
    );
    expect((await store.get(id))!.revision).toBe(original.revision);
  });

  it("reexecutes business metrics rather than trusting recorded passing flags", async () => {
    const { service, store } = setup();
    const { id } = await service.create("payments", 1842);
    for (const stage of CONNECTED_STEPS) await service.advance(id, stage);
    const stored = (await store.get(id))!;
    stored.record.strengthenedCampaign!.cells[0].result.totalCharges += 1;
    await store.replace(stored, stored.record);
    const original = (await store.get(id))!;
    const record = await service.get(id);
    expect(record.status).toBe("failed");
    expect(record.proofValidation?.status).toBe("invalid");
    expect((await store.get(id))!.revision).toBe(original.revision);
  });

  it("rejects changed execution schedules rather than replaying altered saved inputs", async () => {
    const { service, store } = setup();
    const { id } = await service.create("payments", 1842);
    for (const stage of CONNECTED_STEPS) await service.advance(id, stage);
    const stored = (await store.get(id))!;
    stored.record.strengthenedExploration!.branches[0].suite.execution!.network[0].delayMs += 1;
    await store.replace(stored, stored.record);
    expect((await service.get(id)).proofValidation?.status).toBe("invalid");
  });

  it("does not accept expanded recovery when generated exploration is incomplete", async () => {
    const { service, store } = setup();
    const { id } = await service.create("payments", 1842);
    for (const stage of CONNECTED_STEPS.filter((stage) => stage !== "complete"))
      await service.advance(id, stage);
    const stored = (await store.get(id))!;
    stored.record.strengthenedExploration!.status = "budget-exceeded";
    await store.replace(stored, stored.record);
    await expect(service.advance(id, "complete")).rejects.toMatchObject({
      code: "EXPLORATION_INCOMPLETE",
    });
    const failed = await service.get(id);
    expect(failed.status).toBe("failed");
    expect(failed.strengthenedCampaign?.completed).toBe(32);
    expect(failed.strengthenedExploration?.status).toBe("budget-exceeded");
  });

  it("records a workflow-start failure without producing recovery evidence", async () => {
    const { service, store } = setup({
      trigger: async () => {
        throw new Error("network failure");
      },
    });
    await expect(service.create("payments", 1842)).rejects.toMatchObject({
      code: "WORKFLOW_UNAVAILABLE",
    });
    const record = (await store.list())[0].record;
    expect(record.status).toBe("failed");
    expect(record.verification).toBeUndefined();
  });

  it("does not reuse or publicly list a private server-stage canary as a cloud workflow result", async () => {
    const { store, service, trigger } = setup();
    const privateService = createInvestigationService({
      store,
      orchestration: "server-canary",
      research: async () => citedResearch(),
      trigger: async () => {},
      now: () => new Date(date),
    });
    const canary = await privateService.create("payments", 1842);
    const cloud = await service.create("payments", 1842);
    expect(cloud.id).not.toBe(canary.id);
    expect(cloud.reused).toBe(false);
    expect(cloud.investigation.orchestration).toBe("n8n-cloud");
    expect((await service.list()).map((record) => record.id)).toEqual([
      cloud.id,
    ]);
    expect(trigger).toHaveBeenCalledTimes(1);
  });
});

describe("Connected trust and input boundaries", () => {
  const env = {
    N8N_BASE_URL: "https://unit.app.n8n.cloud",
    N8N_API_KEY: "test-key",
    N8N_DATA_TABLE_ID: "table-test",
    N8N_WEBHOOK_URL: "https://unit.app.n8n.cloud/webhook/nightshift",
    N8N_WEBHOOK_SECRET: "s".repeat(43),
    OLOSTEP_API_KEY: "test-key",
    APP_URL: "https://nightshift.example",
    NIGHTSHIFT_CONNECTED_ENABLED: "true",
  };
  it("keeps rollout disabled unless both configuration and explicit enablement are present", () => {
    expect(connectedReadiness(connectedConfig({}))).toMatchObject({
      configured: false,
      ready: false,
    });
    expect(
      connectedReadiness(
        connectedConfig({ ...env, NIGHTSHIFT_CONNECTED_ENABLED: "false" }),
      ),
    ).toMatchObject({ configured: true, ready: false });
    expect(connectedReadiness(connectedConfig(env)).ready).toBe(true);
    expect(
      connectedReadiness(
        connectedConfig({
          ...env,
          N8N_WEBHOOK_URL: "https://unrelated.example/webhook/key",
        }),
      ).ready,
    ).toBe(false);
  });
  it("does not send an n8n key to an unrelated or credentialed URL", () => {
    expect(
      connectedConfig({
        ...env,
        N8N_BASE_URL: "https://n8n.cloud.unrelated.example",
      }).n8nOrigin,
    ).toBe("");
    expect(
      connectedConfig({
        ...env,
        N8N_BASE_URL: "https://name:password@unit.app.n8n.cloud",
      }).n8nOrigin,
    ).toBe("");
  });
  it("requires the exact internal callback secret and same-origin browser mutations", () => {
    const config = connectedConfig(env);
    const url = "https://nightshift.example/api/investigations";
    expect(() =>
      authorizeInternal(
        new Request(url, {
          headers: { "x-nightshift-secret": env.N8N_WEBHOOK_SECRET },
        }),
        config,
      ),
    ).not.toThrow();
    expect(() =>
      authorizeInternal(
        new Request(url, {
          headers: {
            "x-nightshift-secret": env.N8N_WEBHOOK_SECRET.slice(0, 5),
          },
        }),
        config,
      ),
    ).toThrow();
    expect(() =>
      assertConnectedOrigin(
        new Request(url, { headers: { origin: "https://nightshift.example" } }),
        config,
      ),
    ).not.toThrow();
    expect(() =>
      assertConnectedOrigin(
        new Request(url, { headers: { origin: "https://another.example" } }),
        config,
      ),
    ).toThrow();
    expect(() => assertConnectedOrigin(new Request(url), config)).toThrow();
  });
  it("binds cancellation to a browser ownership capability for the exact run", () => {
    const config = connectedConfig(env),
      id = randomUUID();
    const cookie = investigationOwnerCookie(id, config).split(";")[0];
    const request = new Request(
      "https://nightshift.example/api/investigations",
      { headers: { cookie } },
    );
    expect(() => requireInvestigationOwner(request, id, config)).not.toThrow();
    expect(() =>
      requireInvestigationOwner(request, randomUUID(), config),
    ).toThrow();
  });
  it("rejects arbitrary URLs, extra callback fields and invalid seeds before any provider request", () => {
    expect(() =>
      parseInvestigationInput({
        scenario: "payments",
        seed: 1842,
        url: "https://another.example",
      }),
    ).toThrow();
    expect(() =>
      parseInvestigationInput({ scenario: "payments", seed: -1 }),
    ).toThrow();
    expect(() =>
      parseInvestigationInput({ scenario: "payments", seed: 1.5 }),
    ).toThrow();
    expect(() =>
      parseCallback({ runId: randomUUID(), policy: "arbitrary" }),
    ).toThrow();
    expect(() => parseStep("execute-code")).toThrow();
  });
  it("bounds JSON request bodies and rejects malformed input", async () => {
    const url = "https://nightshift.example/api/investigations";
    await expect(
      boundedJson(
        new Request(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{",
        }),
      ),
    ).rejects.toMatchObject({ code: "INVALID_INPUT" });
    await expect(
      boundedJson(
        new Request(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: "x".repeat(3000) }),
        }),
      ),
    ).rejects.toMatchObject({ status: 413 });
  });

  it("does not return malformed nested storage arrays to the browser", async () => {
    const { service } = setup();
    const { investigation } = await service.create("payments", 1842);
    const broken = { ...investigation, candidateCampaign: { cells: null } };
    const fetcher = vi.fn(async () =>
      Response.json({
        data: [{ runId: investigation.id, payload: JSON.stringify(broken) }],
      }),
    ) as unknown as typeof fetch;
    const store = new N8nInvestigationStore(connectedConfig(env), fetcher);
    expect(await store.get(investigation.id)).toBeNull();
  });

  it("does not return malformed generated exploration from storage", async () => {
    const { service } = setup();
    const { investigation } = await service.create("payments", 1842);
    const broken = {
      ...investigation,
      candidateExploration: { branches: null },
    };
    const fetcher = vi.fn(async () =>
      Response.json({
        data: [{ runId: investigation.id, payload: JSON.stringify(broken) }],
      }),
    ) as unknown as typeof fetch;
    const store = new N8nInvestigationStore(connectedConfig(env), fetcher);
    expect(await store.get(investigation.id)).toBeNull();
  });

  it.each(["payments", "cache"] as const)(
    "reopens a complete %s generated proof through the real Data Table decoder",
    async (scenario) => {
      const { service } = setup();
      const { id } = await service.create(scenario, 1842);
      let record = await service.get(id);
      for (const stage of CONNECTED_STEPS)
        record = await service.advance(id, stage);
      const fetcher = vi.fn(async () =>
        Response.json({
          data: [{ runId: id, payload: JSON.stringify(record) }],
        }),
      ) as unknown as typeof fetch;
      const store = new N8nInvestigationStore(connectedConfig(env), fetcher);
      const reopened = await store.get(id);
      expect(reopened?.record.strengthenedExploration?.completed).toBe(24);
      expect(reopened?.record.witness?.suite).toEqual(record.witness?.suite);
      expect(reopened?.revision.length).toBeLessThan(1_500_000);
    },
  );

  it("refuses a payload too large to reopen before calling the persistence provider", async () => {
    const { service } = setup();
    const { investigation } = await service.create("payments", 1842);
    const fetcher = vi.fn() as unknown as typeof fetch;
    const store = new N8nInvestigationStore(connectedConfig(env), fetcher);
    await expect(
      store.insert({ ...investigation, error: "x".repeat(1_500_000) }),
    ).rejects.toMatchObject({ code: "RECORD_TOO_LARGE" });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("uses the complete prior payload in the persistent compare-and-swap filter", async () => {
    const { service } = setup();
    const { investigation } = await service.create("payments", 1842);
    const previous = {
      record: investigation,
      revision: JSON.stringify(investigation),
    };
    const cancelled = { ...investigation, status: "cancelled" };
    let updateBody: Record<string, unknown> | undefined;
    const fetcher = vi.fn(async (_url: unknown, init?: RequestInit) => {
      if (init?.method === "PATCH") {
        updateBody = JSON.parse(String(init.body));
        return Response.json({ data: [] });
      }
      return Response.json({
        data: [{ runId: investigation.id, payload: JSON.stringify(cancelled) }],
      });
    }) as unknown as typeof fetch;
    const store = new N8nInvestigationStore(connectedConfig(env), fetcher);
    expect(
      await store.replace(previous, { ...investigation, stage: "research" }),
    ).toBeNull();
    expect(updateBody).toMatchObject({
      filter: {
        type: "and",
        filters: [
          { columnName: "runId", condition: "eq", value: investigation.id },
          { columnName: "payload", condition: "eq", value: previous.revision },
        ],
      },
    });
  });

  it("queries n8n with a compatible UTC date and newest-first IDs, then enforces the exact payload cutoff", async () => {
    const { service } = setup();
    const { investigation } = await service.create("payments", 1842);
    const older = {
      ...investigation,
      id: randomUUID(),
      createdAt: "2026-12-05T11:59:59.999Z",
      updatedAt: "2026-12-05T11:59:59.999Z",
    };
    let queried: URL | undefined;
    const fetcher = vi.fn(async (url: unknown) => {
      queried = new URL(String(url));
      return Response.json({
        data: [
          {
            id: 2,
            runId: investigation.id,
            payload: JSON.stringify(investigation),
          },
          { id: 1, runId: older.id, payload: JSON.stringify(older) },
        ],
      });
    }) as unknown as typeof fetch;
    const store = new N8nInvestigationStore(connectedConfig(env), fetcher);
    expect((await store.list(date)).map((item) => item.record.id)).toEqual([
      investigation.id,
    ]);
    expect(queried?.searchParams.get("sortBy")).toBe("id:desc");
    expect(JSON.parse(queried!.searchParams.get("filter")!)).toEqual({
      type: "and",
      filters: [
        { columnName: "createdAt", condition: "gte", value: "2026-12-05" },
      ],
    });
  });
});

describe("Olostep research acceptance", () => {
  it("accepts cited official context without treating it as ledger evidence", async () => {
    const fetcher = vi.fn(async () =>
      Response.json({
        id: "answer-1",
        result: {
          json_content: JSON.stringify({
            hypothesis:
              "A missing acknowledgement leaves the operation uncertain.",
            recommendation: "Keep a stable operation identity.",
            caveat: "External context only.",
          }),
          sources: [
            "https://docs.stripe.com/api/idempotent_requests",
            "https://unrelated.example/article",
          ],
        },
      }),
    ) as unknown as typeof fetch;
    const research = await fetchIncidentResearch(
      "payments",
      "secret-test",
      fetcher,
      () => new Date(date),
    );
    expect(research.kind).toBe("external-context");
    expect(research.sources).toHaveLength(1);
    expect(research.sources[0].retrievedAt).toBe(date);
    expect(research.caveat).toContain("ledger and replay checks");
    expect(research).not.toHaveProperty("passed");
  });
  it("rejects unsupported facts and unofficial or credentialed source URLs", async () => {
    expect(
      officialResearchSources(
        [
          "javascript:alert(1)",
          "https://docs.stripe.com.unrelated.example/",
          "https://name:password@docs.stripe.com/api",
        ],
        date,
      ),
    ).toEqual([]);
    const fetcher = vi.fn(async () =>
      Response.json({
        id: "answer-1",
        result: {
          json_content: JSON.stringify({
            hypothesis: "NOT_FOUND",
            recommendation: "NOT_FOUND",
          }),
          sources: ["https://unrelated.example/article"],
        },
      }),
    ) as unknown as typeof fetch;
    await expect(
      fetchIncidentResearch("payments", "secret-test", fetcher),
    ).rejects.toMatchObject({ code: "RESEARCH_UNGROUNDED" });
  });
  it("does not accept or retry an API authentication failure", async () => {
    const fetcher = vi.fn(async () =>
      Response.json({ message: "private upstream response" }, { status: 401 }),
    ) as unknown as typeof fetch;
    await expect(
      fetchIncidentResearch("payments", "secret-test", fetcher),
    ).rejects.toMatchObject({ code: "RESEARCH_UNAVAILABLE" });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("rejects unwanted public narrative without spending credits on a retry", async () => {
    const fetcher = vi.fn(async () =>
      Response.json({
        id: "answer-1",
        result: {
          json_content: JSON.stringify({
            hypothesis: "This demo has a missing acknowledgement.",
            recommendation: "Keep a stable operation identity.",
            caveat: "External context only.",
          }),
          sources: ["https://docs.stripe.com/api/idempotent_requests"],
        },
      }),
    ) as unknown as typeof fetch;
    await expect(
      fetchIncidentResearch("payments", "secret-test", fetcher),
    ).rejects.toMatchObject({ code: "RESEARCH_RESPONSE_INVALID" });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
