import {
  AiRunStore,
  descriptor,
  type AiAction,
  type StepDescriptor,
  type StoredAiRun,
} from "../../src/server/ai-repair/store";
import type { AiModelAttempt } from "../../src/lib/ai-repair/run-types";

/** Test persistence adapter; the production service, source runner and oracle remain unchanged. */
export class ServiceTestStore extends AiRunStore {
  current: StoredAiRun;
  operations = new Map<string, StepDescriptor>();
  modelAttempts: AiModelAttempt[] = [];
  constructor(record: StoredAiRun) {
    super();
    this.current = structuredClone(record);
  }
  override async read() {
    return structuredClone(this.current);
  }
  override async claim(_id: string, action: AiAction, revision: number) {
    const old = this.operations.get(`${revision}:${action}`);
    if (old) return { cached: old };
    if (
      revision !== this.current.revision ||
      action !== this.current.private.nextAction
    )
      throw new Error("Stale service action");
    return {
      record: structuredClone(this.current),
      lease: `lease-${revision}`,
    };
  }
  override async complete(
    record: StoredAiRun,
    _lease: string,
    action: AiAction,
  ) {
    const prior = record.revision++;
    this.current = structuredClone(record);
    const next = descriptor(record);
    this.operations.set(`${prior}:${action}`, next);
    return next;
  }
  override async rememberSandbox(_id: string, sandboxId: string) {
    this.current.private.sandboxId = sandboxId;
    return true;
  }
  override async attempts() {
    return structuredClone(this.modelAttempts);
  }
  override async terminate(
    _id: string,
    status: "cancelled" | "failed",
    message: string,
  ) {
    this.current.run.status = status;
    this.current.run.error = message;
    this.current.private.nextAction = "done";
    return structuredClone(this.current);
  }
}
