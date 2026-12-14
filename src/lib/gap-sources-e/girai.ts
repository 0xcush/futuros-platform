/**
 * Global Index on Responsible AI (GIRAI).
 */
import { srcMeta, type SourceModule } from "./_shared";

export const SOURCES: SourceModule["SOURCES"] = {
  GIRAI: srcMeta({
    key: "GIRAI",
    acronym: "GIRAI",
    full: "Global Index on Responsible AI (GIRAI) · edición 2024",
    agency: "Global Center on AI Governance / GIRAI consortium",
    jurisdiction: "Global (138 países/jurisdicciones; subconjunto LAC en Futuros)",
    url_root: "https://www.global-index.ai/",
    cadence:
      "Edición 2024 publicada; el sitio oficial exige descarga. Futuros lee CSV espejo estable en Observableusercontent (notebook Fotis Zapantis) con minPoints=1.",
    cadence_en:
      "2024 edition published; official site is download-walled. Futuros reads stable Observableusercontent CSV mirrors (Fotis Zapantis notebook) with minPoints=1.",
    cadence_pt:
      "Edição 2024 publicada; o site oficial exige download. A Futuros lê CSV espelho estável em Observableusercontent (notebook Fotis Zapantis) com minPoints=1.",
    methodology:
      "Tres CSV de la edición 2024 (RAI, gobernanza RAI, derechos humanos) con Country e IndexScore. Futuros mapea nombres → ISO3 del roster de 25, conserva ceros publicados, no inventa años previos (minPoints=1) y cita el deep-link Observable. Proveniencia dual: GIRAI oficial + espejo Observable.",
    methodology_en:
      "Three 2024-edition CSVs (RAI, RAI governance, human rights) with Country and IndexScore. Futuros maps names → ISO3 on the 25-country roster, keeps published zeros, never invents prior years (minPoints=1), and cites the Observable deep-link. Dual provenance: official GIRAI + Observable mirror.",
    methodology_pt:
      "Três CSVs da edição 2024 (RAI, governança RAI, direitos humanos) com Country e IndexScore. A Futuros mapeia nomes → ISO3 do roster de 25, mantém zeros publicados, nunca inventa anos anteriores (minPoints=1) e cita o deep-link Observable. Proveniência dual: GIRAI oficial + espelho Observable.",
    tier: "secondary",
    license: "cite-only",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [
  ["girai-rai-", "GIRAI"],
  ["girai-gov-", "GIRAI"],
  ["girai-hr-", "GIRAI"],
  ["girai-", "GIRAI"],
];
