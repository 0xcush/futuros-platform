import { useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { useT } from "@/i18n/I18nProvider";

export type ToastTone = "default" | "success" | "warn" | "error";

export type ToastOptions = {
  tone?: ToastTone;
  ttlMs?: number;
};

type ToastItem = {
  id: number;
  msg: string;
  tone: ToastTone;
  ttlMs: number;
  createdAt: number;
  exiting?: boolean;
};

type Listener = () => void;

// ─── Module-level subscribable queue ──────────────────────────────────────
let toasts: ToastItem[] = [];
const listeners = new Set<Listener>();
let nextId = 1;

const DEFAULT_TTL = 2400;
const EXIT_MS = 180;

function emit() {
  // Snapshot must be referentially fresh for useSyncExternalStore
  toasts = toasts.slice();
  listeners.forEach((l) => l());
}

function subscribe(listener: Listener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot() {
  return toasts;
}

function getServerSnapshot(): ToastItem[] {
  return [];
}

function dismiss(id: number) {
  const t = toasts.find((x) => x.id === id);
  if (!t || t.exiting) return;
  t.exiting = true;
  emit();
  window.setTimeout(() => {
    toasts = toasts.filter((x) => x.id !== id);
    emit();
  }, EXIT_MS);
}

/**
 * Enqueue a toast. Safe to call from anywhere (event handlers, effects).
 */
export function toast(msg: string, opts: ToastOptions = {}): void {
  const id = nextId++;
  const item: ToastItem = {
    id,
    msg,
    tone: opts.tone ?? "default",
    ttlMs: opts.ttlMs ?? DEFAULT_TTL,
    createdAt: Date.now(),
  };
  toasts = [...toasts, item];
  emit();
  if (typeof window !== "undefined") {
    window.setTimeout(() => dismiss(id), item.ttlMs);
  }
}

// ─── Tone styling ─────────────────────────────────────────────────────────
function toneClass(tone: ToastTone): string {
  switch (tone) {
    case "success":
      return "border-[var(--accent)] text-[var(--accent-2)]";
    case "warn":
      return "border-[var(--warn)] text-[var(--warn)]";
    case "error":
      return "border-[var(--color-bad)] text-[var(--color-bad)]";
    default:
      return "border-[var(--hairline)] text-[var(--ink)]";
  }
}

// ─── Toaster ──────────────────────────────────────────────────────────────
/**
 * Mount once at the root of the app. Renders a portal-anchored stack of
 * dismissable toasts above the mobile bottom-nav.
 */
export function Toaster() {
  const t = useT();
  const items = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  if (typeof document === "undefined") return null;

  const notificationsLabel = t("a11y.notifications");

  const node = (
    <div
      className="fixed inset-x-0 bottom-0 mb-[calc(3.5rem+env(safe-area-inset-bottom,0))] md:mb-4 z-[100] flex flex-col items-center gap-1.5 px-4 pointer-events-none"
      role="region"
      aria-live="polite"
      aria-label={notificationsLabel}
    >
      {items.map((t) => (
        <button
          key={t.id}
          type="button"
          onClick={() => dismiss(t.id)}
          className={`pointer-events-auto bg-[var(--paper)] border ${toneClass(
            t.tone,
          )} px-3 py-2 rounded-[2px] text-xs font-mono max-w-sm text-left ${
            t.exiting ? "toast-exit" : "fade-stagger-item"
          }`}
          style={
            t.exiting
              ? {
                  opacity: 0,
                  transform: "translateY(4px)",
                  transition: `opacity ${EXIT_MS}ms var(--t-fast), transform ${EXIT_MS}ms var(--t-fast)`,
                }
              : undefined
          }
        >
          {t.msg}
        </button>
      ))}
    </div>
  );

  return createPortal(node, document.body);
}

export default Toaster;
