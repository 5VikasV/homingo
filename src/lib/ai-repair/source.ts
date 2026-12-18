import { parse } from "acorn";
export const MAX_SOURCE_BYTES = 24 * 1024;
/** The allowlisted module boundary is structural; SES supplies capability isolation. */
export function validateSource(source: string): void {
  if (
    typeof source !== "string" ||
    new TextEncoder().encode(source).length > MAX_SOURCE_BYTES ||
    source.trim().length < 20
  )
    throw new Error(
      "Candidate source must be a single JavaScript module of at most 24 KiB.",
    );
  let tree;
  try {
    tree = parse(source, { ecmaVersion: "latest", sourceType: "module" });
  } catch {
    throw new Error("Candidate source is not valid ECMAScript module syntax.");
  }
  const statement = tree.body[0];
  if (
    tree.body.length !== 1 ||
    statement?.type !== "ExportNamedDeclaration" ||
    statement.declaration?.type !== "FunctionDeclaration" ||
    !statement.declaration.async ||
    statement.declaration.id?.name !== "handle" ||
    statement.declaration.params.length !== 3 ||
    statement.declaration.params.some((param) => param.type !== "Identifier")
  )
    throw new Error(
      "Export exactly async function handle(event, state, api), with no other module declarations.",
    );
  const walk = (node: unknown): void => {
    if (!node || typeof node !== "object") return;
    const value = node as Record<string, unknown>;
    if (
      [
        "ImportDeclaration",
        "ImportExpression",
        "ExportAllDeclaration",
      ].includes(String(value.type))
    )
      throw new Error("Candidate imports and re-exports are unavailable.");
    for (const child of Object.values(value))
      if (Array.isArray(child)) child.forEach(walk);
      else if (child && typeof child === "object") walk(child);
  };
  walk(statement.declaration);
}
export const assertSource = validateSource;
