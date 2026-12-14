import { LegalDoc, type LegalSection } from "@/components/LegalDoc";

/**
 * Route /terminos — terms of use for the marketing footer and gate-exempt routes.
 * Copy is grounded in the live product (open data, chat, API, contributions)
 * and kept in sync across ES / EN / PT via src/i18n/{es,en,pt}/routes-terminos.json.
 */
const SECTIONS: readonly LegalSection[] = [
  { id: "s1" },
  { id: "s2", items: 5 },
  { id: "s3", items: 5 },
  { id: "s4", items: 6 },
  { id: "s5", items: 5 },
  { id: "s6", items: 4 },
  { id: "s7", items: 5 },
  { id: "s8", items: 4 },
  { id: "s9" },
  { id: "s10", items: 4 },
  { id: "s11" },
  { id: "s12", items: 4 },
  { id: "s13" },
  { id: "s14" },
  { id: "s15" },
];

export function TerminosPage() {
  return (
    <LegalDoc
      ns="routes-terminos"
      sections={SECTIONS}
      crossLink={{ to: "/privacidad", labelKey: "routes-terminos.see_privacy" }}
    />
  );
}
