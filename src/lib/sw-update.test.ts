import { describe, expect, test } from "bun:test";
import { planControllerChange } from "./sw-update.ts";

describe("service-worker controllerchange → reload policy", () => {
  test("a page that loaded uncontrolled never reloads on the first claim", () => {
    // First visit / cleared site data: the worker installs, clients.claim()
    // fires controllerchange, and the page is already running the exact build
    // the worker just cached. Reloading here is a spontaneous refresh.
    expect(planControllerChange({ wasControlled: false, busy: false })).toBe("ignore");
    expect(planControllerChange({ wasControlled: false, busy: true })).toBe("ignore");
  });

  test("a controlled page reloads when a new deploy takes over", () => {
    expect(planControllerChange({ wasControlled: true, busy: false })).toBe("reload");
  });

  test("a takeover mid-answer waits instead of destroying the answer", () => {
    expect(planControllerChange({ wasControlled: true, busy: true })).toBe("defer");
  });
});
