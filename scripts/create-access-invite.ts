#!/usr/bin/env node
/** Owner-only invitation issuance. The code is written once to an ignored private file, never printed. */
import { readFileSync, mkdirSync, writeFileSync, existsSync } from "node:fs";
import { resolve, relative, dirname } from "node:path";
import { randomUUID } from "node:crypto";
import { createAccessInvitation } from "../src/server/invitations";

const root = process.cwd();
function value(name: string) {
  const index = process.argv.indexOf(name);
  return index < 0 ? undefined : process.argv[index + 1];
}
if (process.argv.includes("--help") || !value("--email")) {
  console.log(
    "Usage: node --import tsx scripts/create-access-invite.ts --email reviewer@example.com [--hours 168] [--output /private/path/invitation.json]",
  );
  process.exit(process.argv.includes("--help") ? 0 : 1);
}
const local = resolve(root, ".env.local");
if (existsSync(local))
  for (const line of readFileSync(local, "utf8").split(/\r?\n/)) {
    if (line.trim().startsWith("#") || !line.includes("=")) continue;
    const at = line.indexOf("="),
      name = line.slice(0, at).trim();
    let setting = line.slice(at + 1).trim();
    if (
      (setting.startsWith('"') && setting.endsWith('"')) ||
      (setting.startsWith("'") && setting.endsWith("'"))
    )
      setting = setting.slice(1, -1);
    if (process.env[name] === undefined) process.env[name] = setting;
  }
try {
  const output = resolve(
    value("--output") ||
      resolve(root, ".local-data/invitations", randomUUID() + ".json"),
  );
  const name = relative(root, output);
  if (!name.startsWith("..") && !name.startsWith(".local-data/"))
    throw new Error(
      "Private invitations must be saved outside the repository or inside ignored .local-data.",
    );
  if (existsSync(output))
    throw new Error("The private output file already exists.");
  const invitation = await createAccessInvitation(
    value("--email")!,
    Number(value("--hours") ?? 168),
  );
  mkdirSync(dirname(output), { recursive: true, mode: 0o700 });
  writeFileSync(output, JSON.stringify(invitation, null, 2) + "\n", {
    mode: 0o600,
    flag: "wx",
  });
  console.log("Invitation created. Private code saved to: " + output);
  console.log(
    "Share it privately with the intended account owner. Do not commit the file or publish the code.",
  );
} catch {
  console.error(
    "Invitation issuance did not finish. Check the private database configuration, email and output location; no credentials or code were printed.",
  );
  process.exitCode = 1;
}
