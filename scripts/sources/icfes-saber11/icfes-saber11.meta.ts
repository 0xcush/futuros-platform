import { srcMeta, type SourceModule } from "../../../src/lib/gap-sources-e/_shared";

/**
 * ICFES Saber 11 · Colombia's national end-of-secondary exam, department means
 * baked by scripts/sources/adm1/bake-icfes.ts (ADM1 series, educacion).
 * Citation ids: `icfes-saber11-global-col-<state-slug>-<year>` and the national
 * anchor `icfes-saber11-global-col-<year>`.
 */
export const SOURCES: SourceModule["SOURCES"] = {
  ICFES: srcMeta({
    key: "ICFES",
    acronym: "ICFES Saber 11",
    full: "Resultados únicos Saber 11 (Instituto Colombiano para la Evaluación de la Educación)",
    agency: "Instituto Colombiano para la Evaluación de la Educación (ICFES), publicado en datos.gov.co",
    jurisdiction: "Colombia (33 departamentos, por ubicación del colegio)",
    url_root: "https://www.datos.gov.co/Educaci-n/Resultados-nicos-Saber-11/kgxf-xxbe",
    cadence:
      "Semestral (calendario A y B); Futuros usa la aplicación de calendario A. Conjunto congelado en datos.gov.co desde 2023-08; último año 2022.",
    cadence_en:
      "Semiannual (calendar A and B); Futuros uses the calendar-A sitting. Frozen on datos.gov.co since 2023-08; latest year 2022.",
    cadence_pt:
      "Semestral (calendário A e B); a Futuros usa a aplicação do calendário A. Congelado no datos.gov.co desde 2023-08; último ano 2022.",
    methodology:
      "Saber 11 es el examen de Estado que presentan los estudiantes al terminar la educación media. Futuros toma el puntaje global (escala 0-500, vigente desde 2014-2) de la aplicación de calendario A y calcula el promedio por departamento del colegio con una consulta agregada en el servidor de datos.gov.co; nunca descarga microdatos. Años publicados: 2014-2017, 2019, 2020 y 2022. No hay datos abiertos de 2018-2 ni 2021-2, y 2023-2025 solo están en DataIcfes; esos años quedan vacíos, sin interpolar. En 2019 y 2022 el portal duplica cada fila: el promedio no cambia y el número de estudiantes se cuenta por identificador distinto. Licencia CC BY-SA 4.0.",
    methodology_en:
      "Saber 11 is Colombia's state exam taken at the end of upper-secondary school. Futuros takes the global score (0-500 scale, in force since 2014-2) from the calendar-A sitting and computes the mean by the school's department with a server-side aggregate query on datos.gov.co; it never downloads microdata. Published years: 2014-2017, 2019, 2020 and 2022. There is no open data for 2018-2 or 2021-2, and 2023-2025 exist only on DataIcfes; those years stay empty, never interpolated. In 2019 and 2022 the portal stores every row twice: the mean is unaffected and the student count uses distinct ids. Licence CC BY-SA 4.0.",
    methodology_pt:
      "O Saber 11 é o exame de Estado da Colômbia ao final do ensino médio. A Futuros usa a pontuação global (escala 0-500, vigente desde 2014-2) da aplicação do calendário A e calcula a média por departamento da escola com uma consulta agregada no servidor do datos.gov.co; nunca baixa microdados. Anos publicados: 2014-2017, 2019, 2020 e 2022. Não há dados abertos de 2018-2 nem 2021-2, e 2023-2025 só estão no DataIcfes; esses anos ficam vazios, sem interpolação. Em 2019 e 2022 o portal duplica cada linha: a média não muda e o número de estudantes é contado por identificador distinto. Licença CC BY-SA 4.0.",
    tier: "primary",
    license: "share-alike",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [["icfes-saber11-", "ICFES"]];
