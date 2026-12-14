/**
 * Unit tests for official-docs parsers (fixture-driven, no network).
 */
import { describe, expect, test } from "bun:test";
import { parseHtiIpcDec, parseBlzCpiAnnual, parseGuyCpiDecYoy, parseGuyGdpGrowth } from "../parsers";

const HTI_FIXTURE = `
<div id="ipc_table" class="tab-pane">
<table id="table_ipc"><thead><tr><th>Année</th><th>Dates</th><th>Global</th></tr></thead>
<tbody>
<tr><td>2025</td><td>Déc. 25</td><td>25.0</td><td>27.3</td><td>21.5</td></tr>
<tr><td>2025</td><td>Nov. 25</td><td>28.3</td><td>30.7</td><td>24.8</td></tr>
<tr><td>2024</td><td>Déc. 24</td><td>28.5</td><td>29.5</td><td>27.0</td></tr>
<tr><td>2020</td><td>Déc. 20</td><td>19.2</td><td>19.1</td><td>19.3</td></tr>
</tbody></table></div>`;

const BLZ_FIXTURE = `
Annual Inflation Rate3:
The national annual inflation rate for the year 2025 was 1.1 percent.
The annual inflation rate for 2025 measures the percent change in the average CPI
`;

describe("parseHtiIpcDec", () => {
  test("keeps only December Global prints", () => {
    const r = parseHtiIpcDec(HTI_FIXTURE, "https://www.ihsi.gouv.ht/");
    expect(r.points).toEqual([
      { year: 2020, value: 19.2, month: "Déc. 20" },
      { year: 2024, value: 28.5, month: "Déc. 24" },
      { year: 2025, value: 25.0, month: "Déc. 25" },
    ]);
  });

  test("drops a December row that copies the previous December's components", () => {
    const html = `
<table id="table_ipc"><tbody>
<tr><td>2023</td><td>Déc. 23</td><td>48.3</td><td>40.9</td><td>60.2</td></tr>
<tr><td>2022</td><td>Déc. 22</td><td>48.3</td><td>40.9</td><td>60.2</td></tr>
</tbody></table>`;
    const r = parseHtiIpcDec(html, "https://www.ihsi.gouv.ht/");
    expect(r.points).toEqual([{ year: 2022, value: 48.3, month: "Déc. 22" }]);
  });
});

describe("parseBlzCpiAnnual", () => {
  test("extracts year and annual %", () => {
    const r = parseBlzCpiAnnual(BLZ_FIXTURE, "https://sib.org.bz/wp-content/uploads/CPI_2025-12.pdf");
    expect(r.points).toEqual([{ year: 2025, value: 1.1 }]);
  });
});

describe("parseGuyCpiDecYoy", () => {
  test("reads Dec YoY from ALL ITEMS strip", () => {
    const html = `<p>INFLATION/DEFLATION 2018 2019 2020 2021 2022 2023 2024 2025 2025 DEC'25/NOV'25 DEC'25/DEC'24
ALL ITEMS 117.08 119.51 120.65 127.49 136.72 139.43 143.51 147.60 147.05 -0.4 2.5</p>`;
    const r = parseGuyCpiDecYoy(
      html,
      "https://statisticsguyana.gov.gy/subjects/price-indices/consumer-price-index-georgetown-guyana-december-2025/",
    );
    expect(r.points).toEqual([{ year: 2025, value: 2.5 }]);
  });

  test("reads Dec YoY from prose", () => {
    const html = `<p>In December 2025 the All Items index increased by 2.5 percent when compared to December 2024.</p>`;
    const r = parseGuyCpiDecYoy(
      html,
      "https://statisticsguyana.gov.gy/subjects/price-indices/consumer-price-index-georgetown-guyana-december-2025/",
    );
    expect(r.points).toEqual([{ year: 2025, value: 2.5 }]);
  });
});

describe("parseGuyGdpGrowth", () => {
  test("aligns GDP purchaser row to year header", () => {
    const html = `
<tr><th data-original-value="2007">2007</th><th data-original-value="2024">2024</th><th data-original-value="2025">2025</th></tr>
<tr><th data-original-value="GDP at purchaser prices">GDP</th>
<th data-original-value="7.2%">7.2%</th>
<th data-original-value="43.8%">43.8%</th>
<th data-original-value="19.3%">19.3%</th></tr>`;
    const r = parseGuyGdpGrowth(html, "https://statisticsguyana.gov.gy/…");
    expect(r.points).toEqual([
      { year: 2007, value: 7.2 },
      { year: 2024, value: 43.8 },
      { year: 2025, value: 19.3 },
    ]);
  });
});
