import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { canonicalJson } from "../src/lib/ai-repair/canonical";
import { fixtureHash } from "../src/server/ai-repair/executor";
import type { RepairFixture } from "../src/lib/ai-repair/types";

describe("persistence-stable corpus identity", () => {
  it("recursively sorts object keys without changing primitive values or array order", () => {
    const first = {
      zebra: [
        { second: false, first: null },
        { b: 2.5, a: "é / 🚦" },
      ],
      alpha: 'quote: " slash: \\ newline: \n tab: \t',
    };
    const reordered = {
      alpha: 'quote: " slash: \\ newline: \n tab: \t',
      zebra: [
        { first: null, second: false },
        { a: "é / 🚦", b: 2.5 },
      ],
    };
    expect(JSON.stringify(first)).not.toBe(JSON.stringify(reordered));
    expect(canonicalJson(first)).toBe(canonicalJson(reordered));
    expect(JSON.parse(canonicalJson(first))).toEqual(first);
    expect(canonicalJson(first)).toBe(
      '{"alpha":"quote: \\" slash: \\\\ newline: \\n tab: \\t","zebra":[{"first":null,"second":false},{"a":"é / 🚦","b":2.5}]}',
    );
    expect(canonicalJson({ z: 1, a: undefined })).toBe('{"z":1}');
    expect(canonicalJson({ z: 1, a: undefined })).toBe(
      canonicalJson(JSON.parse(JSON.stringify({ a: undefined, z: 1 }))),
    );
    expect(
      canonicalJson(Object.assign(Object.create(null), { b: 2, a: 1 })),
    ).toBe('{"a":1,"b":2}');
  });

  it.each([null, true, false, 0, -0, 12.75, 1e-7, 'é 🚦 " \\ \n'])(
    "serializes expected primitive %j with JSON semantics",
    (expected) => {
      const fixtures: RepairFixture[] = [
        { id: "primitive", expected, input: { z: 1, a: [2, 3] } },
      ];
      const persisted: RepairFixture[] = [
        { input: { a: [2, 3], z: 1 }, expected, id: "primitive" },
      ];
      expect(fixtureHash(fixtures)).toBe(fixtureHash(persisted));
      expect(canonicalJson(expected)).toBe(JSON.stringify(expected));
      expect(fixtureHash(fixtures)).toBe(
        createHash("sha256").update(canonicalJson(fixtures)).digest("hex"),
      );
    },
  );

  it("detects changed values, expected outputs and reordered arrays at every depth", () => {
    const fixtures: RepairFixture[] = [
      { id: "first", input: { items: [1, 2], value: "é" }, expected: true },
      { id: "second", input: null, expected: 4 },
    ];
    const changed = structuredClone(fixtures);
    changed[0].input = { items: [1, 2], value: "e\u0301" };
    expect(fixtureHash(changed)).not.toBe(fixtureHash(fixtures));
    changed[0].input = { items: [2, 1], value: "é" };
    expect(fixtureHash(changed)).not.toBe(fixtureHash(fixtures));
    changed[0] = { ...fixtures[0], expected: false };
    expect(fixtureHash(changed)).not.toBe(fixtureHash(fixtures));
    expect(fixtureHash([...fixtures].reverse())).not.toBe(
      fixtureHash(fixtures),
    );
  });

  it("handles integer-looking and prototype-shaped JSON keys without losing fields", () => {
    const first = JSON.parse(
      '{"10":"ten","2":"two","__proto__":{"b":2,"a":1},"constructor":"value"}',
    );
    const second = JSON.parse(
      '{"constructor":"value","__proto__":{"a":1,"b":2},"2":"two","10":"ten"}',
    );
    expect(canonicalJson(first)).toBe(canonicalJson(second));
    expect(canonicalJson(first)).toContain('"__proto__":{"a":1,"b":2}');
    expect(JSON.parse(canonicalJson(first))).toEqual(first);
    expect(canonicalJson(first).indexOf('"10"')).toBeLessThan(
      canonicalJson(first).indexOf('"2"'),
    );
  });

  it("rejects values that cannot be persisted as ordinary JSON", () => {
    for (const value of [
      NaN,
      Infinity,
      1n,
      () => 1,
      Symbol("value"),
      new Date(),
    ])
      expect(() => canonicalJson(value)).toThrow(TypeError);
  });
});
