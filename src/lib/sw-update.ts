/**
 * When a service-worker takeover should reload the page — and when it must not.
 *
 * The PWA registers with `registerType: "autoUpdate"` (`skipWaiting` +
 * `clientsClaim`), so a fresh worker takes control as soon as it activates and
 * the page reloads to pick up the new build. Two cases must not reload:
 *
 * 1. **The page loaded uncontrolled** — a first visit, cleared site data, or an
 *    evicted registration. The very first `clients.claim()` fires
 *    `controllerchange` even though there is no new build to pick up: the
 *    document is already running the code the worker just cached. Reloading
 *    there is a refresh out of nowhere, seconds into the visit.
 * 2. **The visitor is mid-answer.** A reload aborts the stream. Deploys land
 *    several times a day (data refreshes), so "reload the instant the worker
 *    changes" means a chat answer can be killed at any moment. Wait for idle.
 */
export type ControllerChangePlan = "ignore" | "reload" | "defer";

export function planControllerChange(state: {
  /** Did this document already have a controller when it loaded? */
  wasControlled: boolean;
  /** Is something the visitor would lose in flight (a streaming answer)? */
  busy: boolean;
}): ControllerChangePlan {
  if (!state.wasControlled) return "ignore";
  return state.busy ? "defer" : "reload";
}
