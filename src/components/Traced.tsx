import { type ReactNode } from "react";
import { CiteRef } from "./citations/CiteRef";
import { fmtNumber } from "@/lib/format";

/**
 * <Traced/> — wraps any number rendered in the UI and makes THE FIGURE ITSELF
 * the citation link: an underline under the stat, not a superscript number that
 * interrupts the line. The underline's colour and style carry the provenance
 * (blue solid = Futuros corpus, gold dashed = outside it, dotted = no external
 * page to open); see `.cite-ref--inline` in `src/styles/global.css`.
 *
 *   hover / focus → provenance card: the figure + its source (title, publisher,
 *                   year) — read it without leaving the page
 *   click         → opens that specific source record (drawer fallback when the
 *                   citation resolves to no external URL)
 *
 * Prose citations use the same underline: the cited phrase is the link, never
 * a `[SOURCE]` chip after the number.
 *
 * Every numeric literal rendered in country-overview / block surfaces must pass
 * through this component — `scripts/check-traced.ts` enforces it at pre-build.
 */
export function Traced({
  value,
  display,
  unit,
  cite,
  year,
  geography,
  label,
  className,
  strict,
}: {
  /** Raw value (number) — used to build the display string when `display` is omitted. */
  value?: number | string | null;
  /** Pre-formatted display string. Wins over `value` if provided. */
  display?: ReactNode;
  unit?: string;
  geography?: string;
  /** citation_id from the parameter payload — anchor into citations.json + source registry */
  cite: string;
  year?: number;
  label?: string;
  className?: string;
  /** Strict citation resolution — see <CiteRef strict/>: an id the registry
   *  cannot resolve renders as an unlinked marker, never a synthetic record. */
  strict?: boolean;
}) {
  const text = displayText(display, value, unit);
  return (
    <span className={`traced ${className ?? ""}`}>
      <CiteRef
        id={cite}
        year={year}
        strict={strict}
        figure={{ ...figureFor(display, value, unit, text), geography, label }}
      >
        <span className="traced-value">{display ?? text}</span>
      </CiteRef>
    </span>
  );
}

/**
 * The figure as the popover and the provenance drawer should show it: the bare
 * number, with the unit as a separate field ONLY when this component composed
 * the display string itself. `displayText` joins value and unit, so handing the
 * unit over a second time would print it twice in the drawer's value block.
 */
function figureFor(
  display: ReactNode | undefined,
  value: number | string | null | undefined,
  unit: string | undefined,
  text: string,
): { value: string; unit?: string } {
  const bare =
    typeof display === "string" || typeof display === "number"
      ? String(display)
      : typeof value === "number" && Number.isFinite(value)
        ? fmtNumber(value)
        : text;
  return bare === text ? { value: text } : { value: bare, unit };
}

function displayText(
  display: ReactNode | undefined,
  value: number | string | null | undefined,
  unit: string | undefined,
): string {
  if (typeof display === "string") return display;
  if (typeof display === "number") return String(display);
  if (value == null) return "—";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return "—";
    return fmtNumber(value, unit);
  }
  return value;
}
