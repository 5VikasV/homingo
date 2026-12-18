import { Pool } from "pg";
import { ApiError } from "./config";
import { ACCESS_SCHEMA_SQL } from "./access-schema";

let pool: Pool | undefined;
let initialized: Promise<void> | undefined;

export function accessPool(): Pool {
  if (!process.env.DATABASE_URL)
    throw new ApiError(
      503,
      "Account storage is not configured.",
      "ACCESS_STORAGE_UNAVAILABLE",
    );
  return (pool ??= new Pool({
    connectionString: process.env.DATABASE_URL,
    max: 3,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 8_000,
    allowExitOnIdle: true,
  }));
}

export async function initializeAccessDatabase(): Promise<void> {
  initialized ??= accessPool()
    .query(ACCESS_SCHEMA_SQL)
    .then(() => undefined)
    .catch(() => {
      initialized = undefined;
      throw new ApiError(
        503,
        "Account storage is temporarily unavailable.",
        "ACCESS_STORAGE_UNAVAILABLE",
      );
    });
  return initialized;
}
