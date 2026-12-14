/**
 * OpenAlex frontier url_templates must apply the SAME filter the adapter uses
 * to count the value — including primary_topic vs topics, the topic id set,
 * the country field, and publication_year from the citation id.
 */
import { test, expect } from "bun:test";
import { deepLinkFor } from "../source-registry";
import {
  OA_SEMI_TOPICS,
  OA_FRONTIER_AI_TOPICS,
} from "./_helpers";

test("oa_quantum_works deep link uses primary_topic.id + year + authorships.countries", () => {
  const url = deepLinkFor("oa-quantum-works-ecu-2025");
  expect(url).toContain("primary_topic.id:T10682");
  expect(url).not.toContain("topics.id:T10682");
  expect(url).toContain("authorships.countries:EC");
  expect(url).toContain("publication_year:2025");
});

test("oa_frontier_ai_works deep link includes topic OR-list + institutions.country_code + year", () => {
  const url = deepLinkFor("oa-frontier-ai-works-pry-2025");
  expect(url).toContain(`topics.id:${OA_FRONTIER_AI_TOPICS}`);
  expect(url).toContain("institutions.country_code:PY");
  expect(url).toContain("publication_year:2025");
  // Must not be the bare country filter that used to show the whole PY corpus.
  expect(url).not.toMatch(/filter=institutions\.country_code:PY$/);
});

test("oa_semi_works deep link includes the full semiconductor topic OR-list + year", () => {
  const url = deepLinkFor("oa-semi-works-bra-2024");
  expect(url).toContain(`topics.id:${OA_SEMI_TOPICS}`);
  expect(url).toContain("authorships.countries:BR");
  expect(url).toContain("publication_year:2024");
});

test("oa_nuclear engineering vs fusion pick different topic ids and include year", () => {
  const eng = deepLinkFor("oa-nuclear-engineering-works-bra-2024");
  const fus = deepLinkFor("oa-nuclear-fusion-works-bra-2024");
  expect(eng).toContain("topics.id:T10597");
  expect(fus).toContain("topics.id:T10346");
  expect(eng).toContain("authorships.institutions.country_code:BR");
  expect(fus).toContain("authorships.institutions.country_code:BR");
  expect(eng).toContain("publication_year:2024");
  expect(fus).toContain("publication_year:2024");
});
