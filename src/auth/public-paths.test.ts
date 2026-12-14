// Which SPA routes render without a session (client mirror of the wall allowlist).
// Run with `bun test src/auth/public-paths.test.ts`.
import { expect, test } from "bun:test";
import { CLIENT_PUBLIC_PATHS, isClientPublicPath } from "./public-paths";

test("login, invite, legal, embed and the institute landing are public in the SPA", () => {
  for (const p of ["/login", "/login/", "/invite/abc", "/privacidad", "/terminos", "/embed/stat", "/embed/chart?param=salud", "/investigacion", "/investigacion/", "/investigacion?lang=en"]) {
    expect(isClientPublicPath(p)).toBe(true);
  }
});

test("every other route needs a session", () => {
  for (const p of ["/", "/atlas", "/atlas/CHL", "/sala", "/incrustar", "/loginx", "/invite", "/embedx", "/deck", "/investigacion/biblioteca", "/investigacion/biblioteca/x", "/investigacionx", "/Investigacion"]) {
    expect(isClientPublicPath(p)).toBe(false);
  }
});

test("the list is the documented one", () => {
  expect([...CLIENT_PUBLIC_PATHS]).toEqual(["/login", "/invite", "/privacidad", "/terminos", "/embed", "/investigacion"]);
});

test("/investigacion is exact: the library behind it stays non-public", () => {
  expect(isClientPublicPath("/investigacion")).toBe(true);
  expect(isClientPublicPath("/investigacion/biblioteca")).toBe(false);
});
