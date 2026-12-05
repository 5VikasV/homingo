export type ServiceId =
  "payments" | "orders" | "inventory" | "accounting" | "refunds";

export interface ServicePolicy {
  atomicInventory: boolean;
  deduplicateFulfillment: boolean;
  idempotentAccounting: boolean;
  refundOnce: boolean;
}

export interface BusinessViolation {
  id: string;
  label: string;
  detail: string;
  service: ServiceId;
  recordIds: string[];
  eventIds: string[];
  transactionIds: string[];
  cycle?: string[];
}

export interface HistoryOperation {
  kind: "read" | "write" | "append";
  key: string;
  value: unknown;
  version?: number;
  expectedVersion?: number;
  previousVersion?: number;
  observedWriter?: string;
}

export interface HistoryTransaction {
  id: string;
  service: ServiceId;
  process: string;
  invokedAt: number;
  completedAt: number;
  httpStatus: number;
  operations: HistoryOperation[];
}

export interface CommerceEvent {
  id: string;
  index: number;
  atMs: number;
  service: ServiceId;
  operation: string;
  recordIds: string[];
  causedBy: string[];
  request: Record<string, unknown>;
  response: { status: number; body: Record<string, unknown> };
  changes: { table: string; key: string; before: unknown; after: unknown }[];
}

export interface CommerceRecord {
  id: string;
  operationId: string;
  tenant: string;
  currency: string;
  amount: number;
  chargeId?: string;
  sourceEventId?: string;
}

export interface CommerceState {
  payments: CommerceRecord[];
  orders: (CommerceRecord & {
    fulfillments: number;
    status?: string;
    version?: number;
  })[];
  inventory: {
    initial: number;
    available: number;
    version: number;
    reservations: CommerceRecord[];
  };
  accounting: (CommerceRecord & {
    kind: "capture" | "refund";
    sourceId: string;
  })[];
  refunds: (CommerceRecord & { reason: string })[];
}

export interface ServiceNode {
  id: ServiceId;
  label: string;
  status: "passed" | "violated" | "idle";
  recordIds: string[];
  eventIds: string[];
  violationIds: string[];
}

export interface ServiceEdge {
  id: string;
  from: ServiceId;
  to: ServiceId;
  causeEventId: string;
  effectEventId: string;
  label: string;
  recordIds: string[];
}

export interface CurrencyImpact {
  currency: string;
  capturedMinor: number;
  refundedMinor: number;
  postedMinor: number;
  duplicateChargeMinor: number;
  unbackedFulfillmentMinor: number;
  accountingMismatchMinor: number;
  overRefundMinor: number;
  priceMismatchMinor: number;
  atRiskMinor: number;
}

export interface CommerceSummary {
  modelVersion: string;
  scope: "simulated-services";
  passed: boolean;
  complete: boolean;
  violations: BusinessViolation[];
  impact: CurrencyImpact[];
  services: ServiceNode[];
  edges: ServiceEdge[];
  recordCount: number;
  transactionCount: number;
}

export interface CommerceRun extends CommerceSummary {
  input: {
    scenario: "payments" | "cache";
    expected: CommerceRecord[];
    initialStock: number;
  };
  policy: ServicePolicy;
  state: CommerceState;
  events: CommerceEvent[];
  history: HistoryTransaction[];
}
