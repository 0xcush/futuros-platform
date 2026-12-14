import { srcMeta, type SourceModule } from "./_shared";

/**
 * OCDS public procurement — one registry entry covering ten national
 * procurement publishers that emit the Open Contracting Data Standard.
 *
 * The numbers are not downloaded, they are folded: for eight countries Futuros
 * streams the OCP Data Registry's per-year `csv.tar.gz` bulk file, reads only
 * the `awards` / `awards_suppliers` / `contracts` members and aborts the
 * transfer; Colombia comes from three Socrata aggregate queries per year against
 * SECOP II and Argentina from the single CKAN "Adjudicaciones" file. The
 * publishers, verbatim from each publication's schema.org metadata, are
 * SEFIN (HND), ARCE (URY), DGCP (DOM), OECE (PER), SERCOP (ECU), Guatecompras /
 * MINFIN (GTM), DNCP (PRY), Compras Públicas do Governo Federal (BRA), Colombia
 * Compra Eficiente (COL) and la Oficina Nacional de Contrataciones (ARG).
 *
 * Licence posture: permissive but mixed — CC BY 4.0 for BRA/GTM/HND/PER/PRY/ARG,
 * CC BY 3.0 EC for ECU, ODC-ODbL for DOM, the gub.uy ARCE open-data licence for
 * URY and CC BY-SA 4.0 for COL. Recorded as `share-alike`, the strictest leg
 * present (ODbL and CC BY-SA both carry a copyleft obligation); whoever owns the
 * licence-posture gate should treat any Colombian or Dominican derivative as
 * share-alike.
 */
export const SOURCES: SourceModule["SOURCES"] = {
  OCDS_PROCUREMENT: srcMeta({
    key: "OCDS_PROCUREMENT",
    acronym: "OCDS",
    full: "Open Contracting Data Standard · portales nacionales de compra pública (Registro de Datos de la Open Contracting Partnership)",
    agency:
      "Open Contracting Partnership (registro y validación) sobre las publicaciones oficiales de SEFIN (Honduras), ARCE (Uruguay), DGCP (República Dominicana), OECE (Perú), SERCOP (Ecuador), Guatecompras–Ministerio de Finanzas Públicas (Guatemala), DNCP (Paraguay), Compras Públicas do Governo Federal (Brasil), SECOP II–Colombia Compra Eficiente (Colombia) y la Oficina Nacional de Contrataciones (Argentina)",
    jurisdiction:
      "Diez de los 25 países Futuros: ARG BRA COL DOM ECU GTM HND PER PRY URY",
    url_root: "https://data.open-contracting.org/",
    cadence:
      "El registro recolecta cada publicador mensualmente (los archivos por año usados aquí se re-generan en cada recolección); los portales nacionales publican a diario o en tiempo real. El año en curso siempre está incompleto y por eso nunca se ingiere.",
    cadence_en:
      "The registry re-collects each publisher monthly (the per-year files used here are regenerated on each collection); the national portals publish daily or in real time. The current year is always partial and is therefore never ingested.",
    cadence_pt:
      "O registro recoleta cada publicador mensalmente (os arquivos anuais usados aqui são regerados a cada coleta); os portais nacionais publicam diariamente ou em tempo real. O ano corrente está sempre incompleto e por isso nunca é ingerido.",
    methodology:
      "Cada portal publica sus adjudicaciones en el estándar OCDS. Futuros lee en streaming solo los miembros awards/awards_suppliers/contracts de los archivos anuales del registro (Colombia vía consultas agregadas a SECOP II, Argentina vía el archivo de Adjudicaciones de COMPR.AR) y calcula cuatro agregados: número de contratos adjudicados, valor adjudicado sobre el PIB nominal en la misma moneda local (Banco Mundial NY.GDP.MKTP.CN), índice Herfindahl-Hirschman de proveedores y participación de los diez mayores. No existe conversión a dólares en la fuente, así que no se convierte: las filas en moneda extranjera se excluyen del numerador y el valor bruto en moneda local nunca se grafica entre países. Cada publicador cubre una porción distinta del Estado — Argentina solo bienes y servicios federales, Honduras solo el gobierno central (SEFIN), Colombia solo SECOP II — de modo que los indicadores miden lo que pasa por esa plataforma, no la compra pública total. La concentración se suprime cuando menos del 70% del valor adjudicado tiene proveedor identificado (esto excluye a ONCAE-Honduras y a Panamá) y Uruguay solo aporta conteos porque ARCE no publica montos. Chile, México, Costa Rica y Bolivia quedan fuera por falta de una superficie nacional comparable y sin credenciales.",
    methodology_en:
      "Each portal publishes its awards in the OCDS standard. Futuros streams only the awards/awards_suppliers/contracts members of the registry's per-year bulk files (Colombia through aggregate SECOP II queries, Argentina through the COMPR.AR awards file) and computes four aggregates: number of awarded contracts, awarded value over nominal GDP in the same local currency (World Bank NY.GDP.MKTP.CN), a Herfindahl-Hirschman index of suppliers, and the share held by the ten largest. There is no dollar conversion in the source, so none is invented: foreign-currency rows are excluded from the numerator and raw local-currency totals are never charted across countries. Each publisher covers a different slice of the state — Argentina federal goods and services only, Honduras central government only (SEFIN), Colombia SECOP II only — so the indicators measure what flows through that platform, not total public procurement. Concentration is suppressed where under 70% of awarded value carries an identified supplier (this excludes ONCAE-Honduras and Panama), and Uruguay contributes counts only because ARCE publishes no amounts. Chile, Mexico, Costa Rica and Bolivia are out for lack of a comparable keyless national surface.",
    methodology_pt:
      "Cada portal publica suas adjudicações no padrão OCDS. A Futuros lê em streaming apenas os membros awards/awards_suppliers/contracts dos arquivos anuais do registro (Colômbia via consultas agregadas ao SECOP II, Argentina via o arquivo de Adjudicaciones do COMPR.AR) e calcula quatro agregados: número de contratos adjudicados, valor adjudicado sobre o PIB nominal na mesma moeda local (Banco Mundial NY.GDP.MKTP.CN), índice Herfindahl-Hirschman de fornecedores e participação dos dez maiores. Não há conversão para dólares na fonte, e nenhuma é inventada: as linhas em moeda estrangeira são excluídas do numerador e o valor bruto em moeda local nunca é comparado entre países. Cada publicador cobre uma fatia distinta do Estado — Argentina apenas bens e serviços federais, Honduras apenas o governo central (SEFIN), Colômbia apenas SECOP II — de modo que os indicadores medem o que passa por essa plataforma, não a compra pública total. A concentração é suprimida quando menos de 70% do valor adjudicado tem fornecedor identificado (isso exclui ONCAE-Honduras e o Panamá), e o Uruguai contribui apenas com contagens porque a ARCE não publica montantes. Chile, México, Costa Rica e Bolívia ficam de fora por falta de uma superfície nacional comparável e sem credenciais.",
    tier: "primary",
    license: "share-alike",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [["ocds-", "OCDS_PROCUREMENT"]];
