import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  applyCuratedLinkPolicy,
  bareUrlBehindWayback,
  materializeCuratedCountry,
  replaceBareSourceUrl,
} from "./observatory";

const SNAP =
  "https://web.archive.org/web/20250715164900/https://www.onei.gob.cu/sites/default/files/publicaciones/2025-07/03-poblacion_aec2024_0.pdf";
const BARE =
  "https://www.onei.gob.cu/sites/default/files/publicaciones/2025-07/03-poblacion_aec2024_0.pdf";
const DEAD =
  "Enlace muerto hoy (HTTP 500 en onei.gob.cu) y sin captura en Wayback con estado 200. Se conserva la URL y la cifra.";

type Curated = {
  iso3: string;
  indicators: Array<{
    id: string;
    prefix: string;
    source_url: string;
    note?: string;
    link_status?: string;
    series: Array<{ year: number; value: number }>;
    [key: string]: unknown;
  }>;
};

function cubDoc(): Curated {
  return JSON.parse(readFileSync(new URL("./nso/CUB.json", import.meta.url), "utf8")) as Curated;
}

describe("curated NSO link policy", () => {
  test("a pinned snapshot is not nested a second time", () => {
    expect(bareUrlBehindWayback(SNAP)).toBe(BARE);
    const once = replaceBareSourceUrl(BARE, BARE, SNAP);
    expect(once).toBe(SNAP);
    expect(replaceBareSourceUrl(once, BARE, SNAP)).toBe(SNAP);
  });

  test("population citations drop unrepairable; empleo keeps it and loses the dead-link sentence", () => {
    const doc = cubDoc();
    const compact =
      `{"id":"onei-aec-poblacion-cub-2024","url":"${BARE}","link_status":"unrepairable","note":"${DEAD}"}` +
      `{"id":"onei-empleo-cub-2023","url":"https://www.onei.gob.cu/sites/default/files/publicaciones/2024-07/07-empleo-y-salarios.pdf","link_status":"unrepairable","note":"${DEAD}"}`;
    const patched = applyCuratedLinkPolicy(compact, doc.indicators as never, "CUB");
    expect(patched).toContain(SNAP);
    expect(patched).not.toContain(DEAD);
    expect(patched).not.toContain("onei-aec-poblacion-cub-2024\",\"url\":\"" + SNAP + "\",\"link_status\"");
    expect(patched).toContain('"id":"onei-empleo-cub-2023"');
    expect(patched).toContain('"link_status":"unrepairable"');
    expect(patched.match(/unrepairable/g)?.length).toBe(1);
    expect(applyCuratedLinkPolicy(patched, doc.indicators as never, "CUB")).toBe(patched);
  });

  test("spaced and pretty citation rows keep their surrounding bytes", () => {
    const doc = cubDoc();
    const spaced = `{ "id": "onei-aec-poblacion-cub-2024", "url": "${BARE}", "link_status": "unrepairable", "note": "${DEAD}" }`;
    const pretty =
      `{\n    "id": "onei-aec-poblacion-cub-2024",\n    "url": "${BARE}",\n    "link_status": "unrepairable",\n    "note": "${DEAD}"\n  }`;
    expect(applyCuratedLinkPolicy(spaced, doc.indicators as never, "CUB")).toBe(
      `{ "id": "onei-aec-poblacion-cub-2024", "url": "${SNAP}" }`,
    );
    expect(applyCuratedLinkPolicy(pretty, doc.indicators as never, "CUB")).toBe(
      `{\n    "id": "onei-aec-poblacion-cub-2024",\n    "url": "${SNAP}"\n  }`,
    );
  });

  test("Cuba series keep locators, and only empleo stays unrepairable", () => {
    const doc = cubDoc();
    const byId = new Map(doc.indicators.map((ind) => [ind.id, ind]));
    expect(byId.get("onei_cub_poblacion")?.note).toContain("Tabla 3.4");
    expect(byId.get("onei_cub_nacidos_vivos")?.note).toContain("Tabla 3.13");
    expect(byId.get("onei_cub_ocupados")?.note).toContain("Tabla 7.1");
    expect(byId.get("onei_cub_tasa_desocupacion")?.note).toContain("Tabla 7.1");
    expect(byId.get("onei_cub_poblacion")?.note).not.toContain("Enlace muerto");
    expect(byId.get("onei_cub_poblacion")?.source_url).toBe(SNAP);
    expect(byId.get("onei_cub_nacidos_vivos")?.source_url).toBe(SNAP);
    expect(byId.get("onei_cub_poblacion")?.link_status).toBeUndefined();
    expect(byId.get("onei_cub_nacidos_vivos")?.link_status).toBeUndefined();
    expect(byId.get("onei_cub_ocupados")?.link_status).toBe("unrepairable");
    expect(byId.get("onei_cub_tasa_desocupacion")?.link_status).toBe("unrepairable");
    for (const id of ["onei_cub_poblacion", "onei_cub_nacidos_vivos", "onei_cub_ocupados", "onei_cub_tasa_desocupacion"]) {
      expect(byId.get(id)?.note ?? "").not.toContain("—");
    }

    const rows = materializeCuratedCountry(doc as never);
    const poblacion = rows.find((r) => r.spec.id === "onei_cub_poblacion");
    const empleo = rows.find((r) => r.spec.id === "onei_cub_ocupados");
    expect(poblacion?.spec.source_url("CUB")).toBe(SNAP);
    expect((poblacion?.spec as { link_status?: string }).link_status).toBeUndefined();
    expect((empleo?.spec as { link_status?: string }).link_status).toBe("unrepairable");
  });
});
