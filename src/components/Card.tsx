import type { ElementType, ReactNode, ComponentPropsWithoutRef } from "react";

/**
 * Card — the single canonical surface primitive (STYLE_GUIDE §2).
 *
 * Variants:
 * - `listRow` — the atlas country-cell pattern. `px-2.5 py-2`, hover border
 *   accent + paper-2 fill. Pair with the 13px-label / mono-code / kicker
 *   sublabel content shape.
 * - `card`    — grid content card. `p-3`, hover `border-accent/60` + paper-2.
 * - `hero`    — standalone hero card. `p-4`, hover `border-accent/60`.
 *
 * Polymorphic: render as any element/component via `as` (e.g. the TanStack
 * Router `Link`, a native `button`, or a plain `div`). When `as` is omitted it
 * renders a `<button>` if `onClick` is supplied, otherwise a `<div>`.
 *
 * `active` applies the selected state (solid accent border + paper-2 fill).
 * The user `className` is appended last and wins over variant utilities of the
 * same family (bg-*, p*, px-*, py-*, border-*), so call sites stay pixel-exact
 * when they intentionally diverge from the variant default (e.g. a card on a
 * non-paper surface).
 */

type Variant = "listRow" | "card" | "hero";

const VARIANT_BASE: Record<Variant, string> = {
  listRow:
    "text-left bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] px-2.5 py-2 transition-colors",
  card:
    "bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-3 transition-colors",
  hero:
    "bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-4 transition-colors",
};

const VARIANT_HOVER: Record<Variant, string> = {
  listRow: "hover:border-[var(--accent)] hover:bg-[var(--paper-2)]",
  card: "hover:border-[var(--accent)]/60 hover:bg-[var(--paper-2)]",
  hero: "hover:border-[var(--accent)]/60",
};

const ACTIVE = "border-[var(--accent)] bg-[var(--paper-2)]";

/** Utility-group prefixes where a later class should override an earlier one. */
const OVERRIDE_GROUPS = [
  "bg-",
  "hover:bg-",
  "border-",
  "hover:border-",
  "rounded-",
  "p-",
  "px-",
  "py-",
];

function groupOf(token: string): string | null {
  for (const g of OVERRIDE_GROUPS) {
    if (token.startsWith(g)) return g;
  }
  return null;
}

/**
 * Merge base + override class strings so override tokens win within the same
 * utility group (a tiny, dependency-free tailwind-merge for the families this
 * primitive touches). Tokens outside the known groups are concatenated as-is.
 */
function mergeClasses(base: string, override: string): string {
  if (!override) return base;
  const overrideTokens = override.split(/\s+/).filter(Boolean);
  const overriddenGroups = new Set(
    overrideTokens.map(groupOf).filter((g): g is string => g !== null),
  );
  const kept = base
    .split(/\s+/)
    .filter(Boolean)
    .filter((tok) => {
      const g = groupOf(tok);
      return g === null || !overriddenGroups.has(g);
    });
  return [...kept, ...overrideTokens].join(" ");
}

type CardOwnProps<E extends ElementType> = {
  as?: E;
  variant?: Variant;
  active?: boolean;
  /** Force-disable hover styling (e.g. a non-interactive panel). Defaults to
   *  hover-on when interactive (`as` is a link/button or `onClick` present). */
  interactive?: boolean;
  className?: string;
  children?: ReactNode;
};

type CardProps<E extends ElementType> = CardOwnProps<E> &
  Omit<ComponentPropsWithoutRef<E>, keyof CardOwnProps<E>>;

export function Card<E extends ElementType = "div">({
  as,
  variant = "card",
  active = false,
  interactive,
  className = "",
  children,
  ...rest
}: CardProps<E>) {
  const hasOnClick = (rest as { onClick?: unknown }).onClick !== undefined;
  // Default element: explicit `as`, else <button> when clickable, else <div>.
  const Component = (as ?? (hasOnClick ? "button" : "div")) as ElementType;
  const isInteractive =
    interactive ?? (as !== undefined && as !== "div" ? true : hasOnClick);

  const base = [
    VARIANT_BASE[variant],
    isInteractive ? VARIANT_HOVER[variant] : "",
    active ? ACTIVE : "",
  ]
    .filter(Boolean)
    .join(" ");

  // Native <button> needs an explicit type to avoid implicit submit.
  const buttonType =
    Component === "button" && (rest as { type?: string }).type === undefined
      ? { type: "button" as const }
      : {};

  return (
    <Component className={mergeClasses(base, className)} {...buttonType} {...rest}>
      {children}
    </Component>
  );
}

export default Card;
