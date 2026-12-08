import { betterAuth, APIError } from "better-auth";
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { passkey } from "@better-auth/passkey";
import { magicLink } from "better-auth/plugins";
import * as authSchema from "./auth-schema.js";
import { db } from "./db.js";
import { sendMagicLinkEmail } from "./emailjs.js";
import { alignAuthUrlToOrigin, isAllowedWebOrigin } from "./lanOrigin.js";
import * as appSchema from "./schema.js";

function parsePasskeySignupContext(context) {
  if (!context) return null;
  try {
    const raw = typeof context === "string" ? JSON.parse(context) : context;
    const email = String(raw?.email || "")
      .trim()
      .toLowerCase();
    const name = String(raw?.name || "").trim();
    if (!email || !name || !email.includes("@")) return null;
    return { email, name };
  } catch {
    return null;
  }
}

function authBaseURL() {
  return (
    String(process.env.BETTER_AUTH_URL || "").trim() ||
    `http://127.0.0.1:${process.env.PORT || 8787}`
  );
}

function passkeyRpID() {
  const explicit = String(process.env.PASSKEY_RP_ID || "").trim();
  if (explicit) return explicit;
  try {
    return new URL(authBaseURL()).hostname || "localhost";
  } catch {
    return "localhost";
  }
}

function trustedOrigins() {
  const origins = new Set([
    "http://localhost:5173",
    "http://localhost:5174",
    "http://127.0.0.1:5173",
    "http://127.0.0.1:5174",
    authBaseURL(),
  ]);
  const extra = String(process.env.BETTER_AUTH_TRUSTED_ORIGINS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  for (const origin of extra) origins.add(origin);
  return [...origins];
}

const schema = {
  ...appSchema,
  ...authSchema,
  user: appSchema.users,
};

export const auth = betterAuth({
  appName: "AkiWisp",
  baseURL: authBaseURL(),
  basePath: "/api/auth",
  secret: String(process.env.BETTER_AUTH_SECRET || "").trim() || undefined,
  trustedOrigins: trustedOrigins(),
  database: drizzleAdapter(db, {
    provider: "pg",
    schema,
  }),
  user: {
    modelName: "users",
  },
  emailAndPassword: {
    enabled: false,
  },
  advanced: {
    defaultCookieAttributes: {
      httpOnly: true,
      sameSite: "lax",
      secure: authBaseURL().startsWith("https://"),
    },
  },
  plugins: [
    magicLink({
      expiresIn: 60 * 10,
      sendMagicLink: async ({ email, url, metadata }, ctx) => {
        const fromRequest = String(
          ctx?.body?.name || metadata?.name || ""
        ).trim();
        let fromDb = "";
        try {
          const found = await ctx?.context?.internalAdapter?.findUserByEmail?.(
            email
          );
          fromDb = String(found?.user?.name || "").trim();
        } catch {
          /* ignore */
        }
        const requestOrigin =
          ctx?.request?.headers?.get?.("origin") ||
          (() => {
            const referer = ctx?.request?.headers?.get?.("referer");
            if (!referer) return "";
            try {
              return new URL(referer).origin;
            } catch {
              return "";
            }
          })();
        await sendMagicLinkEmail({
          email,
          url: alignAuthUrlToOrigin(url, requestOrigin),
          name:
            fromRequest ||
            fromDb ||
            String(email || "").split("@")[0] ||
            "",
        });
      },
    }),
    passkey({
      rpID: passkeyRpID(),
      rpName: "AkiWisp",
      origin: trustedOrigins().filter((o) => isAllowedWebOrigin(o) || o),
      registration: {
        requireSession: false,
        resolveUser: async ({ ctx, context }) => {
          const signup = parsePasskeySignupContext(context);
          if (!signup) {
            throw APIError.from("BAD_REQUEST", {
              message:
                "Username and email are required to create an account with a passkey.",
              code: "PASSKEY_SIGNUP_CONTEXT",
            });
          }
          const existing = await ctx.context.internalAdapter.findUserByEmail(
            signup.email
          );
          if (existing?.user) {
            throw APIError.from("BAD_REQUEST", {
              message:
                "That email already has an account. Sign in with passkey or email, then add a passkey in Connections.",
              code: "USER_EXISTS",
            });
          }
          const user = await ctx.context.internalAdapter.createUser({
            email: signup.email,
            name: signup.name,
            emailVerified: false,
          });
          if (!user?.id) {
            throw APIError.from("INTERNAL_SERVER_ERROR", {
              message: "Could not create user for passkey signup.",
              code: "USER_CREATE_FAILED",
            });
          }
          return {
            id: user.id,
            name: signup.email,
            displayName: signup.name,
          };
        },
      },
    }),
  ],
});

export async function getSessionUserId(headers) {
  const session = await auth.api.getSession({ headers });
  return session?.user?.id || null;
}
