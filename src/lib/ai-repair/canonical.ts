/**
 * JSON corpus identity must survive PostgreSQL JSONB's object-key reordering.
 * Keep this function self-contained: Passports embed it for offline replay.
 */
export function canonicalJson(value: unknown): string {
  if (value === null) return "null";
  if (typeof value === "string" || typeof value === "boolean")
    return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isFinite(value))
      throw new TypeError("Canonical JSON requires finite numbers.");
    return JSON.stringify(value);
  }
  if (Array.isArray(value))
    return (
      "[" +
      Array.from(value, (item) =>
        item === undefined ? "null" : canonicalJson(item),
      ).join(",") +
      "]"
    );
  if (typeof value === "object") {
    if (
      Object.getPrototypeOf(value) !== Object.prototype &&
      Object.getPrototypeOf(value) !== null
    )
      throw new TypeError("Canonical JSON requires plain JSON objects.");
    const object = value as Record<string, unknown>;
    return (
      "{" +
      Object.keys(object)
        .sort()
        .filter((key) => object[key] !== undefined)
        .map((key) => JSON.stringify(key) + ":" + canonicalJson(object[key]))
        .join(",") +
      "}"
    );
  }
  throw new TypeError("Canonical JSON requires JSON values.");
}
