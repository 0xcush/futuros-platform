import { describe, expect, test } from "bun:test";
import {
  AuthConfigError,
  DEFAULT_AUTH_EMAIL_INBOX,
  agentMailEnv,
  authEmailConfigured,
  DEFAULT_AUTH_EMAIL_FROM,
  authConfigured,
  authSecret,
  authWallDisabled,
  databaseUrl,
  databaseUrlUnpooled,
  googleDisabled,
  googleOAuthEnv,
  resendEnv,
  resolveAuthBaseUrl,
  signupDisabled,
  trustedOriginsFor,
} from "./env.js";

const SECRET = "0123456789abcdef0123456789abcdef"; // 32 chars

describe("database url", () => {
  test("trims and rejects whitespace", () => {
    expect(databaseUrl({})).toBeNull();
    expect(databaseUrl({ DATABASE_URL: "   " })).toBeNull();
    expect(databaseUrl({ DATABASE_URL: " postgres://u:p@h/db " })).toBe("postgres://u:p@h/db");
  });
  test("unpooled prefers DATABASE_URL_UNPOOLED and falls back to DATABASE_URL", () => {
    expect(databaseUrlUnpooled({ DATABASE_URL: "postgres://pooled" })).toBe("postgres://pooled");
    expect(
      databaseUrlUnpooled({ DATABASE_URL: "postgres://pooled", DATABASE_URL_UNPOOLED: "postgres://direct" }),
    ).toBe("postgres://direct");
    expect(databaseUrlUnpooled({})).toBeNull();
  });
});

describe("authSecret", () => {
  test("rejects short secrets", () => {
    expect(authSecret({ BETTER_AUTH_SECRET: SECRET.slice(0, 31) })).toBeNull();
    expect(authSecret({ BETTER_AUTH_SECRET: SECRET })).toBe(SECRET);
  });
  test("accepts AUTH_SECRET as the documented fallback name", () => {
    expect(authSecret({ AUTH_SECRET: SECRET })).toBe(SECRET);
  });
  test("authConfigured needs both url and secret", () => {
    expect(authConfigured({})).toBe(false);
    expect(authConfigured({ DATABASE_URL: "postgres://x" })).toBe(false);
    expect(authConfigured({ BETTER_AUTH_SECRET: SECRET })).toBe(false);
    expect(authConfigured({ DATABASE_URL: "postgres://x", BETTER_AUTH_SECRET: SECRET })).toBe(true);
  });
});

describe("providers", () => {
  test("resend needs the key; from defaults", () => {
    expect(resendEnv({})).toBeNull();
    expect(resendEnv({ RESEND_API_KEY: "re_x" })).toEqual({ apiKey: "re_x", from: DEFAULT_AUTH_EMAIL_FROM });
    expect(resendEnv({ RESEND_API_KEY: "re_x", AUTH_EMAIL_FROM: "Acceso <a@futuros.xyz>" })?.from).toBe(
      "Acceso <a@futuros.xyz>",
    );
    expect(DEFAULT_AUTH_EMAIL_FROM).toBe("Futuros <acceso@futuros.xyz>");
  });
  test("agentmail needs the key; inbox defaults to acceso@futuros.xyz", () => {
    expect(agentMailEnv({})).toBeNull();
    expect(agentMailEnv({ AGENTMAIL_API_KEY: "am_x" })).toEqual({ apiKey: "am_x", inbox: DEFAULT_AUTH_EMAIL_INBOX });
    expect(DEFAULT_AUTH_EMAIL_INBOX).toBe("acceso@futuros.xyz");
    expect(agentMailEnv({ AGENTMAIL_API_KEY: "am_x", AUTH_EMAIL_INBOX: "o@futuros.xyz" })?.inbox).toBe("o@futuros.xyz");
  });
  test("login mail is configured by either provider key", () => {
    expect(authEmailConfigured({})).toBe(false);
    expect(authEmailConfigured({ AGENTMAIL_API_KEY: "a" })).toBe(true);
    expect(authEmailConfigured({ RESEND_API_KEY: "r" })).toBe(true);
  });
  test("google needs both halves and honours the kill switch", () => {
    expect(googleOAuthEnv({ GOOGLE_CLIENT_ID: "id" })).toBeNull();
    expect(googleOAuthEnv({ GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "s" })).toEqual({
      clientId: "id",
      clientSecret: "s",
    });
    expect(googleOAuthEnv({ GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "s", AUTH_GOOGLE_DISABLED: "1" })).toBeNull();
  });
});

describe("levers", () => {
  test("only the literal string 1 opens a lever", () => {
    expect(authWallDisabled({})).toBe(false);
    expect(authWallDisabled({ AUTH_WALL_DISABLED: "true" })).toBe(false);
    expect(authWallDisabled({ AUTH_WALL_DISABLED: "1" })).toBe(true);
    expect(signupDisabled({ AUTH_SIGNUP_DISABLED: "1" })).toBe(true);
    expect(signupDisabled({})).toBe(false);
    expect(googleDisabled({ AUTH_GOOGLE_DISABLED: "1" })).toBe(true);
  });
});

describe("base url + trusted origins", () => {
  test("explicit BETTER_AUTH_URL wins and loses a trailing slash", () => {
    expect(resolveAuthBaseUrl({ BETTER_AUTH_URL: "https://futuros.xyz/" })).toBe("https://futuros.xyz");
  });
  test("production derives from VERCEL_PROJECT_PRODUCTION_URL", () => {
    expect(
      resolveAuthBaseUrl({ VERCEL_ENV: "production", VERCEL_PROJECT_PRODUCTION_URL: "futuros.xyz", VERCEL_URL: "x.vercel.app" }),
    ).toBe("https://futuros.xyz");
  });
  test("preview derives from VERCEL_URL; laptop is vite", () => {
    expect(resolveAuthBaseUrl({ VERCEL_ENV: "preview", VERCEL_URL: "futuros-git-x.vercel.app" })).toBe(
      "https://futuros-git-x.vercel.app",
    );
    expect(resolveAuthBaseUrl({})).toBe("http://localhost:5173");
  });
  test("trusted origins include previews only outside production", () => {
    const prod = trustedOriginsFor({ VERCEL_ENV: "production", VERCEL_PROJECT_PRODUCTION_URL: "futuros.xyz" });
    expect(prod).toContain("https://futuros.xyz");
    expect(prod).toContain("https://www.futuros.xyz");
    expect(prod.some((o) => o.includes("vercel.app"))).toBe(false);
    const prev = trustedOriginsFor({ VERCEL_ENV: "preview", VERCEL_URL: "a.vercel.app" });
    expect(prev).toContain("https://*.vercel.app");
    expect(prev).toContain("https://a.vercel.app");
    const dev = trustedOriginsFor({});
    expect(dev).toContain("http://localhost:5173");
  });
});

test("AuthConfigError carries a 503", () => {
  const e = new AuthConfigError("DATABASE_URL is not set");
  expect(e.status).toBe(503);
  expect(e.message).toContain("DATABASE_URL");
});
