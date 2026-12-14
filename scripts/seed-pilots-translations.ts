// EN + PT translations for the 24 pilot templates.
// Concise (not literary) — they exist so the demo runs in three languages.
// Brasil-primary pilots get full PT; others fall back to ES at runtime.

export interface Translation {
  name_en?: string;
  pitch_en?: string;
  name_pt?: string;
  pitch_pt?: string;
}

export const TRANSLATIONS: Record<string, Translation> = {
  "ai-cds-rural-bolivia": {
    name_en: "AI clinical decision support for rural hospitals — Bolivia",
    pitch_en: "Clinical decision-support system that helps frontline staff in rural Bolivia with triage, early sepsis detection in maternal care, and TB management. Deployed across 60 SUS hospitals, with data under national jurisdiction, models validated on local cohorts, and a human clinician signing every clinical decision.",
  },
  "renewable-host-llm-py-cl": {
    name_en: "Renewable-hosted LLM compute consortium — Paraguay/Chile",
    pitch_en: "Regional training cluster for open-weight models in Spanish, Portuguese and indigenous languages, hosted between Itaipú (PY) and Atacama (CL). Certified renewable tariff, data under binational jurisdiction, preferential access for LATAM researchers, and public-use commitments for the resulting models.",
  },
  "informal-credit-scoring-co": {
    name_en: "Mobile-first credit scoring with informal-economy data — Colombia",
    pitch_en: "A scoring model that integrates mobile-wallet data, top-ups, public-transport and micro-payments to originate credit for 4M informal workers in Colombia. Auditable models, right of explanation, integration with the formal banking rail, and SFC oversight. Cuts origination cost from US$120 to US$8 per loan.",
  },
  "port-throughput-ai-eclac": {
    name_en: "Real-time port-throughput AI — ECLAC network of 12 ports",
    pitch_en: "Common platform for 12 LATAM ports (Cartagena, Manzanillo, Callao, San Antonio, Santos, etc.) that predicts berthing windows, optimises yard/quay and reduces demurrage by 22%. Data shared under CEPAL governance, open-weight model, US$340M/yr regional logistics savings.",
    name_pt: "IA de otimização portuária em tempo real — Rede ECLAC 12 portos",
    pitch_pt: "Plataforma comum para 12 portos LATAM (Cartagena, Manzanillo, Callao, San Antonio, Santos, etc.) que prevê janelas de atracação, otimiza pátio/cais e reduz demurrage em 22%. Dados compartilhados sob governança CEPAL, modelo open-weight, economia estimada US$340M/ano na cadeia logística regional.",
  },
  "edu-ai-tutor-rural-mx": {
    name_en: "AI tutor in Spanish + indigenous languages for rural secondary education — Mexico",
    pitch_en: "AI tutor accessible on low-end phones for rural secondary students in Mexico (Náhuatl, Maya, Mixteco). SEP-aligned curriculum, offline-first model, verifiable learning assessment, deployed across 4,200 telesecundarias and linked with CONAFE. Improves learning by 0.4σ vs control in the Oaxaca 2024 pilot.",
  },
  "open-source-courts-ar": {
    name_en: "Open justice and judicial-delay prediction — Argentina",
    pitch_en: "Open-source platform that ingests every federal civil case in Argentina, predicts time to resolution, surfaces files in arrears >24 months and publishes a citizen dashboard. Cuts arrears by 18% in the CABA pilot. Does not replace the judge — it is case-management plus transparency. Replicable to 7 LATAM countries.",
  },
  "amazon-deforestation-radar": {
    name_en: "Near-real-time AI deforestation radar — Amazon Basin (8 countries)",
    pitch_en: "Satellite + AI system that detects incipient deforestation in <72h across 7M km² of the Amazon basin (BRA, BOL, COL, ECU, PER, GUY, SUR, VEN). Alerts to prosecutors and indigenous communities, integrated with DETER (INPE) and MAAP. 30-day response commitments. Environmental flagship with geopolitical leverage for COP30 Belém.",
    name_pt: "Radar de IA de desmatamento quase em tempo real — Bacia Amazônica (8 países)",
    pitch_pt: "Sistema satelital + IA que detecta desmatamento incipiente em <72h sobre 7M km² da bacia amazônica (BRA, BOL, COL, ECU, PER, GUY, SUR, VEN). Alertas a procuradorias e comunidades indígenas, integração com DETER (INPE) e MAAP. Compromissos de resposta em 30 dias. Projeto-bandeira com peso geopolítico para a COP30 Belém.",
  },
  "smart-grid-andean": {
    name_en: "Solar microgrids + storage for 800 isolated communities — Andes (PE/BO/EC)",
    pitch_en: "Deployment of 800 solar-plus-storage microgrids with SCADA-AI in communities above 1,000m without grid access in Peru, Bolivia and Ecuador. PPP with local cooperatives, blended finance (CAF + CIF), pro-poor tariffs. Replaces 3,400 community diesel generators.",
  },
  "police-deconfliction-cca": {
    name_en: "Anti-gang intelligence platform with strict safeguards — Northern Central America",
    pitch_en: "Multi-country analysis of criminal networks for Guatemala, Honduras and El Salvador, with human-rights safeguards, judicial oversight and civil-society audit. Not generic predictive policing — strictly deconfliction and financial-network mapping. Co-designed with the IACHR and the UN human-rights office.",
  },
  "tax-ai-revenue-uy": {
    name_en: "Anti-evasion fiscal AI with citizen transparency — Uruguay (replicable model)",
    pitch_en: "Uruguay's DGI deploys AI to detect evasion in high-risk sectors (construction, agriculture, professional services) with a public dashboard of incremental collection by sector. Daily transparency. Reference design for 8 LATAM countries. 12:1 fiscal ROI in 24 months per the MEF 2024 pilot.",
  },
  "language-llm-indigenous": {
    name_en: "Multi-language indigenous LLM (Kichwa/Aymara/Guaraní/Náhuatl) — LATAM",
    pitch_en: "Open-weights model trained on 12 living indigenous languages of LATAM, co-governed with speaker communities. Use cases: legal/health translation, oral preservation, education. No-extraction commitments + linguistic-sovereignty clause. Deployed across public services in PE/BO/EC/MX/PY/GT.",
  },
  "biometric-id-bra-equity": {
    name_en: "Digital identity with equity and right of explanation — Brazil",
    pitch_en: "Federated state-municipal biometric ID with right of explanation, strict opt-out and a public dashboard of error rates by demography. Connects to CadÚnico + SUS + Bolsa Família. Public fairness audit. Cuts time-to-service from 47 days to <72h.",
    name_pt: "Identidade digital com equidade e direito de explicação — Brasil",
    pitch_pt: "Implantação de identidade biométrica federada (estados-municípios) com direito de explicação, opt-out rigoroso e painel público de taxas de erro por demografia. Conecta com CadÚnico + SUS + Bolsa Família. Auditoria pública de fairness. Reduz tempo de acesso a serviços de 47 dias para <72h.",
  },
  "open-procurement-cl": {
    name_en: "Smart anti-collusion public procurement — Chile (OECD-LATAM model)",
    pitch_en: "ChileCompra integrates collusion-detection AI plus real-time public transparency over US$18B/yr in contracts. Detects cartels, conflicts of interest and overpricing. Co-governed with FNE and the Comptroller. Replicable to 5 OECD-LATAM countries. Estimated 6-8% savings on tendered public spend.",
  },
  "youth-employment-bra-mx": {
    name_en: "Youth employment + skills-matching AI platform — Brazil + Mexico",
    pitch_en: "Job-matching platform for 12M NEET youth in Brazil/Mexico with AI-based recognition of non-formal skills and micro-credential certification. Connects with SENAI, CONALEP and formal employers. Commitment of 1M formal placements/yr. Co-financed with LinkedIn Foundation + IDB Lab.",
    name_pt: "Plataforma de emprego juvenil + IA de matching de competências — Brasil + México",
    pitch_pt: "Plataforma de matching de empregos para 12M jovens NEET no Brasil/México com IA de reconhecimento de competências não-formais e certificação micro-credencial. Conecta-se com SENAI, CONALEP e empregadores formais. Compromisso de 1M colocações formais/ano. Cofinanciado com LinkedIn Foundation + BID Lab.",
  },
  "femicide-prevention-net": {
    name_en: "Femicide prevention + response network with AI + civil society — Mexico + Central America",
    pitch_en: "Multi-country prevention platform integrating reports, protective orders, opt-in geolocation of victims, and a shelter network. Co-designed with feminist observatories. Lethal-violence predictive model with human-in-the-loop. Strict safeguards — not predictive policing.",
  },
  "disaster-early-warning-cca": {
    name_en: "Unified climate early-warning system — Central America + Caribbean",
    pitch_en: "Unified platform integrating radar, weather models and community data for early hurricane, flood and landslide warnings in 12 CCA + Caribbean countries. Reaches 28M people via SMS, community radio and app. Cuts disaster mortality by 40% per WMO. Co-financed with the Climate Risk Fund.",
  },
  "digital-twin-water-mx": {
    name_en: "Digital twin of basin for climate-resilient water management — Valley of Mexico",
    pitch_en: "Digital twin of the Lerma-Cutzamala basin with AI for pumping optimisation, leak detection (40% current losses) and scarcity planning. Covers 22M people. Cuts losses to 22% in the SACMEX pilot and unlocks tertiary reuse. Co-governed with CDMX + Edomex + CONAGUA.",
  },
  "ai-clinical-cancer-cl": {
    name_en: "Early cancer detection AI + tele-diagnosis — Chile (FONASA network)",
    pitch_en: "Deployment of screening AI (breast, cervical, lung, colon) across 220 FONASA centres in Chile, connected to pathologists via tele-diagnosis. Cuts time-to-diagnosis from 84 to 12 days. Open-weight model validated on Chilean cohorts. Saves 1,800 lives/yr at steady state.",
  },
  "open-data-mining-pe-cl": {
    name_en: "Mining transparency with AI + civil society — Peru + Chile",
    pitch_en: "Binational Peru-Chile platform integrating royalties, environmental impacts and mining-related social conflicts in real time. AI flags anomalies in environmental reports and patterns of anti-community violence. Co-governed with civil society, ICMM and communities.",
  },
  "epi-surveillance-cca": {
    name_en: "AI-enabled epidemiological surveillance — Central American Health Community",
    pitch_en: "Common platform for surveillance of dengue, chikungunya, Zika and emerging outbreaks in GTM, HND, SLV, NIC, CRI, PAN. Integrates sentinel hospitals + community data + climate. Outbreak detection 4-7 days earlier than current systems. Co-governed with COMISCA + LATAM CDC. Saves 6,000 lives/yr in outbreak scenarios.",
  },
  "credit-cooperative-py-bo": {
    name_en: "Credit cooperative network with AI + lightweight KYC — Paraguay + Bolivia (rural)",
    pitch_en: "Network of 220 rural cooperatives in PY+BO with AI-based credit assessment tailored to agricultural economies, lightweight KYC (national ID + community biometrics) and matching with CAF/IDB Lab. Brings formal credit to 380k rural producers currently dependent on informal lenders charging 80-180% APR.",
  },
  "sovereign-cloud-cone-sur": {
    name_en: "Southern Cone sovereign cloud (UY/CL/AR/BR) with critical-data federation",
    pitch_en: "Federation of Southern Cone sovereign clouds (UY/CL/AR/BR) with shared jurisdiction for sensitive health, education and identity data. Hosted on renewable datacentres, open-stack model, inter-country governance, opt-in by agency. Reduces hyperscaler dependency for critical data.",
  },
  "rural-broadband-meso": {
    name_en: "Rural broadband via NGSO satellite + community fiber — Mesoamerica",
    pitch_en: "Hybrid deployment (LEO + community fiber + 4G fixed-wireless) in 12,000 rural localities across Mexico, Guatemala, Honduras, Nicaragua. PPP with community cooperatives + IDB + CAF. Minimum 25/3 Mbps service to 4.2M people. Cuts rural-urban digital gap by 60%.",
  },
  "ai-ethics-regulator-meso": {
    name_en: "Regional algorithmic-governance authority — Mexico + Central America",
    pitch_en: "Regional authority inspired by CADE (BR) and AEPD (ES) for algorithmic auditing of AI in public services: health, justice, ID, scoring. Mandate to audit, sanction and publish. Co-governed by 7 countries. Built on LATAM legal traditions, not a direct copy of EU AI Act. IACHR commitments.",
  },
};
