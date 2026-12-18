import { handleAuth } from "@/server/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const GET = handleAuth;
export const POST = handleAuth;
