export interface PaymentCase {
  id: string;
  tenant: string;
  orderId: string;
  amount: number;
  currency: string;
  fault: "none" | "slow_ack" | "lost_ack";
  concurrentGroup?: string;
  replay?: boolean;
}

export interface CacheCase {
  id: string;
  tenant: string;
  currency: string;
  productId: string;
  version: number;
  expectedAmount: number;
  warm: boolean;
}

/** A deterministic generator. Seeds choose data; they never choose test verdicts. */
export function randomFromSeed(seed: number): () => number {
  let value = seed >>> 0;
  return () => {
    value += 0x6d2b79f5;
    let mixed = Math.imul(value ^ (value >>> 15), 1 | value);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

export function generatePaymentCases(
  seed: number,
  holdout = false,
): PaymentCase[] {
  const random = randomFromSeed(seed ^ (holdout ? 0x7ea1 : 0));
  const cases: PaymentCase[] = [];
  const base = 1000 + Math.floor(random() * 8000);
  const count = holdout ? 12 : 24;
  for (let block = 0; cases.length < count; block++) {
    const offset = block * 5;
    const amount = 2500 + Math.floor(random() * 17500);
    const tenantA = block % 2 ? "orbit" : "atlas";
    const tenantB = tenantA === "atlas" ? "orbit" : "atlas";
    const make = (
      position: number,
      tenant: string,
      order: number,
      cost: number,
      fault: PaymentCase["fault"],
      extra: Partial<PaymentCase> = {},
    ): PaymentCase => ({
      id: `req-${seed.toString(36)}-${block * 8 + position + 1}`,
      tenant,
      orderId: `ORD-${base + offset + order}`,
      amount: cost,
      currency: "INR",
      fault,
      ...extra,
    });
    cases.push(
      make(0, tenantA, 0, amount, "none"),
      make(1, tenantA, 1, amount + 450, "slow_ack"),
      make(2, tenantA, 2, amount + 900, "lost_ack"),
      make(3, tenantA, 2, amount + 900, "lost_ack", { replay: true }),
      // Same order identifier under a different tenant must remain a different payment.
      make(4, tenantB, 0, amount + 1750, "none"),
      make(5, tenantB, 3, amount + 2250, "lost_ack"),
      make(6, tenantA, 4, amount + 3000, "lost_ack", {
        concurrentGroup: `parallel-${block}`,
      }),
      make(7, tenantA, 4, amount + 3000, "lost_ack", {
        concurrentGroup: `parallel-${block}`,
      }),
    );
  }
  return cases.slice(0, count);
}

export function generateCacheCases(seed: number, holdout = false): CacheCase[] {
  const random = randomFromSeed(seed ^ (holdout ? 0x51ade : 0));
  const cases: CacheCase[] = [];
  const base = 100 + Math.floor(random() * 800);
  const count = holdout ? 12 : 24;
  for (let block = 0; cases.length < count; block++) {
    const first = (seed + block) % 2 ? "orbit" : "atlas";
    const second = first === "atlas" ? "orbit" : "atlas";
    const price = 2500 + Math.floor(random() * 15000);
    const productId = `SKU-${base + block}`;
    const version = 2 + block;
    const rows = [
      { tenant: first, currency: "USD", expectedAmount: price },
      { tenant: second, currency: "USD", expectedAmount: price + 750 },
      { tenant: second, currency: "EUR", expectedAmount: price + 1350 },
      {
        tenant: first,
        currency: "USD",
        expectedAmount: price + 250,
        version: version + 1,
      },
    ];
    for (const [index, row] of rows.entries()) {
      cases.push({
        id: `cat-${seed.toString(36)}-${cases.length + 1}`,
        productId,
        version,
        warm: index === 0,
        ...row,
      });
    }
  }
  return cases.slice(0, count);
}
