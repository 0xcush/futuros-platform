import { srcMeta, type SourceModule } from "../../../../src/lib/gap-sources-e/_shared";

/**
 * INEGI DENUE (Directorio Estadístico Nacional de Unidades Económicas).
 *
 * Its own key, DENUE, not the generic INEGI key: the methodology drawer has to
 * say that these are directory counts, not census or survey estimates, and
 * that the shares are Futuros' calculations on INEGI counts. Citation ids are
 * `denue-<stem>-mex-<state-slug>-<year>` (point cells) and
 * `denue-<stem>-serie-mex-<state-slug>-<y0>-<y1>` (series cells), written by
 * scripts/bake-adm1-denue.ts. Each citation links to the per-state bulk zip
 * of the exact edition, never to the download landing.
 */
export const SOURCES: SourceModule["SOURCES"] = {
  DENUE: srcMeta({
    key: "DENUE",
    acronym: "DENUE",
    full: "Directorio Estadístico Nacional de Unidades Económicas (DENUE)",
    agency: "Instituto Nacional de Estadística y Geografía (INEGI), México",
    jurisdiction: "México (32 entidades federativas)",
    url_root: "https://www.inegi.org.mx/app/descarga/?ti=6",
    cadence:
      "Semestral (ediciones de mayo y noviembre); el segmento de establecimientos grandes se actualiza de forma continua y el resto en los operativos censales.",
    cadence_en:
      "Semiannual (May and November editions); the large-establishment segment is updated continuously and the rest during census operations.",
    cadence_pt:
      "Semestral (edições de maio e novembro); o segmento de estabelecimentos grandes é atualizado continuamente e o restante nas operações censitárias.",
    methodology:
      "El DENUE es el directorio de unidades económicas activas de INEGI, con actividad SCIAN a seis dígitos y estrato de personal ocupado por establecimiento. Futuros descarga el CSV masivo por entidad, lo reduce en memoria a conteos por entidad, sector SCIAN a dos dígitos y estrato, y descarta nombres, domicilios y teléfonos antes de guardar nada. Las participaciones (por ejemplo, servicios de información y profesionales, SCIAN 51 y 54) son cálculos de Futuros; el valor nacional es la misma razón sobre la suma de las 32 entidades. Es un directorio: los cambios entre ediciones reflejan la cobertura del registro y no son una tasa de natalidad empresarial. Fuente: INEGI, DENUE.",
    methodology_en:
      "DENUE is INEGI's directory of active business establishments, with a six-digit SCIAN (NAICS-MX) activity code and an employment size band per establishment. Futuros downloads the per-state bulk CSV, reduces it in memory to counts by state, two-digit SCIAN sector and size band, and discards names, addresses and phone numbers before anything is stored. Shares (for example information and professional services, SCIAN 51 and 54) are Futuros' calculations; the national value is the same ratio over the sum of all 32 states. It is a directory: changes between editions reflect register coverage and are not a business birth rate. Source: INEGI, DENUE.",
    methodology_pt:
      "O DENUE é o diretório de unidades econômicas ativas do INEGI, com atividade SCIAN a seis dígitos e faixa de pessoal ocupado por estabelecimento. A Futuros baixa o CSV em massa por estado, reduz em memória a contagens por estado, setor SCIAN a dois dígitos e faixa, e descarta nomes, endereços e telefones antes de armazenar qualquer coisa. As participações (por exemplo, serviços de informação e profissionais, SCIAN 51 e 54) são cálculos da Futuros; o valor nacional é a mesma razão sobre a soma dos 32 estados. É um diretório: mudanças entre edições refletem a cobertura do cadastro e não são uma taxa de natalidade empresarial. Fonte: INEGI, DENUE.",
    tier: "primary",
    license: "open",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [
  ["denue-infoprof-", "DENUE"],
  ["denue-total-", "DENUE"],
  ["denue-micro-", "DENUE"],
  ["denue-manuf-", "DENUE"],
  ["denue-salud-", "DENUE"],
  ["denue-", "DENUE"],
];
