import { randomUUID } from "node:crypto";
import type { SandboxVerification } from "@/lib/paradox/isolation-types";
import { ISOLATION_LEASE_MS, ISOLATION_LIMITS, IsolationError } from "./config";

export interface IsolationQuotaState {
  version: 1;
  day: string;
  used: number;
  active?: { id: string; key: string; expiresAt: string };
  results: {
    key: string;
    at: string;
    verification?: SandboxVerification;
    error?: string;
  }[];
}
export interface QuotaSnapshot {
  state: IsolationQuotaState;
  revision: string;
}
export interface IsolationQuotaStore {
  read(): Promise<QuotaSnapshot>;
  replace(
    previous: QuotaSnapshot,
    state: IsolationQuotaState,
  ): Promise<boolean>;
}
export type IsolationReservation =
  | { reused: true; verification: SandboxVerification }
  | { reused: false; id: string; key: string };

export function initialQuotaState(now = new Date()): IsolationQuotaState {
  return {
    version: 1,
    day: now.toISOString().slice(0, 10),
    used: 0,
    results: [],
  };
}

export class IsolationQuota {
  constructor(
    private readonly store: IsolationQuotaStore,
    private readonly now = () => new Date(),
    private readonly id = randomUUID,
  ) {}

  async summary() {
    const { state } = await this.store.read();
    const now = this.now();
    return {
      remaining:
        state.day === now.toISOString().slice(0, 10)
          ? Math.max(0, ISOLATION_LIMITS.daily - state.used)
          : ISOLATION_LIMITS.daily,
      active: Boolean(
        state.active && Date.parse(state.active.expiresAt) > now.getTime(),
      ),
    };
  }

  async reserve(key: string): Promise<IsolationReservation> {
    if (!/^[a-f0-9]{64}$/.test(key))
      throw new IsolationError(
        400,
        "INVALID_CONFIGURATION",
        "The execution configuration is not valid.",
      );
    for (let attempt = 0; attempt < 4; attempt++) {
      const snapshot = await this.store.read();
      const now = this.now();
      const cached = snapshot.state.results.find(
        (result) => result.key === key,
      );
      if (cached?.verification)
        return { reused: true, verification: cached.verification };
      if (
        cached?.error &&
        cached.at.slice(0, 10) === now.toISOString().slice(0, 10)
      )
        throw new IsolationError(
          502,
          "ISOLATION_PREVIOUSLY_FAILED",
          cached.error,
        );
      if (
        snapshot.state.active &&
        Date.parse(snapshot.state.active.expiresAt) > now.getTime()
      )
        throw new IsolationError(
          409,
          "ISOLATION_BUSY",
          "Another isolated execution is running. Its saved result will be reusable when complete.",
        );
      const day = now.toISOString().slice(0, 10);
      const used = snapshot.state.day === day ? snapshot.state.used : 0;
      if (used >= ISOLATION_LIMITS.daily)
        throw new IsolationError(
          429,
          "ISOLATION_DAILY_LIMIT",
          "Today's two isolated executions have been used. Saved results remain available.",
        );
      const id = this.id();
      const next: IsolationQuotaState = {
        version: 1,
        day,
        used: used + 1,
        active: {
          id,
          key,
          expiresAt: new Date(now.getTime() + ISOLATION_LEASE_MS).toISOString(),
        },
        results: snapshot.state.results.slice(-8),
      };
      if (await this.store.replace(snapshot, next))
        return { reused: false, id, key };
    }
    throw new IsolationError(
      409,
      "ISOLATION_CONFLICT",
      "An isolated execution reservation changed. Try again after the current request finishes.",
    );
  }

  async finish(
    reservation: Extract<IsolationReservation, { reused: false }>,
    outcome: { verification: SandboxVerification } | { error: string },
  ) {
    for (let attempt = 0; attempt < 4; attempt++) {
      const snapshot = await this.store.read();
      if (
        snapshot.state.active?.id !== reservation.id ||
        snapshot.state.active.key !== reservation.key
      )
        throw new IsolationError(
          409,
          "ISOLATION_LEASE_CHANGED",
          "The isolated result could not be attached to its original reservation.",
        );
      const { active: _active, ...state } = snapshot.state;
      const next: IsolationQuotaState = {
        ...state,
        results: [
          ...state.results.filter((item) => item.key !== reservation.key),
          { key: reservation.key, at: this.now().toISOString(), ...outcome },
        ].slice(-8),
      };
      if (await this.store.replace(snapshot, next)) return;
    }
    throw new IsolationError(
      409,
      "ISOLATION_CONFLICT",
      "The isolated result could not be retained. Its original reservation remains bounded by expiry.",
    );
  }
}
