import { canonicalJson } from "./canonical";
import type { AiRepairInput } from "./run-types";
import type { JsonValue } from "./types";

/** Treat declared order transformations as the same example, not fresh coverage. */
function inputIdentity(value: JsonValue, unordered: boolean): string {
  const normalize = (item: JsonValue): JsonValue => {
    if (Array.isArray(item)) {
      const values = item.map(normalize);
      return unordered
        ? values.sort((a, b) =>
            canonicalJson(a).localeCompare(canonicalJson(b)),
          )
        : values;
    }
    if (item && typeof item === "object")
      return Object.fromEntries(
        Object.entries(item).map(([key, child]) => [key, normalize(child)]),
      );
    return item;
  };
  return canonicalJson(normalize(value));
}

export function assertValidationExamples(input: AiRepairInput): void {
  if (input.contractId !== "custom-json") return;
  const examples = input.validationExamples;
  if (
    !examples?.length ||
    examples.length > 8 ||
    examples.some((e) => e.expected === undefined)
  )
    throw new Error(
      "Custom handlers need 1–8 held-out validation examples with expected outputs.",
    );
  const unordered = input.relations?.includes("order-independent") ?? false;
  const seen = new Set(
    (input.examples ?? []).map((e) => inputIdentity(e.input, unordered)),
  );
  for (const example of examples) {
    const key = inputIdentity(example.input, unordered);
    if (seen.has(key))
      throw new Error(
        "Validation inputs must differ from diagnostic examples and each other, beyond declared ordering changes.",
      );
    seen.add(key);
  }
}
