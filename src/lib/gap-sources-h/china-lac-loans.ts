import { srcMeta, type SourceModule } from "../gap-sources-e/_shared";

/**
 * Chinese Loans to Latin America and the Caribbean Database (Myers & Gallagher;
 * BU Global Development Policy Center + Inter-American Dialogue).
 *
 * `url_root` is the Dialogue's database landing page. Citations deep-link to the
 * per-country panel of the live MapLists app (`#/Policy/country/<slug>`), which
 * is strictly more specific. No explicit license is published; the authors ask
 * to be cited, so the posture is `cite-only`.
 */
export const SOURCES: SourceModule["SOURCES"] = {
  BU_CHINA_LAC: srcMeta({
    key: "BU_CHINA_LAC",
    acronym: "BU GDP · China-LAC",
    full: "Chinese Loans to Latin America and the Caribbean Database",
    agency: "Boston University Global Development Policy Center / Inter-American Dialogue",
    jurisdiction: "América Latina y el Caribe (13 de los 25 países Futuros con préstamos registrados)",
    url_root: "https://thedialogue.org/china-latin-america-finance-databases/",
    cadence: "Edición anual (edición 2024 = préstamos 2005-2023).",
    cadence_en: "Annual edition (2024 edition = loans 2005-2023).",
    cadence_pt: "Edição anual (edição 2024 = empréstimos 2005-2023).",
    methodology:
      "Registro préstamo por préstamo de los créditos soberanos del China Development Bank (CDB) y del Export-Import Bank of China (CHEXIM) a gobiernos y empresas estatales de la región, compilado por Myers y Gallagher con anuncios oficiales, prensa y contratos. Futuros suma los montos comprometidos (USD millones corrientes) por país desde su primer préstamo hasta el último año de la edición, en total y solo para el tipo Infraestructura. Es un acervo de compromisos, no deuda pendiente: la base no registra desembolsos ni amortizaciones. Los países sin préstamos registrados no tienen serie (nunca cero), por lo que el valor regional es el promedio entre países prestatarios. Antigua y Barbuda, Bahamas, Barbados, Dominica y Granada quedan fuera del conjunto Futuros.",
    methodology_en:
      "A loan-by-loan register of sovereign lending by the China Development Bank (CDB) and the Export-Import Bank of China (CHEXIM) to governments and state-owned enterprises in the region, compiled by Myers and Gallagher from official announcements, press and contract documents. Futuros sums committed amounts (current USD millions) per country from its first loan through the edition's last year, in total and for the Infrastructure type only. This is a stock of commitments, not outstanding debt: the database records no disbursements or repayments. Countries with no recorded loan have no series (never zero), so the regional value is the mean among borrowing countries. Antigua and Barbuda, the Bahamas, Barbados, Dominica and Grenada fall outside the Futuros set.",
    methodology_pt:
      "Registro empréstimo a empréstimo dos créditos soberanos do China Development Bank (CDB) e do Export-Import Bank of China (CHEXIM) a governos e empresas estatais da região, compilado por Myers e Gallagher a partir de anúncios oficiais, imprensa e documentos contratuais. A Futuros soma os valores comprometidos (USD milhões correntes) por país desde o primeiro empréstimo até o último ano da edição, no total e apenas para o tipo Infraestrutura. É um estoque de compromissos, não dívida pendente: a base não registra desembolsos nem amortizações. Países sem empréstimos registrados não têm série (nunca zero), então o valor regional é a média entre países tomadores. Antígua e Barbuda, Bahamas, Barbados, Dominica e Granada ficam fora do conjunto Futuros.",
    tier: "secondary",
    license: "cite-only",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [
  ["bu-china-lac-infra-", "BU_CHINA_LAC"],
  ["bu-china-lac-cum-", "BU_CHINA_LAC"],
  ["bu-china-lac-", "BU_CHINA_LAC"],
];
