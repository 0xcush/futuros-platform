// Google is off by default; with VITE_AUTH_GOOGLE=1 it is offered only where
// its redirect URI can be registered.
import { expect, test } from "bun:test";
import { isGoogleOffered } from "./google-offered";

test("hidden by default on every host, including production and localhost", () => {
  for (const host of ["futuros.xyz", "www.futuros.xyz", "localhost", "127.0.0.1"]) {
    expect(isGoogleOffered(host, undefined)).toBe(false);
    expect(isGoogleOffered(host, "")).toBe(false);
    expect(isGoogleOffered(host, "0")).toBe(false);
    expect(isGoogleOffered(host, "true")).toBe(false);
  }
});

test("with VITE_AUTH_GOOGLE=1, production hosts and localhost offer Google; previews do not", () => {
  expect(isGoogleOffered("futuros.xyz", "1")).toBe(true);
  expect(isGoogleOffered("www.futuros.xyz", "1")).toBe(true);
  expect(isGoogleOffered("localhost", "1")).toBe(true);
  expect(isGoogleOffered("127.0.0.1", "1")).toBe(true);
  expect(isGoogleOffered("futuros-git-cc-x-futurosxyz.vercel.app", "1")).toBe(false);
  expect(isGoogleOffered("futuros.vercel.app", "1")).toBe(false);
  expect(isGoogleOffered("evil-futuros.xyz", "1")).toBe(false);
  expect(isGoogleOffered("", "1")).toBe(false);
});
