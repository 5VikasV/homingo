import type { Metadata } from "next";
import ProductWorkspace from "@/components/product/workspace";

export const metadata: Metadata = {
  title: "Workspace — NIGHTSHIFT",
  description:
    "Reproduce a failure, challenge the repair, and keep the test that proves the difference.",
};
export default async function WorkspacePage({
  searchParams,
}: {
  searchParams: Promise<{ scenario?: string; start?: string; view?: string }>;
}) {
  const params = await searchParams;
  return (
    <ProductWorkspace
      initialScenario={params.scenario === "cache" ? "cache" : "payments"}
      startIncident={params.start === "incident"}
      initialView={
        params.view === "ai"
          ? "ai"
          : params.view === "paradox"
            ? "paradox"
            : params.view === "simulation"
              ? "simulation"
              : params.view === "connected"
                ? "connected"
                : params.view === "checkout" || params.scenario || params.start
                  ? "checkout"
                  : "ai"
      }
    />
  );
}
