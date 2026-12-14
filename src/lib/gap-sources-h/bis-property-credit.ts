import { srcMeta, type SourceModule } from "../gap-sources-e/_shared";

/**
 * BIS statistics · residential property prices (WS_SPP), total credit (WS_TC)
 * and credit-to-GDP gaps (WS_CREDIT_GAP). Keyless SDMX on stats.bis.org.
 *
 * New key BISSTATS rather than reusing `BIS`: the built-in `BIS` entry in
 * source-registry.ts describes BIS research documents (Innovation Hub, CPMI),
 * not its statistical dataflows, so its methodology would mislabel these
 * figures. Prefixes are flow-specific (never bare `bis-`), so ingest pruning
 * cannot touch `bis-cbpol-*` and the gap rules shadow the built-in `bis-`
 * fallback only for these four namespaces.
 */
export const SOURCES: SourceModule["SOURCES"] = {
  BISSTATS: srcMeta({
    key: "BISSTATS",
    acronym: "BPI · SPP/TC/CG",
    full: "BIS statistics: residential property prices, total credit and credit-to-GDP gaps",
    agency: "Bank for International Settlements (BIS), Basilea",
    jurisdiction: "Global (5 de los 25 países Futuros con serie publicada)",
    url_root: "https://data.bis.org/",
    cadence: "Trimestral; Futuros toma el último trimestre publicado de cada año.",
    cadence_en: "Quarterly; Futuros takes the latest published quarter of each year.",
    cadence_pt: "Trimestral; a Futuros toma o último trimestre publicado de cada ano.",
    methodology:
      "El BPI compila precios reales de vivienda residencial (índice 2010=100, WS_SPP), crédito total al sector privado no financiero y a hogares como % del PIB a valor de mercado ajustado por quiebres (WS_TC) y la brecha crédito/PIB respecto de su tendencia de largo plazo (WS_CREDIT_GAP), a partir de datos de bancos centrales y oficinas estadísticas. En América Latina solo publican Argentina, Brasil, Chile, Colombia, México y Perú (Argentina sin precios de vivienda, Perú sin crédito); el resto se omite, no se imputa. Futuros toma el último trimestre disponible de cada año y cita el CSV SDMX exacto de la serie por país. El ratio de servicio de deuda (WS_DSR) no se publica: solo cubre dos países.",
    methodology_en:
      "The BIS compiles real residential property prices (index 2010=100, WS_SPP), total credit to the private non-financial sector and to households as % of GDP at market value adjusted for breaks (WS_TC), and the credit-to-GDP gap versus its long-run trend (WS_CREDIT_GAP), from central-bank and statistical-office data. In Latin America only Argentina, Brazil, Chile, Colombia, Mexico and Peru publish (Argentina has no property prices, Peru no credit); the rest are omitted, never imputed. Futuros takes the latest available quarter of each year and cites the exact per-country SDMX series CSV. The debt service ratio (WS_DSR) is not published here: it covers only two countries.",
    methodology_pt:
      "O BPI compila preços reais de imóveis residenciais (índice 2010=100, WS_SPP), crédito total ao setor privado não financeiro e às famílias como % do PIB a valor de mercado ajustado por quebras (WS_TC) e o hiato crédito/PIB em relação à sua tendência de longo prazo (WS_CREDIT_GAP), a partir de dados de bancos centrais e institutos de estatística. Na América Latina só publicam Argentina, Brasil, Chile, Colômbia, México e Peru (Argentina sem preços de imóveis, Peru sem crédito); o resto é omitido, nunca imputado. A Futuros toma o último trimestre disponível de cada ano e cita o CSV SDMX exato da série por país. O índice de serviço da dívida (WS_DSR) não é publicado: cobre só dois países.",
    tier: "primary",
    license: "cc-by",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [
  ["bis-spp-", "BISSTATS"],
  ["bis-tchh-", "BISSTATS"],
  ["bis-tc-", "BISSTATS"],
  ["bis-cgap-", "BISSTATS"],
];
