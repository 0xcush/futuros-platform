import { LegalDoc, type LegalSection } from "@/components/LegalDoc";

/**
 * Route /privacidad — privacy notice for the marketing footer and the login screen.
 * Copy is grounded in the live product (PostHog, chat, forms, data trust) and
 * kept in sync across ES / EN / PT via src/i18n/{es,en,pt}/routes-privacidad.json.
 */
const SECTIONS: readonly LegalSection[] = [
  { id: "s1" },
  { id: "s2", items: 7 },
  { id: "s3", items: 5 },
  { id: "s4", items: 4 },
  { id: "s5", items: 5 },
  { id: "s6", items: 4 },
  { id: "s7", items: 5 },
  { id: "s8" },
  { id: "s9", items: 7 },
  { id: "s10", items: 5 },
  { id: "s11", items: 4 },
  { id: "s12", items: 6 },
  { id: "s13" },
  { id: "s14" },
  { id: "s15" },
];

export function PrivacidadPage() {
  return (
    <LegalDoc
      ns="routes-privacidad"
      sections={SECTIONS}
      crossLink={{ to: "/terminos", labelKey: "routes-privacidad.see_terms" }}
    />
  );
}
