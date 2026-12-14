/**
 * Tiny vibration wrapper. Pages opt in via `haptic.tick()` etc.; the user's
 * preference (from `uiPrefsStore`) flips the master switch through
 * `setHapticsEnabled`. Silent no-op on devices without the API.
 */

let enabled = true;

export function setHapticsEnabled(v: boolean) {
  enabled = v;
}

export const haptic = {
  tick: () => fire(8),
  bump: () => fire(14),
  success: () => fire([8, 40, 8]),
  warn: () => fire([16, 40, 16, 40]),
};

function fire(p: number | number[]) {
  if (!enabled) return;
  try {
    navigator.vibrate?.(p);
  } catch {}
}
