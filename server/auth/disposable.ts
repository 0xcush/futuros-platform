import { DISPOSABLE_DOMAINS } from "./disposable-domains.js";

const BLOCKED = new Set(DISPOSABLE_DOMAINS);

/** True when the address's domain, or any parent domain of it, is listed. */
export function isDisposableEmail(email: string): boolean {
  const at = email.trim().toLowerCase().lastIndexOf("@");
  if (at <= 0) return false;
  const labels = email
    .trim()
    .toLowerCase()
    .slice(at + 1)
    .split(".");
  for (let i = 0; i < labels.length - 1; i++) {
    if (BLOCKED.has(labels.slice(i).join("."))) return true;
  }
  return false;
}
