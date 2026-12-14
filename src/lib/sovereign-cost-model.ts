// Gap-based sovereign-AI cost model. Behavior matches the 2026-09-30 study
// model (costCountry / costRegional). Do not retune coefficients here.

export interface Bilingual { es: string; en: string }

export interface CitedValue {
  value: number | null
  year?: number | null
  source_name?: string
  source_url?: string
  note?: string
}

export interface LayerScore {
  layer: string
  score: number
  rationale_es?: string
  rationale_en?: string
}

export interface Instrument {
  status?: string
  name?: string
  url?: string
  year?: number | null
  detail?: string
  authority?: string
  law_year?: number | null
}

export interface ProjectItem {
  name?: string
  type?: string
  status?: string
  size?: string
  year?: number | null
  source_url?: string
  investment_usd_m?: number | null
}

export interface CostCountry {
  iso3: string
  name_es: string
  name_en?: string
  landlocked?: boolean
  is_sids?: boolean
  profile_pass?: string | false | null
  inputs: Record<string, CitedValue | undefined>
  qualitative?: {
    ai_strategy?: Instrument
    ai_law?: Instrument
    data_protection?: Instrument & { status?: string }
    data_localization?: string
    national_llm_efforts?: string[]
    latamgpt_participant?: boolean
    hyperscaler_presence?: string[]
    key_projects?: ProjectItem[]
    public_hpc_systems?: string[]
    critical_minerals?: string
    semiconductor_assets?: string
    indigenous_languages_note?: string
    geopolitical_exposure?: string
  }
  layer_maturity?: LayerScore[]
  summary_es?: string
  summary_en?: string
  binding_constraints_es?: string[]
  binding_constraints_en?: string[]
  strategic_assets_es?: string[]
  strategic_assets_en?: string[]
  sources?: { name?: string; url?: string }[]
}

export interface TierSpec {
  gpus_per_million: number
  gpu_floor: number
  gov_cloud_floor_mw: number
  gov_cloud_mw_per_million: number
  dedicated_clean_share: number
  cable_target: number
  ixp_target: number
  inclusion: boolean
  inclusion_target_pct: number
  data_fixed_usd: number
  data_usd_per_capita: number
  model_program_capex: number
  model_team_fte: number
  model_label: Bilingual
  phd_floor: number
  phd_per_million: number
  upskill_usd_per_capita: number
  institution_scale: number
}

export interface CostParams {
  tiers: Record<string, TierSpec>
  usd_per_gpu_allin: number
  kw_per_gpu: number
  maintenance_pct: number
  gpu_life_years: number
  refresh_price_factor: number
  capex_mw_ai: number
  capex_mw_tier3: number
  capex_mw_modular: number
  opex_nonenergy_mw_yr: number
  pue: number
  utilization: number
  capex_clean_usd_kw: number
  capex_bess_usd_kwh: number
  clean_cf: number
  firming_hours: number
  gen_om_pct: number
  default_tariff: number
  grid_threshold_share: number
  grid_reinforce_usd_per_mw: number
  terrestrial_route_usd: number
  cable_branch_sids_usd: number
  cable_new_system_share_usd: number
  ixp_setup_usd: number
  ixp_opex_usd: number
  usd_per_new_user: number
  ml_salary_usd: number
  salary_loading: number
  phd_fellowship_usd: number
  ai_authority_opex: Record<string, number>
  dpa_opex: Record<string, number>
  csirt_opex: Record<string, number>
  soc_build_capex: Record<string, number>
  existing_institution_uplift: number
  risk_free: number
  dfi_rate: number
  dfi_share: number
  default_spread_bps: number
  horizon_years: number
  pool_hw_discount: number
  pool_dc_discount: number
  pue_hub: number
  hub_energy_usd_mwh: number
  regional_model_multiplier: number
}

export interface CostNote { es: string; en: string }
export interface CostLine { capex: number; opex: number; notes: CostNote[] }
export interface CostResult {
  iso3: string
  tier: string
  lines: Record<string, CostLine>
  capex: number
  opex: number
  refreshCapex: number
  tco: number
  annual: number
  rate: number
  gpus_target: number
  it_mw: number
  mwh: number
  pct_gdp_annual: number
  usd_per_capita_annual: number
  capex_pct_gdp: number
}

export interface RegionalResult {
  tier: string
  national_tco: number
  pooled_tco: number
  savings: number
  savings_pct: number
  gpus_pooled: number
  hub_mw: number
  national_annual: number
}

export interface ParamMeta {
  path: string
  label: Bilingual
  unit: string
  assumption: boolean
  low?: number | null
  high?: number | null
  note?: Bilingual | string | null
  sources?: { name?: string; url?: string; title?: string }[]
}

export interface CloudBenchmark {
  usd_per_hour: number
  usd_per_hour_cluster: number
  as_of: string
  source_name: string
  source_url: string
  note_es: string
  note_en: string
}

export interface EarBenchmark {
  source_name: string
  source_url: string
  as_of: string
  group: Record<string, string>
  also: Record<string, string[]>
  note_es: string
  note_en: string
}

export interface Benchmarks {
  cloud_gpu: CloudBenchmark
  ear: EarBenchmark
}

/** Decision figures derived from the cost result plus cited fiscal, grid and license inputs. */
export interface InvestmentCase {
  debtService: number
  operating: number
  expenditurePct: number | null
  expenditureYear: number | null
  expenditureUrl?: string
  revenuePct: number | null
  revenueYear: number | null
  revenueUrl?: string
  educationPct: number | null
  educationYear: number | null
  educationUrl?: string
  healthPct: number | null
  healthYear: number | null
  healthUrl?: string
  rdPct: number | null
  rdYear: number | null
  rdUrl?: string
  balancePctGdp: number | null
  balanceYear: number | null
  balanceUrl?: string
  balanceAfterPctGdp: number | null
  loadPctCapacity: number | null
  capacityYear: number | null
  capacityUrl?: string
  energyPctGeneration: number | null
  generationYear: number | null
  generationUrl?: string
  cloudLowAnnual: number
  cloudHighAnnual: number
  ownPhysicalAnnual: number
  gpusNew: number
  spreadAssumed: boolean
  spreadBps: number
  earGroup: string | null
}

export interface CostStudy {
  meta: { as_of: string; n_countries: number; assumption_params: number; param_count: number }
  benchmarks?: Benchmarks
  params: CostParams
  param_meta: ParamMeta[]
  peers: { label: Bilingual; v: number; src?: string }[]
  semis: {
    rows: { name: Bilingual; detail: Bilingual; cost: string; time: Bilingual; feas: string; feasLabel: Bilingual }[]
    envelope: Bilingual
  }
  findings: Record<string, string[]>
  domain_labels: Record<string, Bilingual>
  countries: CostCountry[]
}

export const TIERS = ["t1", "t2", "t3"] as const
export type TierId = (typeof TIERS)[number]

function v(C: CostCountry, k: string): number | null {
  const f = C.inputs && C.inputs[k]
  return f && typeof f.value === "number" && isFinite(f.value) ? f.value : null
}

function sizeClass(pop: number, gdpBn: number): "large" | "medium" | "small" {
  return gdpBn >= 250 ? "large" : pop < 3 ? "small" : "medium"
}

export function annuity(r: number, n: number): number {
  return r <= 0 ? 1 / n : r / (1 - Math.pow(1 + r, -n))
}

export function financingRate(C: CostCountry, P: CostParams): number {
  const spread = v(C, "sovereign_spread_bps")
  const s = spread != null ? spread : P.default_spread_bps
  const market = P.risk_free + s / 10000
  return P.dfi_share * P.dfi_rate + (1 - P.dfi_share) * market
}

const NOTE_ES = "es"
const NOTE_EN = "en-US"
function fmtN(n: number, locale: string): string {
  return Number(n).toLocaleString(locale)
}

export function costCountry(C: CostCountry, tier: string, P: CostParams): CostResult {
  const T = P.tiers[tier]
  const pop = v(C, "population_m") || 0.1
  const gdpBn = v(C, "gdp_usd_bn") || 1
  const cls = sizeClass(pop, gdpBn)
  const lines: Record<string, CostLine> = {}
  const add = (layer: string, capex: number, opex: number, note?: CostNote) => {
    const l = lines[layer] || (lines[layer] = { capex: 0, opex: 0, notes: [] })
    l.capex += capex
    l.opex += opex
    if (note) l.notes.push(note)
  }

  const target = Math.max(T.gpu_floor, Math.round(pop * T.gpus_per_million))
  const existing = v(C, "sovereign_gpu_count") || 0
  const gpus = Math.max(0, target - existing)
  const gpuCapex = gpus * P.usd_per_gpu_allin
  add("computo", gpuCapex, gpuCapex * P.maintenance_pct, {
    es: `${fmtN(target, NOTE_ES)} GPU objetivo − ${fmtN(existing, NOTE_ES)} existentes = ${fmtN(gpus, NOTE_ES)} nuevas × US$${fmtN(P.usd_per_gpu_allin, NOTE_ES)}`,
    en: `${fmtN(target, NOTE_EN)} target GPUs − ${fmtN(existing, NOTE_EN)} existing = ${fmtN(gpus, NOTE_EN)} new × $${fmtN(P.usd_per_gpu_allin, NOTE_EN)}`,
  })

  const aiMw = target * P.kw_per_gpu / 1000
  const govMw = Math.max(T.gov_cloud_floor_mw, pop * T.gov_cloud_mw_per_million)
  const itMw = aiMw + govMw
  const capexPerMw = itMw < 5 ? P.capex_mw_modular : P.capex_mw_ai
  add("centros_datos", aiMw * capexPerMw + govMw * P.capex_mw_tier3, itMw * P.opex_nonenergy_mw_yr, {
    es: `${itMw.toFixed(1)} MW TI (${aiMw.toFixed(1)} IA + ${govMw.toFixed(1)} nube soberana de gobierno) × US$${(capexPerMw / 1e6).toFixed(1)} M/MW`,
    en: `${itMw.toFixed(1)} IT MW (${aiMw.toFixed(1)} AI + ${govMw.toFixed(1)} sovereign government cloud) × $${(capexPerMw / 1e6).toFixed(1)}M/MW`,
  })

  const mwh = itMw * P.pue * 8760 * P.utilization
  const tariff = v(C, "industrial_tariff_usd_mwh") || P.default_tariff
  const dedicated = T.dedicated_clean_share
  const gridMwh = mwh * (1 - dedicated)
  const dedMwh = mwh * dedicated
  const genMw = dedMwh / (8760 * P.clean_cf)
  const bessMwh = (dedMwh / 8760) * P.firming_hours
  const genCapex = genMw * 1000 * P.capex_clean_usd_kw + bessMwh * 1000 * P.capex_bess_usd_kwh
  add("energia", genCapex, gridMwh * tariff + genCapex * P.gen_om_pct, {
    es: `${fmtN(Math.round(mwh), NOTE_ES)} MWh/año a US$${Math.round(tariff)}/MWh; ${Math.round(dedicated * 100)}% con generación limpia dedicada + baterías`,
    en: `${fmtN(Math.round(mwh), NOTE_EN)} MWh/yr at $${Math.round(tariff)}/MWh; ${Math.round(dedicated * 100)}% from dedicated clean generation + batteries`,
  })
  const capGw = v(C, "installed_capacity_gw")
  if (capGw) {
    const loadShare = (itMw * P.pue) / (capGw * 1000)
    if (loadShare > P.grid_threshold_share) {
      add("energia", itMw * P.pue * P.grid_reinforce_usd_per_mw, 0, {
        es: `carga = ${(loadShare * 100).toFixed(1)}% de la capacidad instalada → refuerzo de red`,
        en: `load = ${(loadShare * 100).toFixed(1)}% of installed capacity → grid reinforcement`,
      })
    }
  }

  const landlocked = !!C.landlocked
  const cables = v(C, "submarine_cables") || 0
  const needCables = Math.max(0, T.cable_target - cables)
  const cableUnit = landlocked ? P.terrestrial_route_usd : (C.is_sids ? P.cable_branch_sids_usd : P.cable_new_system_share_usd)
  const ixps = v(C, "ixps") || 0
  const ixpTarget = Math.max(T.ixp_target, Math.ceil(pop / 25) * (tier === "t3" ? 1 : 0))
  const needIxp = Math.max(0, ixpTarget - ixps)
  add("conectividad", needCables * cableUnit + needIxp * P.ixp_setup_usd, needIxp * P.ixp_opex_usd + needCables * cableUnit * 0.02, {
    es: `${cables} existentes → ${needCables} ${landlocked ? "rutas terrestres" : "cables/ramales"} + ${needIxp} IXP adicionales`,
    en: `${cables} existing → ${needCables} more ${landlocked ? "terrestrial routes" : "cables/branches"} + ${needIxp} more IXPs`,
  })
  if (T.inclusion) {
    const users = v(C, "internet_users_pct")
    const unconnected = users != null ? pop * 1e6 * Math.max(0, (T.inclusion_target_pct - users) / 100) : 0
    add("conectividad", unconnected * P.usd_per_new_user, 0, {
      es: `${fmtN(Math.round(unconnected), NOTE_ES)} personas por conectar hasta ${T.inclusion_target_pct}%`,
      en: `${fmtN(Math.round(unconnected), NOTE_EN)} people to connect to reach ${T.inclusion_target_pct}%`,
    })
  }

  add("datos", T.data_fixed_usd + pop * 1e6 * T.data_usd_per_capita, (T.data_fixed_usd + pop * 1e6 * T.data_usd_per_capita) * 0.15, {
    es: "infraestructura nacional de datos, corpus (incl. lenguas indígenas) y espacios de datos",
    en: "national data infrastructure, corpora (incl. indigenous languages) and data spaces",
  })

  const team = T.model_team_fte
  add("modelos", T.model_program_capex, team * P.ml_salary_usd * P.salary_loading, {
    es: `${team} FTE; ${T.model_label.es}`,
    en: `${team} FTE; ${T.model_label.en}`,
  })

  const phds = Math.max(T.phd_floor, Math.round(pop * T.phd_per_million))
  add("talento", 0, phds * P.phd_fellowship_usd + pop * 1e6 * T.upskill_usd_per_capita, {
    es: `${fmtN(phds, NOTE_ES)} becas doctorales/año + capacitación de servidores públicos`,
    en: `${fmtN(phds, NOTE_EN)} PhD fellowships/yr + public-servant upskilling`,
  })

  const dp = C.qualitative && C.qualitative.data_protection && C.qualitative.data_protection.status
  const dpaFactor = dp === "comprehensive" ? P.existing_institution_uplift : 1
  add("gobernanza", 0, P.ai_authority_opex[cls] * T.institution_scale + P.dpa_opex[cls] * dpaFactor * T.institution_scale, {
    es: `autoridad de IA + autoridad de datos (${cls === "small" ? "país pequeño" : cls === "medium" ? "país mediano" : "país grande"})${dpaFactor < 1 ? "; autoridad de datos existente" : ""}`,
    en: `AI authority + data authority (${cls} country)${dpaFactor < 1 ? "; data authority exists" : ""}`,
  })

  const gci = v(C, "itu_gci_2024_score")
  const gap = gci == null ? 0.6 : Math.max(0.2, (100 - gci) / 100)
  add("seguridad", P.soc_build_capex[cls] * T.institution_scale * (0.5 + gap), P.csirt_opex[cls] * T.institution_scale * (0.5 + gap), {
    es: `CSIRT/SOC para infraestructura crítica de IA (GCI ${gci ?? "s/d"})`,
    en: `CSIRT/SOC for critical AI infrastructure (GCI ${gci ?? "n/a"})`,
  })

  let capex = 0, opex = 0
  for (const k in lines) { capex += lines[k].capex; opex += lines[k].opex }
  const r = financingRate(C, P)
  const H = P.horizon_years
  const refreshes = Math.max(0, Math.ceil(H / P.gpu_life_years) - 1)
  const refreshCapex = gpuCapex * refreshes * P.refresh_price_factor
  const tco = capex + refreshCapex + opex * H
  const annual = (capex + refreshCapex) * annuity(r, H) + opex
  return {
    iso3: C.iso3, tier, lines, capex, opex, refreshCapex, tco, annual, rate: r,
    gpus_target: target, it_mw: itMw, mwh,
    pct_gdp_annual: annual / (gdpBn * 1e9) * 100,
    usd_per_capita_annual: annual / (pop * 1e6),
    capex_pct_gdp: capex / (gdpBn * 1e9) * 100,
  }
}

export function costRegional(countries: CostCountry[], tier: string, P: CostParams): RegionalResult {
  let national = 0, nationalAnnual = 0, gpusPooled = 0
  const perCountry = countries.map((C) => costCountry(C, tier, P))
  const perT1 = countries.map((C) => costCountry(C, "t1", P))
  for (const x of perCountry) { national += x.tco; nationalAnnual += x.annual }
  let t1tco = 0, dataEtc = 0
  const H = P.horizon_years
  for (let i = 0; i < countries.length; i++) {
    const a = perT1[i], b = perCountry[i]
    // Keep T1 node TCO minus national model programs — regional program below replaces them.
    t1tco += a.tco - (a.lines.modelos.capex + a.lines.modelos.opex * H)
    for (const k of ["gobernanza", "seguridad", "datos", "talento", "conectividad"]) {
      dataEtc += (b.lines[k].capex - a.lines[k].capex) + (b.lines[k].opex - a.lines[k].opex) * H
    }
    gpusPooled += Math.max(0, b.gpus_target - a.gpus_target)
  }
  const hubGpuCapex = gpusPooled * P.usd_per_gpu_allin * (1 - P.pool_hw_discount)
  const hubMw = gpusPooled * P.kw_per_gpu / 1000
  const hubDc = hubMw * P.capex_mw_ai * (1 - P.pool_dc_discount)
  const hubMwh = hubMw * P.pue_hub * 8760 * P.utilization
  const hubEnergyOpex = hubMwh * P.hub_energy_usd_mwh
  const hubOpex = hubGpuCapex * P.maintenance_pct + hubMw * P.opex_nonenergy_mw_yr * (1 - P.pool_dc_discount) + hubEnergyOpex
  const regionalModel = P.tiers[tier].model_program_capex * P.regional_model_multiplier
  const regionalModelOpex = P.tiers[tier].model_team_fte * P.regional_model_multiplier * P.ml_salary_usd * P.salary_loading
  const refreshes = Math.max(0, Math.ceil(H / P.gpu_life_years) - 1)
  const pooledCapex = hubGpuCapex * (1 + refreshes * P.refresh_price_factor) + hubDc + regionalModel
  const pooledOpex = hubOpex + regionalModelOpex
  const pooledTco = t1tco + dataEtc + pooledCapex + pooledOpex * H
  return {
    tier, national_tco: national, pooled_tco: pooledTco, savings: national - pooledTco,
    savings_pct: (national - pooledTco) / national * 100, gpus_pooled: gpusPooled, hub_mw: hubMw,
    national_annual: nationalAnnual,
  }
}

function cited(C: CostCountry, key: string): { value: number | null; year: number | null; url?: string } {
  const f = C.inputs?.[key]
  const value = f && typeof f.value === "number" && isFinite(f.value) ? f.value : null
  const year = f && typeof f.year === "number" ? f.year : null
  return { value, year, url: f?.source_url }
}

/** Annual cost as a percent of a budget that is itself a percent of GDP. */
function shareOf(annual: number, gdpBn: number, spendPct: number | null): number | null {
  if (spendPct == null || !(spendPct > 0) || !(gdpBn > 0)) return null
  return annual / ((spendPct / 100) * gdpBn * 1e9) * 100
}

export function investmentCase(C: CostCountry, result: CostResult, P: CostParams, benchmarks: Benchmarks): InvestmentCase {
  const gdpBn = v(C, "gdp_usd_bn") || 0
  const factor = annuity(result.rate, P.horizon_years)
  const debtService = (result.capex + result.refreshCapex) * factor
  const exp = cited(C, "gov_expenditure_pct_gdp")
  const revenue = cited(C, "gov_revenue_pct_gdp")
  const edu = cited(C, "education_spend_pct_gdp")
  const health = cited(C, "health_spend_pct_gdp")
  const rd = cited(C, "rd_pct_gdp")
  const balance = cited(C, "fiscal_balance_pct_gdp")
  const cap = cited(C, "installed_capacity_gw")
  const gen = cited(C, "electricity_generation_twh")
  const existing = v(C, "sovereign_gpu_count") || 0
  const gpusNew = Math.max(0, result.gpus_target - existing)
  const hours = gpusNew * 8760 * P.utilization
  let physicalCapex = 0
  let physicalOpex = 0
  for (const k of ["computo", "centros_datos", "energia"]) {
    const line = result.lines[k]
    if (!line) continue
    physicalCapex += line.capex
    physicalOpex += line.opex
  }
  const spread = v(C, "sovereign_spread_bps")
  return {
    debtService,
    operating: result.opex,
    expenditurePct: shareOf(result.annual, gdpBn, exp.value),
    expenditureYear: exp.year,
    expenditureUrl: exp.url,
    revenuePct: shareOf(result.annual, gdpBn, revenue.value),
    revenueYear: revenue.year,
    revenueUrl: revenue.url,
    educationPct: shareOf(result.annual, gdpBn, edu.value),
    educationYear: edu.year,
    educationUrl: edu.url,
    healthPct: shareOf(result.annual, gdpBn, health.value),
    healthYear: health.year,
    healthUrl: health.url,
    rdPct: shareOf(result.annual, gdpBn, rd.value),
    rdYear: rd.year,
    rdUrl: rd.url,
    balancePctGdp: balance.value,
    balanceYear: balance.year,
    balanceUrl: balance.url,
    balanceAfterPctGdp: balance.value == null ? null : balance.value - result.pct_gdp_annual,
    loadPctCapacity: cap.value != null && cap.value > 0 ? (result.it_mw * P.pue) / (cap.value * 1000) * 100 : null,
    capacityYear: cap.year,
    capacityUrl: cap.url,
    energyPctGeneration: gen.value != null && gen.value > 0 ? result.mwh / (gen.value * 1e6) * 100 : null,
    generationYear: gen.year,
    generationUrl: gen.url,
    cloudLowAnnual: hours * benchmarks.cloud_gpu.usd_per_hour,
    cloudHighAnnual: hours * benchmarks.cloud_gpu.usd_per_hour_cluster,
    ownPhysicalAnnual: (physicalCapex + result.refreshCapex) * factor + physicalOpex,
    gpusNew,
    spreadAssumed: spread == null,
    spreadBps: spread == null ? P.default_spread_bps : spread,
    earGroup: benchmarks.ear.group[C.iso3] ?? null,
  }
}

export function paramAt(P: CostParams, path: string): number | null {
  const cur: unknown = path.split(".").reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined), P)
  return typeof cur === "number" && isFinite(cur) ? cur : null
}
