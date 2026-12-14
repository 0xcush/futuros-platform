import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { PageShell } from "@/components/PageShell";
import { useLang, type Lang } from "@/i18n/I18nProvider";
import { COUNTRIES_ALPHA } from "@/data/geographies";
import { PARAMETERS } from "@/data/parameters";
import { countryName, paramName } from "@/lib/localize-geo";
import { track, identifyLead, hashedAnalyticsId } from "@/lib/analytics";
import { haptic } from "@/lib/haptics";
import { toast } from "@/components/ui/Toast";
import { TrustLedgerDiligence } from "@/components/trust/TrustLedgerDiligence";
import {
  contribuirPanelView,
  parseContributionsSummary,
  type ContributionsSummary,
} from "@/lib/trust-ledger-state";

/**
 * /contribuir — the data trust's contribution front door (Pillar 1).
 *
 * A contributor (institution / firm / individual) pledges data under an explicit,
 * revocable consent + license, and receives a hash-verifiable, on-chain-ready
 * PROVENANCE RECEIPT + immediate reputation points (research: contributors distrust
 * deferred revenue-share, so we reward at contribution time). POSTs to /api/contribute,
 * which scores the pledge on a transparent rubric and appends an email-free record to
 * the durable ledger. Honest scope: the shared ledger persists only once
 * UPSTASH_REDIS_REST_* is configured — until then the contributor still gets a valid
 * receipt and we say so.
 *
 * Privacy: the raw email never reaches analytics — the PostHog identify uses a
 * client-side sha-256 of the email (see hashedAnalyticsId), matching the ledger's
 * pseudonymous-id design. Revocation: the receipt screen offers one-click revoke
 * (the contribution_id is known there); the public registry deliberately omits
 * contribution_id (anti-forgery), so revoking from the registry means pasting the
 * ID from your own receipt into the revoke form below the list.
 */

const CONTRIB_EMAIL = "hola@futuros.xyz";
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/;
const CONTRIB_ID_RE = /^d_[0-9a-f]{24}$/;

// hashedAnalyticsId (client-side sha-256 pseudonym of the email) is the shared
// helper from src/lib/analytics.ts so every lead-capture surface hashes the
// distinct_id identically — the raw email never reaches analytics.

type Tier = "institution" | "private_sector" | "individual";
type Privacy = "open" | "aggregates_only" | "clean_room" | "private_compute";
type License = "open" | "cc-by" | "share-alike" | "non-commercial" | "cite-only";

interface Receipt {
  receipt_hash: string;
  contribution_id: string;
  contributor_id: string;
  points: number;
  points_breakdown: { base: number; coverage: number; breadth: number; license: number; privacy: number; total: number };
  corpus_posture?: { license: License; redistribute: boolean; corpus_action: "indicator" | "aggregates_only" | "citation_only"; note: string };
  issued_at: string;
  chain_ready: boolean;
}
interface Stats {
  count: number;
  contributors: number;
  points_total: number;
  by_tier: Record<Tier, number>;
  geographies_covered: number;
  // Mirrors the server's PUBLIC projection (server/trust/ledger.ts RegistryStats):
  // contribution_id is deliberately absent — revocation uses the ID from your receipt.
  recent: Array<{ contributor_name: string; contributor_org: string | null; tier: Tier; dataset_title: string; geographies: string[]; license: License; privacy: Privacy; points: number; issued_at: string; receipt_hash: string }>;
}

const UI: Record<Lang, Record<string, string>> = {
  es: {
    crumb: "Contribuir", title: "Fideicomiso de datos",
    howLink: "Cómo tratamos tus datos, etapa por etapa (y verifica un recibo tú mismo)",
    intro: "Registra un compromiso de datos con el fideicomiso de Futuros y recibe al instante un recibo de procedencia con hash verificable (sha-256) + puntos de reputación. El recibo cubre los metadatos del compromiso (quién, qué, licencia, consentimiento, fecha); la transferencia del dataset se coordina después. Cada compromiso se administra bajo consentimiento explícito y revocable y una licencia que tú eliges; el recibo es reproducible y está listo para anclarse on-chain más adelante.",
    name: "Nombre del contribuyente", org: "Organización (opcional)", email: "Email",
    tier: "Tipo de contribuyente", datasetTitle: "Título del conjunto de datos", datasetDesc: "Descripción",
    geo: "País principal (opcional)", allGeo: "Toda la región", pillar: "Pilar (opcional)", allPillars: "Transversal",
    license: "Licencia", privacy: "Modo de intercambio", indigenous: "Datos de pueblos indígenas (principios CARE · autoridad de control)",
    consent: "Doy mi consentimiento explícito y revocable para aportar estos datos bajo la licencia seleccionada.",
    submit: "Emitir recibo de aporte", sending: "Emitiendo…",
    okTitle: "Recibo de procedencia emitido", points: "puntos", persisted: "Registrado en el fideicomiso.",
    notPersisted: "Recibo válido. El registro compartido se activa cuando el ledger esté configurado; guarda tu hash.",
    dupNote: "Recibo válido. Este compromiso ya estaba en el registro (idéntico título y descripción); no se duplica.",
    storeErrNote: "Recibo válido, pero el registro compartido no pudo escribirse ahora. Guarda tu hash y tu ID de aporte.",
    receiptHash: "Hash del recibo", contribId: "ID de aporte", breakdown: "Desglose de puntos",
    corpusUse: "Uso en el corpus (según licencia)", revoke: "Revocar", revokeThis: "Revocar este aporte", revokeEmail: "Ingresa el email con el que aportaste para revocar este aporte:", revoked: "Aporte revocado.", revokeFail: "No se pudo verificar la propiedad de este aporte (el email no coincide).", revokeInvalid: "Email inválido.",
    revokeTitle: "Revocar un aporte", revokeHint: "Pega el ID de aporte de tu recibo (d_…). La propiedad se verifica con el email con el que aportaste; el registro público nunca muestra los IDs.", revokeIdInvalid: "ID de aporte inválido (formato d_ + 24 hex).", revokeNotFound: "No existe un aporte con ese ID.", revokeLedgerOff: "El ledger compartido no está configurado; aún no hay nada que revocar.",
    invalid: "Completa los campos obligatorios (nombre, email, título, descripción) y acepta el consentimiento.",
    registryTitle: "Registro público del fideicomiso", contributions: "aportes", people: "contribuyentes", pts: "puntos", geosCov: "geografías",
    empty: "Aún no hay aportes públicos. Sé el primero.",
    recent: "Aportes recientes", mailLink: "Contribuir por correo ↗", trust: "Cada cifra de Futuros resuelve a una fuente citada.", health: "salud de datos",
    ti_institution: "Institución / gobierno / IFI", ti_private_sector: "Sector privado / socio", ti_individual: "Individuo / ciudadano",
    li_open: "Abierta (dominio público)", "li_cc-by": "CC-BY (atribución)", "li_share-alike": "Compartir igual", "li_non-commercial": "No comercial", "li_cite-only": "Solo citar (sin redistribuir)",
    pr_open: "Datos abiertos (crudos)", pr_aggregates_only: "Solo agregados", pr_clean_room: "Sala limpia / enclave", pr_private_compute: "Cómputo privado (sin ceder crudos)",
  },
  en: {
    crumb: "Contribute", title: "Data trust",
    howLink: "How we handle your data, stage by stage (and verify a receipt yourself)",
    intro: "Register a data pledge with the Futuros data trust and get a hash-verifiable (sha-256) provenance receipt + reputation points immediately. The receipt covers the pledge metadata (who, what, license, consent, date); dataset transfer is coordinated afterwards. Every pledge is stewarded under explicit, revocable consent and a license you choose; the receipt is reproducible and ready to anchor on-chain later.",
    name: "Contributor name", org: "Organization (optional)", email: "Email",
    tier: "Contributor type", datasetTitle: "Dataset title", datasetDesc: "Description",
    geo: "Primary country (optional)", allGeo: "Region-wide", pillar: "Pillar (optional)", allPillars: "Cross-cutting",
    license: "License", privacy: "Sharing mode", indigenous: "Indigenous peoples' data (CARE principles · authority to control)",
    consent: "I give explicit, revocable consent to contribute this data under the selected license.",
    submit: "Issue contribution receipt", sending: "Issuing…",
    okTitle: "Provenance receipt issued", points: "points", persisted: "Recorded in the trust.",
    notPersisted: "Valid receipt. The shared registry activates once the ledger is configured. Keep your hash.",
    dupNote: "Valid receipt. This pledge was already in the registry (identical title and description); it is not duplicated.",
    storeErrNote: "Valid receipt, but the shared registry could not be written right now. Keep your hash and contribution ID.",
    receiptHash: "Receipt hash", contribId: "Contribution ID", breakdown: "Points breakdown",
    corpusUse: "Corpus use (per license)", revoke: "Revoke", revokeThis: "Revoke this contribution", revokeEmail: "Enter the email you contributed with to revoke this contribution:", revoked: "Contribution revoked.", revokeFail: "Couldn't verify ownership of this contribution (email doesn't match).", revokeInvalid: "Invalid email.",
    revokeTitle: "Revoke a contribution", revokeHint: "Paste the contribution ID from your receipt (d_…). Ownership is verified with the email you contributed with; the public registry never shows IDs.", revokeIdInvalid: "Invalid contribution ID (format d_ + 24 hex).", revokeNotFound: "No contribution exists with that ID.", revokeLedgerOff: "The shared ledger isn't configured; there is nothing to revoke yet.",
    invalid: "Fill the required fields (name, email, title, description) and accept the consent.",
    registryTitle: "Public trust registry", contributions: "contributions", people: "contributors", pts: "points", geosCov: "geographies",
    empty: "No public contributions yet. Be the first.",
    recent: "Recent contributions", mailLink: "Contribute by email ↗", trust: "Every Futuros figure resolves to a cited source.", health: "data health",
    ti_institution: "Institution / government / IFI", ti_private_sector: "Private sector / partner", ti_individual: "Individual / citizen",
    li_open: "Open (public domain)", "li_cc-by": "CC-BY (attribution)", "li_share-alike": "Share-alike", "li_non-commercial": "Non-commercial", "li_cite-only": "Cite-only (no redistribution)",
    pr_open: "Open data (raw)", pr_aggregates_only: "Aggregates only", pr_clean_room: "Clean room / enclave", pr_private_compute: "Private compute (no raw disclosure)",
  },
  pt: {
    crumb: "Contribuir", title: "Fundo fiduciário de dados",
    howLink: "Como tratamos seus dados, etapa por etapa (e verifique um recibo você mesmo)",
    intro: "Registre um compromisso de dados com o fundo fiduciário da Futuros e receba na hora um recibo de proveniência com hash verificável (sha-256) + pontos de reputação. O recibo cobre os metadados do compromisso (quem, o quê, licença, consentimento, data); a transferência do dataset é coordenada depois. Cada compromisso é administrado sob consentimento explícito e revogável e uma licença que você escolhe; o recibo é reproduzível e pronto para ancorar on-chain depois.",
    name: "Nome do contribuinte", org: "Organização (opcional)", email: "Email",
    tier: "Tipo de contribuinte", datasetTitle: "Título do conjunto de dados", datasetDesc: "Descrição",
    geo: "País principal (opcional)", allGeo: "Toda a região", pillar: "Pilar (opcional)", allPillars: "Transversal",
    license: "Licença", privacy: "Modo de compartilhamento", indigenous: "Dados de povos indígenas (princípios CARE · autoridade de controle)",
    consent: "Dou meu consentimento explícito e revogável para contribuir com estes dados sob a licença selecionada.",
    submit: "Emitir recibo de contribuição", sending: "Emitindo…",
    okTitle: "Recibo de proveniência emitido", points: "pontos", persisted: "Registrado no fundo.",
    notPersisted: "Recibo válido. O registro compartilhado é ativado quando o ledger for configurado; guarde seu hash.",
    dupNote: "Recibo válido. Este compromisso já estava no registro (título e descrição idênticos); não é duplicado.",
    storeErrNote: "Recibo válido, mas o registro compartilhado não pôde ser gravado agora. Guarde seu hash e seu ID de contribuição.",
    receiptHash: "Hash do recibo", contribId: "ID da contribuição", breakdown: "Detalhe dos pontos",
    corpusUse: "Uso no corpus (conforme licença)", revoke: "Revogar", revokeThis: "Revogar esta contribuição", revokeEmail: "Insira o email com que contribuiu para revogar esta contribuição:", revoked: "Contribuição revogada.", revokeFail: "Não foi possível verificar a propriedade desta contribuição (o email não confere).", revokeInvalid: "Email inválido.",
    revokeTitle: "Revogar uma contribuição", revokeHint: "Cole o ID de contribuição do seu recibo (d_…). A propriedade é verificada com o email usado na contribuição; o registro público nunca mostra os IDs.", revokeIdInvalid: "ID de contribuição inválido (formato d_ + 24 hex).", revokeNotFound: "Não existe contribuição com esse ID.", revokeLedgerOff: "O ledger compartilhado não está configurado; ainda não há nada a revogar.",
    invalid: "Preencha os campos obrigatórios (nome, email, título, descrição) e aceite o consentimento.",
    registryTitle: "Registro público do fundo", contributions: "contribuições", people: "contribuintes", pts: "pontos", geosCov: "geografias",
    empty: "Ainda não há contribuições públicas. Seja o primeiro.",
    recent: "Contribuições recentes", mailLink: "Contribuir por email ↗", trust: "Cada número da Futuros resolve para uma fonte citada.", health: "saúde de dados",
    ti_institution: "Instituição / governo / IFI", ti_private_sector: "Setor privado / parceiro", ti_individual: "Indivíduo / cidadão",
    li_open: "Aberta (domínio público)", "li_cc-by": "CC-BY (atribuição)", "li_share-alike": "Compartilhar igual", "li_non-commercial": "Não comercial", "li_cite-only": "Apenas citar (sem redistribuir)",
    pr_open: "Dados abertos (brutos)", pr_aggregates_only: "Apenas agregados", pr_clean_room: "Sala limpa / enclave", pr_private_compute: "Computação privada (sem ceder brutos)",
  },
};

const TIERS: Tier[] = ["institution", "private_sector", "individual"];
const LICENSES: License[] = ["open", "cc-by", "share-alike", "non-commercial", "cite-only"];
const PRIVACY: Privacy[] = ["open", "aggregates_only", "clean_room", "private_compute"];

function mailtoFor(name: string, email: string, title: string): string {
  const subject = `[Futuros] Data-trust contribution · ${title || "(dataset)"}`;
  const body = `Contributor: ${name}\nEmail: ${email}\nDataset: ${title}\n\n· sent via futuros.xyz/contribuir`;
  return `mailto:${CONTRIB_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

const inputCls = "w-full bg-[var(--paper)] border border-[var(--hairline)] rounded px-3 py-2.5 text-base outline-none focus:border-[var(--color-accent)]";
const selectCls = "w-full bg-[var(--paper)] border border-[var(--hairline)] rounded px-2 py-2.5 text-sm";
const kicker = "kicker text-[11px] uppercase tracking-wider opacity-60 block mb-1";

export function ContribuirPage() {
  const { lang } = useLang();
  const t = UI[lang];

  const [name, setName] = useState("");
  const [org, setOrg] = useState("");
  const [email, setEmail] = useState("");
  const [tier, setTier] = useState<Tier>("institution");
  const [title, setTitle] = useState("");
  const [desc, setDesc] = useState("");
  const [geo, setGeo] = useState("");
  const [pillar, setPillar] = useState("");
  const [license, setLicense] = useState<License>("cc-by");
  const [privacy, setPrivacy] = useState<Privacy>("open");
  const [indigenous, setIndigenous] = useState(false);
  const [consent, setConsent] = useState(false);
  const [status, setStatus] = useState<"idle" | "sending">("idle");
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [persisted, setPersisted] = useState<boolean>(false);
  const [persistReason, setPersistReason] = useState<string | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [ledgerConfigured, setLedgerConfigured] = useState<boolean>(true);
  // The public artifact, not the live probe: /api/contribute answers with the
  // registry stats, but only /api/v1/contributions.json carries `generated_at`
  // and the `license_gate` sentence — and it is the file a diligence reviewer
  // curls. /confianza reads the same artifact, so both surfaces disclose one
  // set of numbers instead of two that can drift.
  const [contribArtifact, setContribArtifact] = useState<ContributionsSummary | null>(null);
  const [revId, setRevId] = useState("");
  const [revEmail, setRevEmail] = useState("");

  // COUNTRIES_ALPHA is pre-sorted on the Spanish `name`, which leaves the EN/PT
  // menus out of order once the labels are localized. Re-sort on the resolved
  // name; in Spanish this reproduces the existing order exactly.
  const countriesAlpha = useMemo(
    () =>
      [...COUNTRIES_ALPHA].sort((a, b) =>
        countryName(a.iso3, lang).localeCompare(countryName(b.iso3, lang), lang),
      ),
    [lang],
  );

  async function loadRegistry() {
    try {
      const res = await fetch("/api/contribute");
      const data = (await res.json().catch(() => ({}))) as { configured?: boolean; stats?: Stats };
      if (data.stats) setStats(data.stats);
      setLedgerConfigured(data.configured !== false);
    } catch {
      /* registry is best-effort; the form still works */
    }
  }
  useEffect(() => {
    void loadRegistry();
  }, []);

  useEffect(() => {
    let live = true;
    // Best-effort: when the artifact doesn't parse the panel still discloses the
    // zero, just without the artifact's date and gate note — we never invent them.
    fetch("/api/v1/contributions.json")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (live) setContribArtifact(parseContributionsSummary(d));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2 || !EMAIL_RE.test(email.trim()) || title.trim().length < 3 || desc.trim().length < 10 || !consent) {
      haptic.warn();
      toast(t.invalid, { tone: "warn" });
      return;
    }
    setStatus("sending");
    track("data_contribution_submit", { tier, license, privacy, indigenous, lang });
    // Privacy promise: the raw email never reaches analytics. Identify with a
    // client-side sha-256 pseudonym only; if hashing is unavailable, skip identify.
    void hashedAnalyticsId(email).then((id) => {
      if (id) identifyLead(id, { contributor_tier: tier, lang });
    });
    try {
      const res = await fetch("/api/contribute", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contributor_name: name.trim(),
          contributor_org: org.trim() || undefined,
          email: email.trim(),
          tier,
          dataset_title: title.trim(),
          dataset_description: desc.trim(),
          geographies: geo ? [geo] : [],
          pillars: pillar ? [pillar] : [],
          license,
          privacy,
          indigenous_data: indigenous,
          consent: true,
          lang,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; receipt?: Receipt; persisted?: boolean; reason?: string };
      if (data.ok && data.receipt) {
        haptic.success();
        setReceipt(data.receipt);
        setPersisted(!!data.persisted);
        setPersistReason(data.persisted ? null : data.reason || "store_not_configured");
        void loadRegistry();
        window.scrollTo({ top: 0, behavior: "smooth" });
      } else {
        toast(t.invalid, { tone: "warn" });
        setStatus("idle");
      }
    } catch {
      // Network failure → offer the mailto fallback rather than dropping the pledge.
      window.location.href = mailtoFor(name, email, title);
    } finally {
      setStatus("idle");
    }
  };

  /** POST /api/revoke and toast the SPECIFIC failure (not-found vs ownership vs
   *  store-off) instead of a blanket "couldn't verify ownership". */
  const doRevoke = async (contribution_id: string, emailAddr: string): Promise<boolean> => {
    if (!CONTRIB_ID_RE.test(contribution_id.trim())) {
      toast(t.revokeIdInvalid, { tone: "warn" });
      return false;
    }
    if (!EMAIL_RE.test(emailAddr.trim())) {
      toast(t.revokeInvalid, { tone: "warn" });
      return false;
    }
    try {
      const res = await fetch("/api/revoke", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contribution_id: contribution_id.trim(), email: emailAddr.trim().toLowerCase() }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; reason?: string };
      if (data.ok) {
        haptic.success();
        toast(t.revoked);
        void loadRegistry();
        return true;
      }
      haptic.warn();
      const msg =
        data.error === "contribution_not_found" ? t.revokeNotFound
        : data.reason === "store_not_configured" ? t.revokeLedgerOff
        : data.error === "a valid contribution_id is required" ? t.revokeIdInvalid
        : t.revokeFail;
      toast(msg, { tone: "warn" });
      return false;
    } catch {
      toast(t.revokeFail, { tone: "warn" });
      return false;
    }
  };

  /** Receipt-screen revoke: the contribution_id is known; only the email is asked. */
  const revokeWithPrompt = async (contribution_id: string) => {
    const emailAddr = (window.prompt(t.revokeEmail) || "").trim();
    if (!emailAddr) return;
    await doRevoke(contribution_id, emailAddr);
  };

  if (receipt) {
    const bd = receipt.points_breakdown;
    return (
      <PageShell crumb={t.crumb} title={t.title} width="narrow">
        <div data-ph-mask className="border border-[var(--color-accent)] bg-[var(--color-accent)]/10 p-6 rounded-lg max-w-xl">
          <div className="kicker text-[11px] text-[var(--color-accent)] mb-1 uppercase tracking-wider">✓ {t.okTitle}</div>
          <div className="text-3xl font-mono font-semibold mt-2">
            +{receipt.points} <span className="text-base opacity-60">{t.points}</span>
          </div>
          <p className="text-sm opacity-75 mt-1">
            {persisted ? t.persisted
              : persistReason === "duplicate" ? t.dupNote
              : persistReason === "store_not_configured" ? t.notPersisted
              : t.storeErrNote}
          </p>

          <dl className="mt-4 grid gap-2 text-[13px] font-mono">
            <div className="flex justify-between gap-3 border-t border-[var(--hairline)] pt-2">
              <dt className="opacity-55">{t.receiptHash}</dt>
              <dd className="truncate max-w-[62%]" title={receipt.receipt_hash}>{receipt.receipt_hash.slice(0, 20)}…</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="opacity-55">{t.contribId}</dt>
              <dd>{receipt.contribution_id}</dd>
            </div>
          </dl>

          <div className="mt-4">
            <div className={kicker}>{t.breakdown}</div>
            <div className="flex flex-wrap gap-2 text-[11px] font-mono">
              <span className="px-2 py-0.5 rounded bg-[var(--paper-2)] border border-[var(--hairline)]">base {bd.base}</span>
              <span className="px-2 py-0.5 rounded bg-[var(--paper-2)] border border-[var(--hairline)]">geo {bd.coverage}</span>
              <span className="px-2 py-0.5 rounded bg-[var(--paper-2)] border border-[var(--hairline)]">pillars {bd.breadth}</span>
              <span className="px-2 py-0.5 rounded bg-[var(--paper-2)] border border-[var(--hairline)]">license {bd.license}</span>
              <span className="px-2 py-0.5 rounded bg-[var(--paper-2)] border border-[var(--hairline)]">privacy {bd.privacy}</span>
            </div>
          </div>

          {receipt.corpus_posture && (
            <div className="mt-4">
              <div className={kicker}>{t.corpusUse}</div>
              <p className="text-xs opacity-70">{receipt.corpus_posture.note}</p>
            </div>
          )}

          <p className="text-xs opacity-55 mt-4">{t.trust}</p>
          <div className="flex gap-4 mt-3 flex-wrap items-center">
            <button onClick={() => { setReceipt(null); setConsent(false); setTitle(""); setDesc(""); }} className="text-[var(--color-accent)] hover:underline text-sm">↺ {t.crumb}</button>
            <Link to="/confianza" className="text-[var(--color-accent)] hover:underline text-sm">{t.health} ↗</Link>
            {persisted && (
              <button onClick={() => void revokeWithPrompt(receipt.contribution_id)} className="text-[11px] font-mono uppercase tracking-wider opacity-55 hover:text-[var(--color-accent)]">
                {t.revokeThis}
              </button>
            )}
          </div>
        </div>
      </PageShell>
    );
  }

  // Null when neither probe nor artifact answered (no fabricated zeros), or when
  // rows exist elsewhere (populated line must not disagree with the KPI grid).
  const diligenceView = contribuirPanelView({
    hasProbeStats: stats !== null,
    hasArtifact: contribArtifact !== null,
    ledgerConfigured,
    probeCount: stats?.count,
    artifactCount: contribArtifact?.count,
  });

  return (
    <PageShell crumb={t.crumb} title={t.title} width="narrow">
      <p className="text-base opacity-80 max-w-[640px] mb-2">{t.intro}</p>
      <Link to="/como-funciona" hash="aportados" className="inline-block text-sm text-[var(--color-accent)] hover:underline mb-6">{t.howLink} →</Link>

      <form onSubmit={submit} className="grid gap-5 max-w-xl">
        <div className="grid sm:grid-cols-2 gap-4">
          <label className="block">
            <span className={kicker}>{t.name} *</span>
            <input required value={name} onChange={(e) => setName(e.target.value)} className={inputCls} />
          </label>
          <label className="block">
            <span className={kicker}>{t.org}</span>
            <input value={org} onChange={(e) => setOrg(e.target.value)} className={inputCls} />
          </label>
        </div>

        <div className="grid sm:grid-cols-2 gap-4">
          <label className="block">
            <span className={kicker}>{t.email} *</span>
            <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="tu@email.com" inputMode="email" autoComplete="email" autoCapitalize="off" autoCorrect="off" spellCheck={false} className={inputCls} />
          </label>
          <label className="block">
            <span className={kicker}>{t.tier} *</span>
            <select value={tier} onChange={(e) => setTier(e.target.value as Tier)} className={selectCls}>
              {TIERS.map((x) => <option key={x} value={x}>{t[`ti_${x}`]}</option>)}
            </select>
          </label>
        </div>

        <label className="block">
          <span className={kicker}>{t.datasetTitle} *</span>
          <input required value={title} onChange={(e) => setTitle(e.target.value)} className={inputCls} />
        </label>

        <label className="block">
          <span className={kicker}>{t.datasetDesc} *</span>
          <textarea required value={desc} onChange={(e) => setDesc(e.target.value)} rows={3} className={`${inputCls} resize-y`} />
        </label>

        <div className="grid sm:grid-cols-2 gap-4">
          <label className="block">
            <span className={kicker}>{t.geo}</span>
            <select value={geo} onChange={(e) => setGeo(e.target.value)} className={selectCls}>
              <option value="">{t.allGeo}</option>
              {countriesAlpha.map((c) => <option key={c.iso3} value={c.iso3}>{countryName(c.iso3, lang)}</option>)}
            </select>
          </label>
          <label className="block">
            <span className={kicker}>{t.pillar}</span>
            <select value={pillar} onChange={(e) => setPillar(e.target.value)} className={selectCls}>
              <option value="">{t.allPillars}</option>
              {PARAMETERS.map((p) => <option key={p.slug} value={p.slug}>{paramName(p.slug, lang)}</option>)}
            </select>
          </label>
        </div>

        <div className="grid sm:grid-cols-2 gap-4">
          <label className="block">
            <span className={kicker}>{t.license} *</span>
            <select value={license} onChange={(e) => setLicense(e.target.value as License)} className={selectCls}>
              {LICENSES.map((x) => <option key={x} value={x}>{t[`li_${x}`]}</option>)}
            </select>
          </label>
          <label className="block">
            <span className={kicker}>{t.privacy} *</span>
            <select value={privacy} onChange={(e) => setPrivacy(e.target.value as Privacy)} className={selectCls}>
              {PRIVACY.map((x) => <option key={x} value={x}>{t[`pr_${x}`]}</option>)}
            </select>
          </label>
        </div>

        <label className="flex items-start gap-2.5 text-sm opacity-85">
          <input type="checkbox" checked={indigenous} onChange={(e) => setIndigenous(e.target.checked)} className="mt-1 accent-[var(--color-accent)]" />
          <span>{t.indigenous}</span>
        </label>

        <label className="flex items-start gap-2.5 text-sm">
          <input type="checkbox" required checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-1 accent-[var(--color-accent)]" />
          <span>{t.consent} *</span>
        </label>

        <div className="flex items-center gap-4 flex-wrap">
          <button type="submit" disabled={status === "sending"} className="px-5 py-2.5 bg-[var(--color-accent)] text-[var(--bg)] font-mono text-sm tracking-[0.16em] uppercase hover:opacity-90 transition-opacity disabled:opacity-50 rounded">
            {status === "sending" ? t.sending : t.submit}
          </button>
          <a href={mailtoFor(name, email, title)} className="text-[11px] font-mono uppercase tracking-wider opacity-60 hover:text-[var(--color-accent)]">{t.mailLink}</a>
        </div>
      </form>

      {/* Public trust registry */}
      <section className="mt-12 max-w-[640px]">
        <div className={kicker}>{t.registryTitle}</div>
        <div className="grid grid-cols-4 gap-3 mt-2">
          {[
            [stats?.count ?? 0, t.contributions],
            [stats?.contributors ?? 0, t.people],
            [stats?.points_total ?? 0, t.pts],
            [stats?.geographies_covered ?? 0, t.geosCov],
          ].map(([n, label], i) => (
            <div key={i} className="border border-[var(--hairline)] rounded-lg p-3 bg-[var(--paper-2)]">
              <div className="text-2xl font-mono font-semibold">{n as number}</div>
              <div className="kicker text-[10px] opacity-55 uppercase tracking-wider">{label as string}</div>
            </div>
          ))}
        </div>

        {stats && stats.recent.length > 0 ? (
          <div className="mt-4">
            <div className={kicker}>{t.recent}</div>
            <ul className="divide-y divide-[var(--hairline)] border border-[var(--hairline)] rounded-lg overflow-hidden">
              {/* The public projection deliberately omits contribution_id (anti-forgery),
                  so rows key by receipt_hash and revocation happens via the form below
                  (paste the ID from your own receipt) — never via a per-row button. */}
              {stats.recent.map((r) => (
                <li key={r.receipt_hash} className="px-3 py-2.5 bg-[var(--paper)]">
                  <div className="flex justify-between gap-3 items-baseline">
                    <span className="text-sm font-medium truncate">{r.dataset_title}</span>
                    <span className="text-[11px] font-mono opacity-60 shrink-0">+{r.points}</span>
                  </div>
                  <div className="text-[11px] opacity-55 mt-0.5">
                    {r.contributor_org || r.contributor_name} · {t[`ti_${r.tier}`]} · {r.license}
                    {r.geographies.length ? ` · ${r.geographies.join(", ")}` : ""}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <div className="mt-4">
            {diligenceView && (
              <TrustLedgerDiligence view={diligenceView} summary={contribArtifact} />
            )}
            <p className="text-sm opacity-55 mt-3">{t.empty}</p>
          </div>
        )}

        {/* Revoke by receipt ID — the working registry-side revocation path. */}
        {ledgerConfigured && (
          <div className="mt-6 border border-[var(--hairline)] rounded-lg p-4 bg-[var(--paper-2)]">
            <div className={kicker}>{t.revokeTitle}</div>
            <p className="text-[11px] opacity-55 mb-3">{t.revokeHint}</p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void doRevoke(revId, revEmail).then((ok) => {
                  if (ok) {
                    setRevId("");
                    setRevEmail("");
                  }
                });
              }}
              className="grid sm:grid-cols-[1fr_1fr_auto] gap-3 items-end"
            >
              <label className="block">
                <span className={kicker}>{t.contribId}</span>
                <input value={revId} onChange={(e) => setRevId(e.target.value)} placeholder="d_…" autoCapitalize="off" autoCorrect="off" spellCheck={false} className={inputCls} />
              </label>
              <label className="block">
                <span className={kicker}>{t.email}</span>
                <input type="email" value={revEmail} onChange={(e) => setRevEmail(e.target.value)} placeholder="tu@email.com" inputMode="email" autoComplete="email" autoCapitalize="off" autoCorrect="off" spellCheck={false} className={inputCls} />
              </label>
              <button type="submit" className="px-4 py-2.5 border border-[var(--hairline)] rounded font-mono text-[11px] tracking-[0.16em] uppercase hover:border-[var(--color-accent)] hover:text-[var(--color-accent)] transition-colors">
                {t.revoke}
              </button>
            </form>
          </div>
        )}
      </section>

      <p className="kicker text-[10px] opacity-45 mt-8 max-w-[640px]">
        {t.trust} <Link to="/confianza" className="text-[var(--color-accent)] hover:underline">{t.health}</Link>.
      </p>
    </PageShell>
  );
}
