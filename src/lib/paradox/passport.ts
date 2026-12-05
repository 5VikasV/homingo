import type { ParadoxReport } from "./types";
import type {
  RepairPassportArtifact,
  SandboxVerification,
} from "./isolation-types";
import { buildPassportFiles } from "./passport-build";
import { storedZip } from "./zip";

export async function createRepairPassport(
  report: ParadoxReport,
  verification?: SandboxVerification,
): Promise<RepairPassportArtifact> {
  const responses = await Promise.all([
    fetch("/replay-runtime.mjs", { cache: "no-store" }),
    fetch("/paradox-commerce.mjs", { cache: "no-store" }),
    fetch("/paradox-oracle.mjs", { cache: "no-store" }),
  ]);
  if (responses.some((response) => !response.ok))
    throw new Error(
      "The matching execution sources could not be downloaded. Try the passport export again.",
    );
  const [checkout, commerce, oracle] = await Promise.all(
    responses.map((response) => response.text()),
  );
  const { files } = await buildPassportFiles(
    report,
    { checkout, commerce, oracle },
    verification,
  );
  return {
    filename: `nightshift-repair-passport-${report.scenario}-${report.seed}.zip`,
    bytes: storedZip(files),
    mime: "application/zip",
  };
}
