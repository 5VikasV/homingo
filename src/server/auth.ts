import { betterAuth, type BetterAuthOptions } from "better-auth";
import { accessPool, initializeAccessDatabase } from "./access-db";

export function authConfigured(
  env: Record<string, string | undefined> = process.env,
): boolean {
  let validOrigin = false;
  try {
    const url = new URL(env.BETTER_AUTH_URL || env.APP_URL || "");
    validOrigin =
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      (url.protocol === "https:" ||
        (url.protocol === "http:" &&
          ["localhost", "127.0.0.1"].includes(url.hostname)));
  } catch {
    /* An incomplete deployment must fail closed. */
  }
  return Boolean(
    env.DATABASE_URL &&
    (env.BETTER_AUTH_SECRET?.length ?? 0) >= 32 &&
    validOrigin,
  );
}

export function authReadiness(
  env: Record<string, string | undefined> = process.env,
) {
  return {
    configured: authConfigured(env),
    database: Boolean(env.DATABASE_URL),
    authMethod: "email-password" as const,
    secret: (env.BETTER_AUTH_SECRET?.length ?? 0) >= 32,
    origin: Boolean(env.BETTER_AUTH_URL || env.APP_URL),
  };
}

let instance: ReturnType<typeof betterAuth> | undefined;

export function getAuth() {
  if (!authConfigured()) return null;
  if (!instance) {
    const baseURL = new URL(process.env.BETTER_AUTH_URL || process.env.APP_URL!)
      .origin;
    const options: BetterAuthOptions = {
      appName: "NIGHTSHIFT",
      baseURL,
      secret: process.env.BETTER_AUTH_SECRET!,
      database: accessPool(),
      trustedOrigins: [baseURL],
      emailAndPassword: {
        enabled: true,
        minPasswordLength: 12,
        maxPasswordLength: 128,
        requireEmailVerification: false,
        autoSignIn: true,
      },
      session: {
        modelName: "ns_auth_sessions",
        expiresIn: 86_400,
        updateAge: 3_600,
        fields: {
          userId: "user_id",
          expiresAt: "expires_at",
          ipAddress: "ip_address",
          userAgent: "user_agent",
          createdAt: "created_at",
          updatedAt: "updated_at",
        },
      },
      user: {
        modelName: "ns_auth_users",
        fields: {
          emailVerified: "email_verified",
          createdAt: "created_at",
          updatedAt: "updated_at",
        },
      },
      account: {
        modelName: "ns_auth_accounts",
        accountLinking: { enabled: false },
        fields: {
          userId: "user_id",
          accountId: "account_id",
          providerId: "provider_id",
          accessToken: "access_token",
          refreshToken: "refresh_token",
          idToken: "id_token",
          accessTokenExpiresAt: "access_token_expires_at",
          refreshTokenExpiresAt: "refresh_token_expires_at",
          createdAt: "created_at",
          updatedAt: "updated_at",
        },
      },
      verification: {
        modelName: "ns_auth_verifications",
        fields: {
          expiresAt: "expires_at",
          createdAt: "created_at",
          updatedAt: "updated_at",
        },
      },
      advanced: { useSecureCookies: baseURL.startsWith("https:") },
    };
    instance = betterAuth(options);
  }
  return instance;
}

export async function handleAuth(request: Request): Promise<Response> {
  const auth = getAuth();
  if (!auth)
    return Response.json(
      {
        error: "Account sign-in is not configured yet.",
        code: "AUTH_UNAVAILABLE",
      },
      { status: 503 },
    );
  try {
    await initializeAccessDatabase();
    return await auth.handler(request);
  } catch {
    return Response.json(
      {
        error: "Sign-in is temporarily unavailable.",
        code: "AUTH_UNAVAILABLE",
      },
      { status: 503 },
    );
  }
}
