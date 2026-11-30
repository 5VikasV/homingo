import { ApiError } from "./config";

/**
 * An intentionally small source language: literal operational settings and a
 * pure identity expression. The model repairs real JavaScript, but cannot add
 * statements, capability access, calls other than the documented encoders,
 * loops, getters, or mutation to the module.
 */
export function assertPurePolicyModule(
  source: string,
  scenario: "payments" | "cache",
) {
  const invalid = () => {
    throw new ApiError(
      400,
      "Candidate must be a literal policy and a pure identity function using the documented interface.",
      "INVALID_PATCH",
    );
  };
  if (source.length > 8_000 || source.length < 30) invalid();
  const clean = source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/[^\r\n]*/g, "")
    .trim();
  const symbol = scenario === "payments" ? "paymentKey" : "cacheKey";
  const declaration = new RegExp(
    `^export\\s+const\\s+policy\\s*=\\s*\\{([^{}]*)\\}\\s*;\\s*export\\s+function\\s+${symbol}\\s*\\(\\s*\\{([^{}]*)\\}\\s*\\)\\s*\\{\\s*return\\s+([\\s\\S]*?)\\s*;\\s*\\}\\s*$`,
  );
  const match = declaration.exec(clean);
  if (!match) return invalid();
  const settings = new Map<string, string>();
  for (const entry of match[1]
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean)) {
    const field =
      /^(maxAttempts|timeoutMs|cacheEnabled|namespace)\s*:\s*([^,]+)$/.exec(
        entry,
      );
    if (!field || settings.has(field[1])) return invalid();
    settings.set(field[1], field[2].trim());
  }
  if (settings.size !== 4) invalid();
  if (!/^[1-5]$/.test(settings.get("maxAttempts") || "")) invalid();
  const timeout = settings.get("timeoutMs") || "";
  if (
    !/^\d{1,4}$/.test(timeout) ||
    Number(timeout) < 25 ||
    Number(timeout) > 600
  )
    invalid();
  if (!/^(true|false)$/.test(settings.get("cacheEnabled") || "")) invalid();
  if (
    !/^(?:"[a-zA-Z0-9_.:-]{1,40}"|'[a-zA-Z0-9_.:-]{1,40}')$/.test(
      settings.get("namespace") || "",
    )
  )
    invalid();
  const names =
    scenario === "payments"
      ? ["tenant", "orderId", "attempt"]
      : ["tenant", "currency", "productId", "version"];
  const params = match[2]
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  if (
    params.length !== names.length ||
    new Set(params).size !== names.length ||
    params.some((value) => !names.includes(value))
  )
    invalid();
  const identifier = `(?:${names.join("|")})`;
  const items = `${identifier}(?:\\s*,\\s*${identifier})*`;
  const literal = `(?:"[a-zA-Z0-9_:| .-]{0,60}"|'[a-zA-Z0-9_:| .-]{0,60}')`;
  const atom = `(?:${identifier}|${literal}|\\d+)`;
  const expression = match[3].trim();
  if (
    new RegExp(`^JSON\\.stringify\\(\\s*\\[\\s*${items}\\s*\\]\\s*\\)$`).test(
      expression,
    )
  )
    return;
  if (
    new RegExp(`^\\[\\s*${items}\\s*\\]\\.join\\(\\s*${literal}\\s*\\)$`).test(
      expression,
    )
  )
    return;
  if (new RegExp(`^${atom}(?:\\s*\\+\\s*${atom})*$`).test(expression)) return;
  if (expression.startsWith("`") && expression.endsWith("`")) {
    const content = expression.slice(1, -1);
    const remaining = content.replace(
      new RegExp(`\\$\\{\\s*${identifier}\\s*\\}`, "g"),
      "",
    );
    if (!/[$`\\{}]/.test(remaining)) return;
  }
  invalid();
}
