// The link-grade primitive is what keeps a homepage from being presented as a
// record deep-link (the ministry screen-share failure mode). Pin all three
// grades against real registry shapes.

import { expect, test } from "bun:test";
import { linkGradeFor } from "./cite-link-grade";

test("a record with its own URL is record-grade regardless of source", () => {
  expect(linkGradeFor("wb-si-pov-gini-arg-2024", "https://data.worldbank.org/indicator/SI.POV.GINI?locations=AR")).toBe("record");
  expect(linkGradeFor("zzz-not-a-source", "https://example.org/x")).toBe("record");
});

test("an empty / hash / whitespace record URL never counts as record-grade", () => {
  expect(linkGradeFor("wb-si-pov-gini-arg-2024", "")).not.toBe("record");
  expect(linkGradeFor("wb-si-pov-gini-arg-2024", "#")).not.toBe("record");
  expect(linkGradeFor("wb-si-pov-gini-arg-2024", "   ")).not.toBe("record");
  expect(linkGradeFor("wb-si-pov-gini-arg-2024", undefined)).not.toBe("record");
});

test("a per-id url_template earns deep-grade without a record URL", () => {
  // World Bank's template derives indicator+country from the id.
  expect(linkGradeFor("wb-si-pov-gini-arg-2024")).toBe("deep");
});

test("a constant url_template (law databases) is portal-grade, not deep", () => {
  // NATLEX/ECOLEX-style templates declare no parameter: `() => "https://…"`.
  // Their instrument records stream real URLs; without one, the reconstruction
  // is a homepage and must not be presented as the record link.
  expect(linkGradeFor("ARG-natlex-ley-24013")).toBe("portal");
  expect(linkGradeFor("MEX-ecolex-lgeepa-1988")).toBe("portal");
  expect(linkGradeFor("MEX-constitucion-1917")).toBe("portal"); // CONSTITUTE
  expect(linkGradeFor("hfi-arg-2023")).toBe("portal"); // HFI
});

test("a source with only url_root is portal-grade", () => {
  // CURATED routes to /metodologia, a landing page, never a record link.
  expect(linkGradeFor("mex-lte-2015")).toBe("portal");
  expect(linkGradeFor("zzz-not-a-source")).toBe("portal");
});
