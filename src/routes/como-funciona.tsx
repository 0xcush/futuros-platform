import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { PageShell } from "@/components/PageShell";
import { useLang, type Lang } from "@/i18n/I18nProvider";
import { COUNTRIES_ALPHA } from "@/data/geographies";
import { PARAMETERS } from "@/data/parameters";
import { countryName, paramName } from "@/lib/localize-geo";
import { parseMultiId } from "@/lib/registry/helpers";
import { deepLinkFor, inferSourceKey, metaForKey } from "@/lib/source-registry";
import {
  PUBLIC_DEMO_SALT,
  contributorId,
  contributorIdPreimage,
  makeReceiptWeb,
  sha256Hex,
  stableStringify,
  verifyReceiptJson,
  type License,
  type PledgeInput,
  type Privacy,
  type VerifyResult,
  type WebReceipt,
} from "@/lib/trust-receipt-web";
import { TRACKS, type Stage, type Status, type TrackId } from "./como-funciona.content";

/**
 * /como-funciona — a technical-but-visual walkthrough of how Futuros captures,
 * verifies, protects and publishes data, built to show partners.
 *
 * Two tracks: (A) public data, from source registry to a cited figure; (B) contributed
 * data, from consent to receipt, ledger and the target privacy architecture (client-side
 * encryption, TEE clean room, compute at source, public signature + external anchoring).
 * Every stage wears a status badge that must match `main` (see como-funciona.content.ts).
 *
 * Nothing here is a mock: the receipt lab recomputes real receipts with the same
 * algorithm as server/trust/ledger.ts (parity-tested), the trace lab resolves real
 * citation ids through the live source registry and citation shards, and the ledger
 * indicator reads GET /api/contribute. All crypto runs locally via Web Crypto.
 */

const UI: Record<Lang, Record<string, string>> = {
  es: {
    crumb: "Cómo funciona",
    title: "Cómo funciona: del dato a la cifra citada",
    kicker: "Arquitectura de datos · recorrido técnico",
    lead: "Cómo capturamos, verificamos, protegemos y publicamos datos, etapa por etapa. Dos recorridos: los datos públicos que alimentan la plataforma y los datos que aportan instituciones al Fideicomiso de Datos. Cada etapa declara si está en producción o es arquitectura objetivo, y los laboratorios ejecutan la criptografía real en tu navegador.",
    kObs: "observaciones publicadas", kCit: "registros de cita", kGeo: "países + agregado regional", kLedger: "ledger del fideicomiso",
    ledgerOn: "configurado", ledgerOff: "sin configurar", ledgerUnknown: "consultando…", ledgerNA: "no disponible", srcIndex: "fuente: /api/v1/index.json", srcLedger: "fuente: GET /api/contribute",
    overview: "Vista general", overviewHint: "Los dos recorridos convergen en un mismo corpus citado. Toca una etapa para ir a su detalle.",
    corpus: "Corpus citado", corpusSub: "UI · API · asistente",
    legend: "Estado de cada etapa",
    s_live: "En producción", s_partial: "Parcial", s_next: "Próxima fase", s_design: "Diseño",
    d_live: "Corre hoy en futuros.xyz.", d_partial: "El código está en producción; falta una dependencia de despliegue.", d_next: "Especificado y secuenciado; no construido.", d_design: "Arquitectura objetivo con tecnologías candidatas; no construido.",
    trackA: "A · Datos públicos", trackB: "B · Datos aportados",
    trackAHint: "De la API de una agencia estadística a una cifra con cita en pantalla.",
    trackBHint: "Del consentimiento de una institución a un recibo verificable y, en la arquitectura objetivo, a cómputo sin ceder los datos.",
    techMode: "Modo técnico", techModeHint: "abre el detalle de todas las etapas",
    showTech: "Ver detalle técnico", hideTech: "Ocultar detalle técnico",
    flow: "Entra → sale", spec: "Especificación", notes: "Notas", can: "Qué puedes verificar o hacer", cannot: "Qué no es posible", refs: "Referencias",
    stagesNav: "Etapas",
    // trace lab
    traceTitle: "Laboratorio · rastrea una cifra", traceHint: "Elige un id de cita real del corpus (o escribe uno). Se descompone con la misma gramática que usa la plataforma, se resuelve contra el registro de fuentes y se busca el registro de cita publicado.",
    traceInput: "citation_id", traceStepParse: "1 · Gramática del id", traceStepSource: "2 · Registro de fuentes", traceStepRecord: "3 · Registro de cita publicado",
    tPrefix: "prefijo + indicador", tIso: "país", tYear: "año", tKey: "SourceKey", tAgency: "agencia", tLicense: "licencia", tCadence: "cadencia", tDeep: "enlace derivado", tTitle: "título", tUrl: "url del registro", tRetrieved: "recuperado", notFound: "No hay un registro con ese id en el shard del país.", loading: "cargando…", noIso: "El id no trae país: los agregados regionales no tienen shard por país.",
    // receipt lab
    rcTitle: "Laboratorio · recalcula un recibo", rcHint: "Llena un compromiso de prueba. Todo se calcula en tu navegador con Web Crypto: nada sale de esta página. El algoritmo es el mismo del servidor, verificado por un test de paridad byte a byte.",
    rcSaltNote: "Sal usada: la sal PÚBLICA de desarrollo. Producción exige una sal secreta, así que estos ids nunca coinciden con los de un recibo real.",
    fEmail: "Email", fTitle: "Título del dataset", fDesc: "Descripción", fLicense: "Licencia", fPrivacy: "Modo de intercambio", fGeo: "País", fPillar: "Pilar", fIndig: "Datos de pueblos indígenas (CARE)", allGeo: "Toda la región", allPillars: "Transversal",
    fHmac: "Firmar como emisor (v2, HMAC-SHA256)", fKey: "Clave HMAC de demostración", newNonce: "Nuevo nonce",
    st1: "① Seudonimización del email", st2: "② Etiqueta de sal", st3: "③ ID de aporte", st4: "④ Cuerpo canónico → receipt_hash", st5: "⑤ Firma del emisor",
    preimage: "preimagen", digest: "SHA-256", result: "resultado",
    verifyTitle: "Verificador independiente", verifyHint: "Pega cualquier recibo (también uno real de /contribuir). Se quita receipt_hash y la firma, se canonicaliza el resto y se recalcula el SHA-256.",
    verifyBtn: "Verificar", tamperBtn: "Alterar un campo (+1 punto)", resetBtn: "Restaurar recibo",
    vOk: "Coincide: el contenido no fue alterado.", vBad: "No coincide: el recibo fue alterado.", vParse: "No es JSON válido.", vMissing: "Falta receipt_hash.", vRecomputed: "hash recalculado",
    atkTitle: "Vista del atacante: por qué la sal debe ser secreta", atkHint: "Con la sal pública, basta una lista de emails candidatos para encontrar a quién pertenece un contributor_id. Con la sal secreta de producción, este ataque no funciona.",
    atkTarget: "contributor_id objetivo", atkCandidates: "emails candidatos (uno por línea)", atkRun: "Probar diccionario", atkHit: "Encontrado", atkMiss: "Ningún candidato coincide.",
    // ledger lab
    lgTitle: "Estado en vivo del ledger", lgOn: "Almacén compartido configurado: los recibos se persisten.", lgOff: "Almacén compartido sin configurar en este despliegue: los recibos se emiten con persisted: false y el registro público está vacío.", lgCount: "aportes en el registro público", lgNA: "No se pudo consultar el endpoint ahora; abre el enlace para ver la respuesta cruda.",
    // closing
    honestTitle: "Lo que no afirmamos hoy",
    honest1: "No recibimos datasets de aportantes por la plataforma: se registra el compromiso y la transferencia se coordina aparte. Por eso hoy no hay datos de aportantes en claro en nuestros sistemas, y tampoco hay cifrado de datasets en producción.",
    honest2: "Los recibos v1 prueban integridad, no quién los emitió. La firma v2 (HMAC) solo la puede verificar el operador. La verificación pública (Ed25519) y el anclaje externo están en diseño.",
    honest3: "El modo de intercambio (sala limpia, cómputo privado) es hoy metadato declarado, no un control técnico.",
    honest4: "Si el almacén compartido no está configurado, los recibos no se persisten; el indicador en vivo de arriba muestra el estado actual.",
    sovTitle: "Postura de soberanía",
    sov: "Los enclaves de hardware (etapa B6) dependen de raíces de confianza de fabricantes estadounidenses. Por eso la arquitectura ofrece siempre una alternativa sin enclave (cómputo en origen, B7), un verificador de atestación de código abierto y un anclaje creíblemente neutral sin token. Ningún eslabón depende de un solo proveedor o país.",
    cta: "Siguientes pasos", ctaContrib: "Registrar un compromiso de datos", ctaOpen: "Descargar el corpus abierto", ctaTrust: "Salud de datos y correcciones", ctaDocs: "Documentación técnica completa",
  },
  en: {
    crumb: "How it works",
    title: "How it works: from raw data to a cited figure",
    kicker: "Data architecture · technical walkthrough",
    lead: "How we capture, verify, protect and publish data, stage by stage. Two tracks: the public data that powers the platform and the data institutions contribute to the Data Trust. Every stage states whether it is in production or target architecture, and the labs run the real cryptography in your browser.",
    kObs: "published observations", kCit: "citation records", kGeo: "countries + regional aggregate", kLedger: "data trust ledger",
    ledgerOn: "configured", ledgerOff: "not configured", ledgerUnknown: "checking…", ledgerNA: "unavailable", srcIndex: "source: /api/v1/index.json", srcLedger: "source: GET /api/contribute",
    overview: "Overview", overviewHint: "Both tracks converge on one cited corpus. Tap a stage to jump to its detail.",
    corpus: "Cited corpus", corpusSub: "UI · API · assistant",
    legend: "Status of each stage",
    s_live: "In production", s_partial: "Partial", s_next: "Next phase", s_design: "Design",
    d_live: "Runs today on futuros.xyz.", d_partial: "The code is in production; a deployment dependency is missing.", d_next: "Specified and sequenced; not built.", d_design: "Target architecture with candidate technologies; not built.",
    trackA: "A · Public data", trackB: "B · Contributed data",
    trackAHint: "From a statistics agency's API to a cited figure on screen.",
    trackBHint: "From an institution's consent to a verifiable receipt and, in the target architecture, to computation without handing over the data.",
    techMode: "Technical mode", techModeHint: "opens every stage's detail",
    showTech: "Show technical detail", hideTech: "Hide technical detail",
    flow: "In → out", spec: "Specification", notes: "Notes", can: "What you can verify or do", cannot: "What is not possible", refs: "References",
    stagesNav: "Stages",
    traceTitle: "Lab · trace a figure", traceHint: "Pick a real citation id from the corpus (or type one). It is parsed with the same grammar the platform uses, resolved against the source registry and looked up in the published citation record.",
    traceInput: "citation_id", traceStepParse: "1 · Id grammar", traceStepSource: "2 · Source registry", traceStepRecord: "3 · Published citation record",
    tPrefix: "prefix + indicator", tIso: "country", tYear: "year", tKey: "SourceKey", tAgency: "agency", tLicense: "license", tCadence: "cadence", tDeep: "derived link", tTitle: "title", tUrl: "record url", tRetrieved: "retrieved", notFound: "No record with that id in the country shard.", loading: "loading…", noIso: "The id carries no country: regional aggregates have no per-country shard.",
    rcTitle: "Lab · recompute a receipt", rcHint: "Fill in a test pledge. Everything is computed in your browser with Web Crypto: nothing leaves this page. The algorithm is the server's own, checked by a byte-for-byte parity test.",
    rcSaltNote: "Salt used: the PUBLIC development salt. Production requires a secret salt, so these ids never match a real receipt.",
    fEmail: "Email", fTitle: "Dataset title", fDesc: "Description", fLicense: "License", fPrivacy: "Sharing mode", fGeo: "Country", fPillar: "Pillar", fIndig: "Indigenous peoples' data (CARE)", allGeo: "Region-wide", allPillars: "Cross-cutting",
    fHmac: "Sign as issuer (v2, HMAC-SHA256)", fKey: "Demo HMAC key", newNonce: "New nonce",
    st1: "① Email pseudonymization", st2: "② Salt label", st3: "③ Contribution ID", st4: "④ Canonical body → receipt_hash", st5: "⑤ Issuer signature",
    preimage: "preimage", digest: "SHA-256", result: "result",
    verifyTitle: "Independent verifier", verifyHint: "Paste any receipt (including a real one from /contribuir). receipt_hash and the signature are stripped, the rest is canonicalized and SHA-256 is recomputed.",
    verifyBtn: "Verify", tamperBtn: "Tamper with a field (+1 point)", resetBtn: "Restore receipt",
    vOk: "Match: the content was not altered.", vBad: "Mismatch: the receipt was altered.", vParse: "Not valid JSON.", vMissing: "receipt_hash is missing.", vRecomputed: "recomputed hash",
    atkTitle: "Attacker's view: why the salt must be secret", atkHint: "With the public salt, a list of candidate emails is enough to find who a contributor_id belongs to. With production's secret salt, this attack does not work.",
    atkTarget: "target contributor_id", atkCandidates: "candidate emails (one per line)", atkRun: "Run dictionary", atkHit: "Found", atkMiss: "No candidate matches.",
    lgTitle: "Live ledger status", lgOn: "Shared store configured: receipts are persisted.", lgOff: "Shared store not configured on this deployment: receipts are issued with persisted: false and the public registry is empty.", lgCount: "contributions in the public registry", lgNA: "The endpoint could not be reached right now; open the link to see the raw response.",
    honestTitle: "What we do not claim today",
    honest1: "We do not receive contributor datasets through the platform: the pledge is recorded and the transfer is coordinated separately. So today there is no contributor plaintext in our systems, and no dataset encryption in production either.",
    honest2: "v1 receipts prove integrity, not who issued them. The v2 signature (HMAC) can only be verified by the operator. Public verification (Ed25519) and external anchoring are in design.",
    honest3: "The sharing mode (clean room, private compute) is declared metadata today, not a technical control.",
    honest4: "If the shared store is not configured, receipts are not persisted; the live indicator above shows the current state.",
    sovTitle: "Sovereignty posture",
    sov: "Hardware enclaves (stage B6) rely on roots of trust from US vendors. That is why the architecture always offers an enclave-free alternative (compute at source, B7), an open-source attestation verifier and a credibly neutral, token-free anchor. No link depends on a single vendor or country.",
    cta: "Next steps", ctaContrib: "Register a data pledge", ctaOpen: "Download the open corpus", ctaTrust: "Data health and corrections", ctaDocs: "Full technical documentation",
  },
  pt: {
    crumb: "Como funciona",
    title: "Como funciona: do dado ao número citado",
    kicker: "Arquitetura de dados · percurso técnico",
    lead: "Como capturamos, verificamos, protegemos e publicamos dados, etapa por etapa. Dois percursos: os dados públicos que alimentam a plataforma e os dados que instituições contribuem para o Fundo Fiduciário de Dados. Cada etapa declara se está em produção ou é arquitetura-alvo, e os laboratórios executam a criptografia real no seu navegador.",
    kObs: "observações publicadas", kCit: "registros de citação", kGeo: "países + agregado regional", kLedger: "ledger do fundo",
    ledgerOn: "configurado", ledgerOff: "não configurado", ledgerUnknown: "consultando…", ledgerNA: "indisponível", srcIndex: "fonte: /api/v1/index.json", srcLedger: "fonte: GET /api/contribute",
    overview: "Visão geral", overviewHint: "Os dois percursos convergem em um mesmo corpus citado. Toque em uma etapa para ir ao detalhe.",
    corpus: "Corpus citado", corpusSub: "UI · API · assistente",
    legend: "Status de cada etapa",
    s_live: "Em produção", s_partial: "Parcial", s_next: "Próxima fase", s_design: "Desenho",
    d_live: "Roda hoje em futuros.xyz.", d_partial: "O código está em produção; falta uma dependência de deploy.", d_next: "Especificado e sequenciado; não construído.", d_design: "Arquitetura-alvo com tecnologias candidatas; não construído.",
    trackA: "A · Dados públicos", trackB: "B · Dados contribuídos",
    trackAHint: "Da API de uma agência estatística a um número com citação na tela.",
    trackBHint: "Do consentimento de uma instituição a um recibo verificável e, na arquitetura-alvo, à computação sem ceder os dados.",
    techMode: "Modo técnico", techModeHint: "abre o detalhe de todas as etapas",
    showTech: "Ver detalhe técnico", hideTech: "Ocultar detalhe técnico",
    flow: "Entra → sai", spec: "Especificação", notes: "Notas", can: "O que você pode verificar ou fazer", cannot: "O que não é possível", refs: "Referências",
    stagesNav: "Etapas",
    traceTitle: "Laboratório · rastreie um número", traceHint: "Escolha um id de citação real do corpus (ou digite um). Ele é decomposto com a mesma gramática da plataforma, resolvido contra o registro de fontes e buscado no registro de citação publicado.",
    traceInput: "citation_id", traceStepParse: "1 · Gramática do id", traceStepSource: "2 · Registro de fontes", traceStepRecord: "3 · Registro de citação publicado",
    tPrefix: "prefixo + indicador", tIso: "país", tYear: "ano", tKey: "SourceKey", tAgency: "agência", tLicense: "licença", tCadence: "cadência", tDeep: "link derivado", tTitle: "título", tUrl: "url do registro", tRetrieved: "recuperado", notFound: "Não há registro com esse id no shard do país.", loading: "carregando…", noIso: "O id não traz país: agregados regionais não têm shard por país.",
    rcTitle: "Laboratório · recalcule um recibo", rcHint: "Preencha um compromisso de teste. Tudo é calculado no seu navegador com Web Crypto: nada sai desta página. O algoritmo é o mesmo do servidor, verificado por um teste de paridade byte a byte.",
    rcSaltNote: "Sal usado: o sal PÚBLICO de desenvolvimento. A produção exige um sal secreto, então estes ids nunca coincidem com os de um recibo real.",
    fEmail: "Email", fTitle: "Título do dataset", fDesc: "Descrição", fLicense: "Licença", fPrivacy: "Modo de compartilhamento", fGeo: "País", fPillar: "Pilar", fIndig: "Dados de povos indígenas (CARE)", allGeo: "Toda a região", allPillars: "Transversal",
    fHmac: "Assinar como emissor (v2, HMAC-SHA256)", fKey: "Chave HMAC de demonstração", newNonce: "Novo nonce",
    st1: "① Pseudonimização do email", st2: "② Rótulo do sal", st3: "③ ID da contribuição", st4: "④ Corpo canônico → receipt_hash", st5: "⑤ Assinatura do emissor",
    preimage: "pré-imagem", digest: "SHA-256", result: "resultado",
    verifyTitle: "Verificador independente", verifyHint: "Cole qualquer recibo (inclusive um real de /contribuir). receipt_hash e a assinatura são removidos, o resto é canonicalizado e o SHA-256 é recalculado.",
    verifyBtn: "Verificar", tamperBtn: "Alterar um campo (+1 ponto)", resetBtn: "Restaurar recibo",
    vOk: "Confere: o conteúdo não foi alterado.", vBad: "Não confere: o recibo foi alterado.", vParse: "Não é JSON válido.", vMissing: "Falta receipt_hash.", vRecomputed: "hash recalculado",
    atkTitle: "Visão do atacante: por que o sal deve ser secreto", atkHint: "Com o sal público, basta uma lista de emails candidatos para descobrir a quem pertence um contributor_id. Com o sal secreto da produção, este ataque não funciona.",
    atkTarget: "contributor_id alvo", atkCandidates: "emails candidatos (um por linha)", atkRun: "Testar dicionário", atkHit: "Encontrado", atkMiss: "Nenhum candidato confere.",
    lgTitle: "Status ao vivo do ledger", lgOn: "Armazenamento compartilhado configurado: os recibos são persistidos.", lgOff: "Armazenamento compartilhado não configurado neste deploy: os recibos são emitidos com persisted: false e o registro público está vazio.", lgCount: "contribuições no registro público", lgNA: "Não foi possível consultar o endpoint agora; abra o link para ver a resposta bruta.",
    honestTitle: "O que não afirmamos hoje",
    honest1: "Não recebemos datasets de contribuintes pela plataforma: o compromisso é registrado e a transferência é coordenada à parte. Por isso hoje não há texto em claro de contribuintes nos nossos sistemas, nem criptografia de datasets em produção.",
    honest2: "Os recibos v1 provam integridade, não quem os emitiu. A assinatura v2 (HMAC) só pode ser verificada pelo operador. A verificação pública (Ed25519) e a ancoragem externa estão em desenho.",
    honest3: "O modo de compartilhamento (sala limpa, computação privada) é hoje metadado declarado, não um controle técnico.",
    honest4: "Se o armazenamento compartilhado não estiver configurado, os recibos não são persistidos; o indicador ao vivo acima mostra o estado atual.",
    sovTitle: "Postura de soberania",
    sov: "Os enclaves de hardware (etapa B6) dependem de raízes de confiança de fabricantes dos EUA. Por isso a arquitetura sempre oferece uma alternativa sem enclave (computação na origem, B7), um verificador de atestação de código aberto e uma âncora crivelmente neutra, sem token. Nenhum elo depende de um único fornecedor ou país.",
    cta: "Próximos passos", ctaContrib: "Registrar um compromisso de dados", ctaOpen: "Baixar o corpus aberto", ctaTrust: "Saúde dos dados e correções", ctaDocs: "Documentação técnica completa",
  },
};

const LICENSES: License[] = ["open", "cc-by", "share-alike", "non-commercial", "cite-only"];
const PRIVACY: Privacy[] = ["open", "aggregates_only", "clean_room", "private_compute"];
const TRACE_PRESETS = ["wb-si-pov-gini-arg-2024", "who-alcohol-percapita-arg-2024", "cepal-agua-potable-bra-2024", "bcb-selic-bra-2025"];
const DOCS_ROOT = "https://docs.futuros.xyz";

const STATUS_TONE: Record<Status, { dot: string; text: string; border: string }> = {
  live: { dot: "bg-[var(--good)]", text: "text-[var(--good)]", border: "border-[var(--good)]/50" },
  partial: { dot: "bg-[var(--warn)]", text: "text-[var(--warn)]", border: "border-[var(--warn)]/50" },
  next: { dot: "bg-[var(--ink-2)]", text: "text-[var(--ink-2)]", border: "border-dashed border-[var(--ink-3)]" },
  design: { dot: "bg-[var(--ink-3)]", text: "text-[var(--ink-3)]", border: "border-dashed border-[var(--ink-3)]" },
};

const trackOf = (hash: string): TrackId => (hash.replace("#", "") === "aportados" ? "aportados" : "publicos");
const stageCode = (track: TrackId, i: number) => `${track === "publicos" ? "A" : "B"}${i + 1}`;

const inputCls = "w-full min-w-0 bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] px-2.5 py-2 text-sm outline-none focus:border-[var(--accent)]";
const monoBox = "font-mono text-[11px] leading-relaxed break-all bg-[var(--bg-soft)] border border-[var(--hairline-2)] rounded-[2px] px-2 py-1.5";

function StatusBadge({ status, t }: { status: Status; t: Record<string, string> }) {
  const tone = STATUS_TONE[status];
  return (
    <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 border rounded-[2px] font-mono text-[10px] uppercase tracking-wider whitespace-nowrap ${tone.border} ${tone.text}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${tone.dot}`} />
      {t[`s_${status}`]}
    </span>
  );
}

function Kpi({ value, label, source, href }: { value: string; label: string; source: string; href: string }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="block min-w-0 border border-[var(--hairline)] rounded-[2px] px-3 py-2.5 hover:border-[var(--accent)]/60 hover:bg-[var(--paper-2)] transition-colors">
      <div className="font-mono text-xl text-[var(--ink)] tabular-nums truncate">{value}</div>
      <div className="text-[var(--ink-2)] text-xs mt-0.5">{label}</div>
      <div className="text-[var(--ink-3)] text-[9px] uppercase tracking-wider font-mono mt-1 truncate">{source}</div>
    </a>
  );
}

/* ───────────────────────── labs ───────────────────────── */

interface CitationRecord { id: string; source?: string; title?: string; url?: string; retrieved_at?: string; year?: number }

function TraceLab({ t, lang }: { t: Record<string, string>; lang: Lang }) {
  const [id, setId] = useState(TRACE_PRESETS[0]!);
  const [rec, setRec] = useState<CitationRecord | null | "loading">("loading");
  const parsed = useMemo(() => parseMultiId(id.trim().toLowerCase()), [id]);
  const key = useMemo(() => inferSourceKey(id.trim().toLowerCase()), [id]);
  const meta = useMemo(() => metaForKey(key), [key]);
  const deep = useMemo(() => deepLinkFor(id.trim().toLowerCase()), [id]);
  const cadence = (lang === "en" ? meta.cadence_en : lang === "pt" ? meta.cadence_pt : undefined) ?? meta.cadence;

  useEffect(() => {
    const iso = parsed.iso3;
    if (!iso) { setRec(null); return; }
    let live = true;
    setRec("loading");
    const handle = window.setTimeout(() => {
      fetch(`/data/citations/${iso}.json`)
        .then((r) => (r.ok ? r.json() : []))
        .then((rows: CitationRecord[]) => { if (live) setRec(rows.find((r) => r.id === id.trim().toLowerCase()) ?? null); })
        .catch(() => { if (live) setRec(null); });
    }, 250);
    return () => { live = false; window.clearTimeout(handle); };
  }, [id, parsed.iso3]);

  const row = (k: string, v: React.ReactNode) => (
    <div className="grid grid-cols-[110px_minmax(0,1fr)] gap-2 py-1 border-t border-[var(--hairline-2)] first:border-t-0">
      <div className="text-[var(--ink-3)] text-[9px] uppercase tracking-wider font-mono pt-0.5">{k}</div>
      <div className="font-mono text-[11px] text-[var(--ink)] break-all min-w-0">{v}</div>
    </div>
  );

  return (
    <LabFrame title={t.traceTitle} hint={t.traceHint}>
      <div className="flex flex-wrap gap-1.5 mb-2">
        {TRACE_PRESETS.map((p) => (
          <button key={p} type="button" onClick={() => setId(p)}
            className={`px-2 py-0.5 text-[11px] font-mono rounded-[2px] border transition-colors ${id === p ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-2)]" : "border-[var(--hairline)] text-[var(--ink-2)] hover:border-[var(--accent)]/40"}`}>
            {p}
          </button>
        ))}
      </div>
      <label className="kicker block mb-1">{t.traceInput}</label>
      <input className={`${inputCls} font-mono`} value={id} onChange={(e) => setId(e.target.value)} spellCheck={false} />
      <div className="grid md:grid-cols-3 gap-2 mt-3">
        <div className="border border-[var(--hairline)] rounded-[2px] p-2.5 min-w-0">
          <div className="kicker mb-1.5">{t.traceStepParse}</div>
          {row(t.tPrefix, parsed.prefix || "·")}
          {row(t.tIso, parsed.iso3 ?? (parsed.isLatam ? "LATAM" : "·"))}
          {row(t.tYear, parsed.year ?? "·")}
        </div>
        <div className="border border-[var(--hairline)] rounded-[2px] p-2.5 min-w-0">
          <div className="kicker mb-1.5">{t.traceStepSource}</div>
          {row(t.tKey, `${key} · ${meta.acronym}`)}
          {row(t.tAgency, meta.agency)}
          {row(t.tLicense, meta.license ?? "open")}
          {row(t.tCadence, cadence)}
          {row(t.tDeep, <a className="text-[var(--cite)] underline decoration-dotted" href={deep} target="_blank" rel="noreferrer">{deep}</a>)}
        </div>
        <div className="border border-[var(--hairline)] rounded-[2px] p-2.5 min-w-0">
          <div className="kicker mb-1.5">{t.traceStepRecord}</div>
          {rec === "loading" ? (
            <div className="text-xs text-[var(--ink-3)]">{t.loading}</div>
          ) : rec ? (
            <>
              {row(t.tTitle, rec.title)}
              {row(t.tUrl, rec.url ? <a className="text-[var(--cite)] underline decoration-dotted" href={rec.url} target="_blank" rel="noreferrer">{rec.url}</a> : "·")}
              {row(t.tRetrieved, rec.retrieved_at?.slice(0, 10) || "·")}
              {row(t.tYear, rec.year ?? "·")}
            </>
          ) : (
            <div className="text-xs text-[var(--ink-3)]">{parsed.iso3 ? t.notFound : t.noIso}</div>
          )}
        </div>
      </div>
    </LabFrame>
  );
}

function LabFrame({ title, hint, children }: { title: string; hint: string; children: React.ReactNode }) {
  return (
    <section className="mt-3 border border-[var(--accent)]/40 rounded-[2px] p-3 md:p-4 bg-[var(--paper)] min-w-0">
      <div className="kicker text-[var(--accent)] mb-1">{title}</div>
      <p className="text-sm text-[var(--ink-2)] mb-3 max-w-[70ch]">{hint}</p>
      {children}
    </section>
  );
}

function Step({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="border-t border-[var(--hairline-2)] pt-2.5 mt-2.5 min-w-0">
      <div className="text-[var(--ink)] text-xs font-medium mb-1.5">{label}</div>
      {children}
    </div>
  );
}

function KV({ k, v, strong }: { k: string; v: string; strong?: boolean }) {
  return (
    <div className="grid grid-cols-[84px_minmax(0,1fr)] gap-2 items-start mb-1">
      <div className="text-[var(--ink-3)] text-[9px] uppercase tracking-wider font-mono pt-1.5">{k}</div>
      <div className={`${monoBox} ${strong ? "text-[var(--accent-2)]" : "text-[var(--ink)]"}`}>{v}</div>
    </div>
  );
}

const DEMO_EMAIL = "datos@instituto.example";

function ReceiptLab({ t, lang }: { t: Record<string, string>; lang: Lang }) {
  const [email, setEmail] = useState(DEMO_EMAIL);
  const [title, setTitle] = useState("Encuesta de hogares 2025");
  const [desc, setDesc] = useState("Agregados departamentales de ingreso y empleo, sin datos personales.");
  const [license, setLicense] = useState<License>("cc-by");
  const [privacy, setPrivacy] = useState<Privacy>("aggregates_only");
  const [geo, setGeo] = useState("CRI");
  const [pillar, setPillar] = useState("");
  const [indigenous, setIndigenous] = useState(false);
  const [sign, setSign] = useState(false);
  const [hmacKey, setHmacKey] = useState("clave-demo-no-usar-en-produccion");
  const [nonce, setNonce] = useState(() => crypto.randomUUID());
  const [issuedAt, setIssuedAt] = useState(() => new Date().toISOString());

  const [preDigest, setPreDigest] = useState("");
  const [receipt, setReceipt] = useState<WebReceipt | null>(null);
  const [verifyText, setVerifyText] = useState("");
  const [verdict, setVerdict] = useState<VerifyResult | null>(null);

  const [atkTarget, setAtkTarget] = useState("");
  const [atkList, setAtkList] = useState(`contacto@ministerio.example\n${DEMO_EMAIL}\nestadistica@banco.example`);
  const [atkResult, setAtkResult] = useState<string | null | undefined>(undefined);

  const countriesAlpha = useMemo(
    () => [...COUNTRIES_ALPHA].sort((a, b) => countryName(a.iso3, lang).localeCompare(countryName(b.iso3, lang), lang)),
    [lang],
  );

  const pledge: PledgeInput = useMemo(() => ({
    email,
    tier: "institution",
    dataset_title: title.trim(),
    dataset_description: desc.trim(),
    geographies: geo ? [geo] : [],
    pillars: pillar ? [pillar] : [],
    license,
    privacy,
    indigenous_data: indigenous,
  }), [email, title, desc, geo, pillar, license, privacy, indigenous]);

  useEffect(() => {
    let live = true;
    void (async () => {
      const [digest, r] = await Promise.all([
        sha256Hex(contributorIdPreimage(email)),
        makeReceiptWeb(pledge, issuedAt, nonce, PUBLIC_DEMO_SALT, sign && hmacKey ? hmacKey : undefined),
      ]);
      if (!live) return;
      setPreDigest(digest);
      setReceipt(r);
      const pretty = JSON.stringify(r, null, 2);
      setVerifyText(pretty);
      setVerdict(await verifyReceiptJson(pretty));
      setAtkTarget((prev) => (prev === "" || prev.startsWith("c_") ? r.contributor_id : prev));
      setAtkResult(undefined);
    })();
    return () => { live = false; };
  }, [pledge, issuedAt, nonce, sign, hmacKey]);

  const runVerify = async (text: string) => setVerdict(await verifyReceiptJson(text));

  const tamper = async () => {
    try {
      const obj = JSON.parse(verifyText) as Record<string, unknown>;
      obj.points = Number(obj.points ?? 0) + 1;
      const next = JSON.stringify(obj, null, 2);
      setVerifyText(next);
      await runVerify(next);
    } catch {
      setVerdict({ ok: false, reason: "parse" });
    }
  };

  const runAttack = async () => {
    const candidates = atkList.split("\n").map((s) => s.trim()).filter(Boolean);
    for (const c of candidates) {
      if ((await contributorId(c)) === atkTarget.trim()) { setAtkResult(c); return; }
    }
    setAtkResult(null);
  };

  const canonical = receipt ? (() => { const { receipt_hash: _h, sig_alg: _a, signature: _s, ...body } = receipt; return stableStringify(body); })() : "";

  return (
    <LabFrame title={t.rcTitle} hint={t.rcHint}>
      <div className="grid md:grid-cols-2 gap-4 min-w-0">
        <div className="min-w-0 space-y-2">
          <Field label={t.fEmail}><input className={inputCls} value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
          <Field label={t.fTitle}><input className={inputCls} value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
          <Field label={t.fDesc}><textarea className={`${inputCls} min-h-[64px]`} value={desc} onChange={(e) => setDesc(e.target.value)} /></Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label={t.fLicense}>
              <select className={inputCls} value={license} onChange={(e) => setLicense(e.target.value as License)}>
                {LICENSES.map((l) => <option key={l} value={l}>{l}</option>)}
              </select>
            </Field>
            <Field label={t.fPrivacy}>
              <select className={inputCls} value={privacy} onChange={(e) => setPrivacy(e.target.value as Privacy)}>
                {PRIVACY.map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
            </Field>
            <Field label={t.fGeo}>
              <select className={inputCls} value={geo} onChange={(e) => setGeo(e.target.value)}>
                <option value="">{t.allGeo}</option>
                {countriesAlpha.map((c) => <option key={c.iso3} value={c.iso3}>{countryName(c.iso3, lang)}</option>)}
              </select>
            </Field>
            <Field label={t.fPillar}>
              <select className={inputCls} value={pillar} onChange={(e) => setPillar(e.target.value)}>
                <option value="">{t.allPillars}</option>
                {PARAMETERS.map((p) => <option key={p.slug} value={p.slug}>{paramName(p.slug, lang)}</option>)}
              </select>
            </Field>
          </div>
          <label className="flex items-center gap-2 text-sm text-[var(--ink-2)]">
            <input type="checkbox" checked={indigenous} onChange={(e) => setIndigenous(e.target.checked)} /> {t.fIndig}
          </label>
          <label className="flex items-center gap-2 text-sm text-[var(--ink-2)]">
            <input type="checkbox" checked={sign} onChange={(e) => setSign(e.target.checked)} /> {t.fHmac}
          </label>
          {sign && <Field label={t.fKey}><input className={`${inputCls} font-mono`} value={hmacKey} onChange={(e) => setHmacKey(e.target.value)} /></Field>}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button type="button" onClick={() => { setNonce(crypto.randomUUID()); setIssuedAt(new Date().toISOString()); }}
              className="px-2 py-0.5 text-[11px] font-mono rounded-[2px] border border-[var(--hairline)] text-[var(--ink-2)] hover:border-[var(--accent)]/40">
              ↻ {t.newNonce}
            </button>
            <span className="font-mono text-[10px] text-[var(--ink-3)] break-all">nonce {nonce}</span>
          </div>
          <p className="text-xs text-[var(--warn)] border-l-2 border-[var(--warn)] pl-2">{t.rcSaltNote}</p>
        </div>

        <div className="min-w-0">
          <Step label={t.st1}>
            <KV k={t.preimage} v={contributorIdPreimage(email)} />
            <KV k={t.digest} v={preDigest} />
            <KV k={t.result} v={receipt?.contributor_id ?? ""} strong />
          </Step>
          <Step label={t.st2}>
            <KV k={t.preimage} v={`salt-version:${PUBLIC_DEMO_SALT}`} />
            <KV k={t.result} v={receipt?.salt_version ?? ""} strong />
          </Step>
          <Step label={t.st3}>
            <KV k={t.result} v={receipt?.contribution_id ?? ""} strong />
          </Step>
          <Step label={t.st4}>
            <div className={`${monoBox} max-h-40 overflow-auto text-[var(--ink-2)] mb-1`}>{canonical}</div>
            <KV k="receipt_hash" v={receipt?.receipt_hash ?? ""} strong />
          </Step>
          {receipt?.signature && (
            <Step label={t.st5}>
              <KV k="signature" v={receipt.signature} strong />
            </Step>
          )}
        </div>
      </div>

      <div className="grid md:grid-cols-2 gap-4 mt-4 min-w-0">
        <div className="min-w-0 border border-[var(--hairline)] rounded-[2px] p-3">
          <div className="kicker mb-1">{t.verifyTitle}</div>
          <p className="text-xs text-[var(--ink-2)] mb-2">{t.verifyHint}</p>
          <textarea className={`${inputCls} font-mono text-[11px] min-h-[180px]`} value={verifyText} spellCheck={false}
            onChange={(e) => setVerifyText(e.target.value)} />
          <div className="flex flex-wrap gap-1.5 mt-2">
            <button type="button" onClick={() => void runVerify(verifyText)} className="px-2.5 py-1 text-[11px] font-mono rounded-[2px] border border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-2)]">{t.verifyBtn}</button>
            <button type="button" onClick={() => void tamper()} className="px-2.5 py-1 text-[11px] font-mono rounded-[2px] border border-[var(--hairline)] text-[var(--ink-2)] hover:border-[var(--bad)]/60">{t.tamperBtn}</button>
            <button type="button" onClick={() => { if (receipt) { const p = JSON.stringify(receipt, null, 2); setVerifyText(p); void runVerify(p); } }} className="px-2.5 py-1 text-[11px] font-mono rounded-[2px] border border-[var(--hairline)] text-[var(--ink-2)] hover:border-[var(--accent)]/40">{t.resetBtn}</button>
          </div>
          {verdict && (
            <div className={`mt-2 text-xs border-l-2 pl-2 ${verdict.ok ? "border-[var(--good)] text-[var(--good)]" : "border-[var(--bad)] text-[var(--bad)]"}`}>
              {verdict.ok ? t.vOk : verdict.reason === "mismatch" ? t.vBad : verdict.reason === "parse" ? t.vParse : t.vMissing}
              {verdict.recomputed && <div className="font-mono text-[10px] text-[var(--ink-2)] break-all mt-0.5">{t.vRecomputed}: {verdict.recomputed}</div>}
            </div>
          )}
        </div>

        <div className="min-w-0 border border-[var(--hairline)] rounded-[2px] p-3">
          <div className="kicker mb-1">{t.atkTitle}</div>
          <p className="text-xs text-[var(--ink-2)] mb-2">{t.atkHint}</p>
          <Field label={t.atkTarget}><input className={`${inputCls} font-mono text-[11px]`} value={atkTarget} onChange={(e) => setAtkTarget(e.target.value)} /></Field>
          <div className="mt-2" />
          <Field label={t.atkCandidates}><textarea className={`${inputCls} font-mono text-[11px] min-h-[84px]`} value={atkList} onChange={(e) => setAtkList(e.target.value)} /></Field>
          <button type="button" onClick={() => void runAttack()} className="mt-2 px-2.5 py-1 text-[11px] font-mono rounded-[2px] border border-[var(--hairline)] text-[var(--ink-2)] hover:border-[var(--bad)]/60">{t.atkRun}</button>
          {atkResult !== undefined && (
            <div className={`mt-2 text-xs border-l-2 pl-2 ${atkResult ? "border-[var(--bad)] text-[var(--bad)]" : "border-[var(--good)] text-[var(--good)]"}`}>
              {atkResult ? `${t.atkHit}: ${atkResult}` : t.atkMiss}
            </div>
          )}
        </div>
      </div>
    </LabFrame>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block min-w-0">
      <span className="kicker block mb-1">{label}</span>
      {children}
    </label>
  );
}

function LedgerLab({ t, ledger }: { t: Record<string, string>; ledger: LedgerState }) {
  const on = ledger.configured === true;
  const unknown = ledger.configured === null;
  return (
    <section className="mt-3 border border-[var(--hairline)] rounded-[2px] p-3 min-w-0 flex flex-wrap items-start gap-3">
      <span className={`mt-1.5 w-1.5 h-1.5 rounded-full shrink-0 ${unknown ? "bg-[var(--ink-3)]" : on ? "bg-[var(--good)]" : "bg-[var(--warn)] animate-pulse"}`} />
      <div className="min-w-0 flex-1">
        <div className="kicker mb-0.5">{t.lgTitle}</div>
        <p className="text-sm text-[var(--ink-2)]">{unknown ? (ledger.checked ? t.lgNA : t.ledgerUnknown) : on ? t.lgOn : t.lgOff}</p>
        {ledger.count !== null && <p className="font-mono text-xs text-[var(--ink)] mt-1">{ledger.count} {t.lgCount}</p>}
        <a href="/api/contribute" target="_blank" rel="noreferrer" className="text-[var(--ink-3)] text-[9px] uppercase tracking-wider font-mono">{t.srcLedger} ↗</a>
      </div>
    </section>
  );
}

/* ───────────────────────── stages ───────────────────────── */

function StageCard({ stage, code, t, lang, open, onToggle, ledger }: {
  stage: Stage; code: string; t: Record<string, string>; lang: Lang; open: boolean; onToggle: () => void; ledger: LedgerState;
}) {
  const c = stage.copy[lang];
  const tone = STATUS_TONE[stage.status];
  const future = stage.status === "next" || stage.status === "design";
  return (
    <article id={stage.id} className="scroll-mt-32 min-w-0">
      <div className={`border rounded-[2px] p-3 md:p-4 min-w-0 ${future ? "border-dashed border-[var(--ink-3)]/60" : "border-[var(--hairline)]"}`}>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <span className={`font-mono text-xs ${tone.text}`}>{code}</span>
          <span className="font-mono text-[var(--ink-3)]" aria-hidden>{stage.glyph}</span>
          <h3 className="text-lg md:text-xl font-medium tracking-tight text-[var(--ink)] min-w-0">{c.title}</h3>
          <StatusBadge status={stage.status} t={t} />
        </div>
        <p className="text-[var(--ink-2)] mt-2 max-w-[75ch]">{c.plain}</p>
        <div className="flex flex-wrap items-center gap-1.5 mt-2.5 font-mono text-[11px]">
          <span className="text-[var(--ink-3)] text-[9px] uppercase tracking-wider">{t.flow}</span>
          <span className="px-1.5 py-0.5 border border-[var(--hairline)] rounded-[2px] text-[var(--ink-2)] break-all">{c.flowIn}</span>
          <span className="text-[var(--ink-3)]">→</span>
          <span className="px-1.5 py-0.5 border border-[var(--accent)]/40 rounded-[2px] text-[var(--accent-2)] bg-[var(--accent-soft)] break-all">{c.flowOut}</span>
        </div>
        <button type="button" onClick={onToggle} aria-expanded={open}
          className="mt-3 font-mono text-[11px] text-[var(--accent)] hover:text-[var(--accent-2)]">
          {open ? "▾" : "▸"} {open ? t.hideTech : t.showTech}
        </button>
        {open && (
          <div className="mt-3 grid lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] gap-4 min-w-0">
            <div className="min-w-0">
              <div className="kicker mb-1.5">{t.spec}</div>
              <dl className="border border-[var(--hairline)] rounded-[2px] divide-y divide-[var(--hairline-2)]">
                {c.spec.map(([k, v]) => (
                  <div key={k} className="grid grid-cols-[minmax(92px,28%)_minmax(0,1fr)] gap-2 px-2.5 py-1.5">
                    <dt className="text-[var(--ink-3)] text-[9px] uppercase tracking-wider font-mono pt-0.5">{k}</dt>
                    <dd className="font-mono text-[11px] text-[var(--ink)] break-words min-w-0">{v}</dd>
                  </div>
                ))}
              </dl>
            </div>
            <div className="min-w-0 space-y-3">
              <div>
                <div className="kicker mb-1.5">{t.notes}</div>
                <ul className="space-y-1.5 text-sm text-[var(--ink-2)]">
                  {c.points.map((p) => <li key={p} className="pl-3 relative before:content-['·'] before:absolute before:left-0 before:text-[var(--ink-3)]">{p}</li>)}
                </ul>
              </div>
              <div className="grid sm:grid-cols-2 gap-2">
                <div className="border-l-2 border-[var(--good)] pl-2">
                  <div className="kicker mb-1">{t.can}</div>
                  {c.can.map((x) => <p key={x} className="text-xs text-[var(--ink-2)]">{x}</p>)}
                </div>
                <div className="border-l-2 border-[var(--bad)] pl-2">
                  <div className="kicker mb-1">{t.cannot}</div>
                  {c.cannot.map((x) => <p key={x} className="text-xs text-[var(--ink-2)]">{x}</p>)}
                </div>
              </div>
              <div>
                <div className="kicker mb-1">{t.refs}</div>
                <div className="flex flex-wrap gap-1.5">
                  {c.refs.map((r) =>
                    r.href.startsWith("/") ? (
                      <Link key={r.href} to={r.href} className="px-2 py-0.5 text-[11px] font-mono rounded-[2px] border border-[var(--hairline)] text-[var(--ink-2)] hover:border-[var(--accent)]/40">{r.label} →</Link>
                    ) : (
                      <a key={r.href} href={r.href} target="_blank" rel="noreferrer" className="px-2 py-0.5 text-[11px] font-mono rounded-[2px] border border-[var(--hairline)] text-[var(--ink-2)] hover:border-[var(--accent)]/40">{r.label} ↗</a>
                    ),
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
      {stage.lab === "trace" && <TraceLab t={t} lang={lang} />}
      {stage.lab === "receipt" && <ReceiptLab t={t} lang={lang} />}
      {stage.lab === "ledger" && <LedgerLab t={t} ledger={ledger} />}
    </article>
  );
}

/** The overview: both tracks as a flow of stage nodes converging on the cited corpus. */
function Overview({ t, lang, onJump }: { t: Record<string, string>; lang: Lang; onJump: (track: TrackId, id: string) => void }) {
  const lane = (track: TrackId) => (
    <div className="min-w-0">
      <div className="kicker mb-1.5">{track === "publicos" ? t.trackA : t.trackB}</div>
      <ol className="flex flex-col md:flex-row md:flex-wrap md:items-stretch gap-1.5">
        {TRACKS[track].map((s, i) => {
          const tone = STATUS_TONE[s.status];
          const future = s.status === "next" || s.status === "design";
          return (
            <li key={s.id} className="flex md:items-center gap-1.5 min-w-0">
              <button type="button" onClick={() => onJump(track, s.id)}
                className={`flex-1 md:flex-none text-left min-w-0 px-2 py-1.5 rounded-[2px] border transition-colors hover:bg-[var(--paper-2)] ${future ? "border-dashed border-[var(--ink-3)]/70" : "border-[var(--hairline)] hover:border-[var(--accent)]/60"}`}>
                <span className="flex items-center gap-1.5">
                  <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${tone.dot}`} />
                  <span className={`font-mono text-[10px] ${tone.text}`}>{stageCode(track, i)}</span>
                  <span className="text-xs text-[var(--ink)] truncate">{s.copy[lang].title}</span>
                </span>
              </button>
              <span className="hidden md:inline text-[var(--ink-3)] font-mono text-xs" aria-hidden>→</span>
            </li>
          );
        })}
        <li className="min-w-0">
          <span className="block px-2 py-1.5 rounded-[2px] border border-[var(--accent)] bg-[var(--accent-soft)]">
            <span className="text-xs text-[var(--accent-2)]">{t.corpus}</span>
            <span className="block font-mono text-[9px] uppercase tracking-wider text-[var(--ink-3)]">{t.corpusSub}</span>
          </span>
        </li>
      </ol>
    </div>
  );
  return (
    <section className="border border-[var(--hairline)] rounded-[2px] p-3 md:p-4 space-y-4 min-w-0">
      <div>
        <div className="kicker">{t.overview}</div>
        <p className="text-sm text-[var(--ink-2)] mt-0.5">{t.overviewHint}</p>
      </div>
      {lane("publicos")}
      {lane("aportados")}
      <div className="border-t border-[var(--hairline-2)] pt-3">
        <div className="kicker mb-1.5">{t.legend}</div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2">
          {(["live", "partial", "next", "design"] as Status[]).map((s) => (
            <div key={s} className="min-w-0">
              <StatusBadge status={s} t={t} />
              <p className="text-xs text-[var(--ink-3)] mt-1">{t[`d_${s}`]}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

interface LedgerState { configured: boolean | null; count: number | null; checked: boolean }

export function ComoFuncionaPage() {
  const { lang } = useLang();
  const t = UI[lang];
  const [track, setTrack] = useState<TrackId>(() => (typeof window === "undefined" ? "publicos" : trackOf(window.location.hash)));
  const [techMode, setTechMode] = useState(false);
  const [opened, setOpened] = useState<Record<string, boolean>>({});
  const [active, setActive] = useState<string>("");
  const [counts, setCounts] = useState<{ observations?: number; citations?: number } | null>(null);
  const [ledger, setLedger] = useState<LedgerState>({ configured: null, count: null, checked: false });
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetch("/api/v1/index.json")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { counts?: { observations?: number; citations?: number } } | null) => { if (d?.counts) setCounts(d.counts); })
      .catch(() => {});
    fetch("/api/contribute")
      .then((r) => r.json())
      .then((d: { configured?: boolean; stats?: { count?: number } }) =>
        setLedger({ configured: typeof d.configured === "boolean" ? d.configured : null, count: d.stats?.count ?? null, checked: true }),
      )
      .catch(() => setLedger({ configured: null, count: null, checked: true }));
  }, []);

  // Keep the track in the hash so a partner link lands on the right walkthrough.
  useEffect(() => {
    const onHash = () => setTrack(trackOf(window.location.hash));
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  const pickTrack = (next: TrackId) => {
    setTrack(next);
    window.history.replaceState(null, "", `#${next}`);
  };

  // Scroll-spy for the stage rail.
  useEffect(() => {
    const els = TRACKS[track].map((s) => document.getElementById(s.id)).filter((e): e is HTMLElement => !!e);
    if (!els.length || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => {
        const vis = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (vis[0]) setActive(vis[0].target.id);
      },
      { rootMargin: "-20% 0px -60% 0px" },
    );
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  }, [track]);

  const jump = (next: TrackId, id: string) => {
    if (next !== track) pickTrack(next);
    window.setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
  };

  const fmt = (n?: number) => (typeof n === "number" ? n.toLocaleString(lang === "en" ? "en-US" : lang === "pt" ? "pt-BR" : "es-ES") : "…");
  const stages = TRACKS[track];

  return (
    <PageShell crumb={t.crumb} width="wide">
      <div className="kicker text-[var(--accent)] mb-2">{t.kicker}</div>
      <h1 className="text-3xl md:text-4xl font-medium tracking-tight mb-3">{t.title}</h1>
      <p className="text-[var(--ink-2)] max-w-[80ch] mb-5">{t.lead}</p>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 mb-5">
        <Kpi value={fmt(counts?.observations)} label={t.kObs} source={t.srcIndex} href="/api/v1/index.json" />
        <Kpi value={fmt(counts?.citations)} label={t.kCit} source={t.srcIndex} href="/api/v1/index.json" />
        <Kpi value="25 + 1" label={t.kGeo} source="/api/v1/geographies.json" href="/api/v1/geographies.json" />
        <Kpi value={ledger.configured === null ? (ledger.checked ? t.ledgerNA : t.ledgerUnknown) : ledger.configured ? t.ledgerOn : t.ledgerOff} label={t.kLedger} source={t.srcLedger} href="/api/contribute" />
      </div>

      <Overview t={t} lang={lang} onJump={jump} />

      <div className="sticky top-[51px] z-20 -mx-4 px-4 md:-mx-6 md:px-6 py-2.5 mt-6 bg-[var(--bg)]/95 backdrop-blur border-b border-[var(--hairline)] flex flex-wrap items-center gap-2">
        {(["publicos", "aportados"] as TrackId[]).map((id) => (
          <button key={id} type="button" onClick={() => pickTrack(id)} aria-pressed={track === id}
            className={`px-2.5 py-1 text-xs font-mono rounded-[2px] border transition-colors ${track === id ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-2)]" : "border-[var(--hairline)] text-[var(--ink-2)] hover:border-[var(--accent)]/40"}`}>
            {id === "publicos" ? t.trackA : t.trackB}
          </button>
        ))}
        <label className="ml-auto flex items-center gap-2 text-xs text-[var(--ink-2)] cursor-pointer">
          <input type="checkbox" checked={techMode} onChange={(e) => { setTechMode(e.target.checked); setOpened({}); }} />
          <span className="font-mono">{t.techMode}</span>
          <span className="hidden sm:inline text-[var(--ink-3)]">· {t.techModeHint}</span>
        </label>
      </div>

      <p className="text-sm text-[var(--ink-2)] mt-4">{track === "publicos" ? t.trackAHint : t.trackBHint}</p>

      <div className="mt-4 grid lg:grid-cols-[180px_minmax(0,1fr)] gap-6 min-w-0" ref={listRef}>
        <nav className="hidden lg:block" aria-label={t.stagesNav}>
          <div className="sticky top-32">
            <div className="kicker mb-2">{t.stagesNav}</div>
            <ol className="border-l border-[var(--hairline)]">
              {stages.map((s, i) => {
                const on = active === s.id;
                return (
                  <li key={s.id}>
                    <a href={`#${s.id}`} onClick={(e) => { e.preventDefault(); jump(track, s.id); }}
                      className={`flex items-center gap-2 -ml-px pl-3 py-1.5 border-l text-xs ${on ? "border-[var(--accent)] text-[var(--accent)]" : "border-transparent text-[var(--ink-2)] hover:text-[var(--ink)]"}`}>
                      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${STATUS_TONE[s.status].dot}`} />
                      <span className="font-mono text-[10px]">{stageCode(track, i)}</span>
                      <span className="truncate">{s.copy[lang].title}</span>
                    </a>
                  </li>
                );
              })}
            </ol>
          </div>
        </nav>

        <div className="space-y-5 min-w-0">
          {stages.map((s, i) => (
            <StageCard key={s.id} stage={s} code={stageCode(track, i)} t={t} lang={lang} ledger={ledger}
              open={opened[s.id] ?? techMode}
              onToggle={() => setOpened((o) => ({ ...o, [s.id]: !(o[s.id] ?? techMode) }))} />
          ))}
        </div>
      </div>

      <section className="mt-10 grid md:grid-cols-2 gap-3">
        <div className="border border-[var(--warn)]/50 rounded-[2px] p-3 md:p-4">
          <div className="kicker text-[var(--warn)] mb-2">{t.honestTitle}</div>
          <ul className="space-y-2 text-sm text-[var(--ink-2)]">
            {[t.honest1, t.honest2, t.honest3, t.honest4].map((x) => <li key={x} className="pl-3 relative before:content-['·'] before:absolute before:left-0">{x}</li>)}
          </ul>
        </div>
        <div className="border border-[var(--hairline)] rounded-[2px] p-3 md:p-4">
          <div className="kicker mb-2">{t.sovTitle}</div>
          <p className="text-sm text-[var(--ink-2)]">{t.sov}</p>
        </div>
      </section>

      <section className="mt-6 border-t border-[var(--hairline)] pt-4">
        <div className="kicker mb-2">{t.cta}</div>
        <div className="flex flex-wrap gap-1.5">
          <Link to="/contribuir" className="px-2.5 py-1 text-xs font-mono rounded-[2px] border border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-2)]">{t.ctaContrib} →</Link>
          <Link to="/datos-abiertos" className="px-2.5 py-1 text-xs font-mono rounded-[2px] border border-[var(--hairline)] text-[var(--ink-2)] hover:border-[var(--accent)]/40">{t.ctaOpen} →</Link>
          <Link to="/confianza" className="px-2.5 py-1 text-xs font-mono rounded-[2px] border border-[var(--hairline)] text-[var(--ink-2)] hover:border-[var(--accent)]/40">{t.ctaTrust} →</Link>
          <a href={`${DOCS_ROOT}${lang === "es" ? "" : `/${lang}`}/plataforma/como-funciona`} target="_blank" rel="noreferrer" className="px-2.5 py-1 text-xs font-mono rounded-[2px] border border-[var(--hairline)] text-[var(--ink-2)] hover:border-[var(--accent)]/40">{t.ctaDocs} ↗</a>
        </div>
      </section>
    </PageShell>
  );
}
