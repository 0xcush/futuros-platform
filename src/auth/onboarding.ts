// First-login onboarding: when to show the one-step modal.
// Signal = account created within the window AND no per-user done-flag on this
// device. Without storage we never show it (we could not remember the skip,
// and a modal on every boot is worse than none).
export const ONBOARDING_KEY_PREFIX = "futuros_onboarding_v1:";
export const ONBOARDING_WINDOW_MS = 24 * 60 * 60 * 1000;

type ReadStorage = Pick<Storage, "getItem"> | null;
type WriteStorage = Pick<Storage, "setItem"> | null;

export function shouldShowOnboarding(user: { id: string; createdAt: string }, storage: ReadStorage, now: number): boolean {
  if (!storage) return false;
  try {
    if (storage.getItem(`${ONBOARDING_KEY_PREFIX}${user.id}`)) return false;
  } catch {
    return false;
  }
  const created = Date.parse(user.createdAt);
  if (!Number.isFinite(created)) return false;
  return now - created >= 0 && now - created < ONBOARDING_WINDOW_MS;
}

export function markOnboardingDone(userId: string, storage: WriteStorage): void {
  try {
    storage?.setItem(`${ONBOARDING_KEY_PREFIX}${userId}`, "1");
  } catch {
    /* private mode */
  }
}
