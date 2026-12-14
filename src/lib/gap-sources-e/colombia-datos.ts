/**
 * Colombia datos.gov.co — MinDefensa homicide victims (Socrata).
 */
import { srcMeta, type SourceModule } from "./_shared";

export const SOURCES: SourceModule["SOURCES"] = {
  COL_DATOS: srcMeta({
    key: "COL_DATOS",
    acronym: "COL datos.gov",
    full: "Colombia · Portal de Datos Abiertos · MinDefensa HOMICIDIO",
    agency: "Ministerio de Defensa Nacional · República de Colombia",
    jurisdiction: "Colombia (serie nacional agregada)",
    url_root: "https://www.datos.gov.co/",
    cadence:
      "Actualización continua del microdato; Futuros agrega sum(cantidad) por año de fecha_hecho y descarta el año calendario en curso (parcial).",
    cadence_en:
      "Continuous microdata updates; Futuros aggregates sum(cantidad) by year of fecha_hecho and drops the current (partial) calendar year.",
    cadence_pt:
      "Atualização contínua do microdado; a Futuros agrega sum(cantidad) por ano de fecha_hecho e descarta o ano civil em curso (parcial).",
    methodology:
      "El dataset Socrata m8fd-ahd9 publica cada víctima de homicidio con fecha, departamento y cantidad. Futuros consulta SoQL `date_extract_y(fecha_hecho), sum(cantidad)` y emite una serie anual nacional. La cita apunta al endpoint JSON del recurso. No se imputan municipios ni se convierten a tasas sin población.",
    methodology_en:
      "Socrata dataset m8fd-ahd9 publishes each homicide victim with date, department and count. Futuros queries SoQL `date_extract_y(fecha_hecho), sum(cantidad)` and emits a national annual series. The citation points at the resource JSON endpoint. Municipalities are not imputed and rates are not derived without population.",
    methodology_pt:
      "O dataset Socrata m8fd-ahd9 publica cada vítima de homicídio com data, departamento e quantidade. A Futuros consulta SoQL `date_extract_y(fecha_hecho), sum(cantidad)` e emite uma série anual nacional. A citação aponta para o endpoint JSON do recurso. Municípios não são imputados e taxas não são derivadas sem população.",
    tier: "primary",
    license: "cc-by",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [["col-datos-", "COL_DATOS"]];
