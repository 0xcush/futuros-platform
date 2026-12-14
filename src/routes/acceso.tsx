import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { PageShell } from "@/components/PageShell";
import { useLang, type Lang } from "@/i18n/I18nProvider";
import { haptic } from "@/lib/haptics";
import { toast } from "@/components/ui/Toast";

/**
 * /acceso — buy prepaid credits for the Futuros Chat API + MCP.
 *
 * Static open data (/api/v1) stays free. On-site SPA chat stays complimentary
 * under IP rate limits. Programmatic MCP and cross-origin chat require a paid
 * API key funded here via Stripe Checkout.
 */

interface Pack {
  id: string;
  amount_cents: number;
  currency: string;
  credits: number;
  label_es: string;
  label_en: string;
  label_pt: string;
}

interface CheckoutStatus {
  configured: boolean;
  access_enabled: boolean;
  packs: Pack[];
}

const UI: Record<Lang, Record<string, string>> = {
  es: {
    crumb: "Acceso API",
    title: "API y MCP de pago",
    intro:
      "Los datos abiertos estáticos (/api/v1) son gratuitos. El chat en el sitio sigue disponible sin clave. El acceso programático — MCP para agentes y la API de chat desde scripts u otros orígenes — requiere una clave Futuros con créditos prepago.",
    why: "¿Por qué de pago?",
    whyBody:
      "Cada turno de chat consume modelos e índices; cada llamada MCP lee el corpus en servidor. Sin clave, esa superficie era un amplificador gratuito. Los créditos prepago alinean el costo con quien automatiza a escala.",
    packs: "Paquetes de créditos",
    email: "Email (recibes la clave aquí)",
    buy: "Pagar con Stripe",
    buying: "Redirigiendo…",
    costs: "Coste por unidad",
    costMcp: "MCP tools/call",
    costChat: "Chat API (turno)",
    costBrief: "Chat API (briefing)",
    costUnit: "crédito(s)",
    how: "Cómo autenticar",
    howBody: "Authorization: Bearer ft_live_…  ·  MCP también acepta X-Api-Key",
    free: "Sigue gratis",
    freeBody: "GET /api/v1/** (JSON/CSV/Excel) · chat en futuros.xyz (mismo origen, con límite por IP)",
    cancelled: "Pago cancelado. Puedes reintentar cuando quieras.",
    success: "Pago recibido. Revisa tu email — la clave se envía una sola vez. Consulta el saldo con GET /api/access-me y tu Bearer.",
    notConfigured:
      "La pasarela de pago aún no está configurada en este despliegue (Stripe + almacén + ACCESS_ENABLED). Mientras tanto, los datos abiertos siguen públicos.",
    invalidEmail: "Email inválido",
    err: "No se pudo iniciar el pago",
    docs: "Documentación técnica",
    mcpDocs: "MCP",
    openData: "Datos abiertos",
  },
  en: {
    crumb: "API access",
    title: "Paid API & MCP",
    intro:
      "Static open data (/api/v1) stays free. On-site chat stays available without a key. Programmatic access — MCP for agents and the chat API from scripts or other origins — requires a Futuros key funded with prepaid credits.",
    why: "Why paid?",
    whyBody:
      "Every chat turn spends model and index capacity; every MCP call reads the corpus server-side. Without a key that surface was a free amplifier. Prepaid credits align cost with who automates at scale.",
    packs: "Credit packs",
    email: "Email (your key is sent here)",
    buy: "Pay with Stripe",
    buying: "Redirecting…",
    costs: "Unit costs",
    costMcp: "MCP tools/call",
    costChat: "Chat API (turn)",
    costBrief: "Chat API (briefing)",
    costUnit: "credit(s)",
    how: "How to authenticate",
    howBody: "Authorization: Bearer ft_live_…  ·  MCP also accepts X-Api-Key",
    free: "Still free",
    freeBody: "GET /api/v1/** (JSON/CSV/Excel) · on-site chat at futuros.xyz (same-origin, IP-limited)",
    cancelled: "Checkout cancelled. You can try again anytime.",
    success: "Payment received. Check your email — the key is sent once. Check balance with GET /api/access-me and your Bearer.",
    notConfigured:
      "Checkout is not configured on this deployment yet (Stripe + store + ACCESS_ENABLED). Open data remains public in the meantime.",
    invalidEmail: "Invalid email",
    err: "Could not start checkout",
    docs: "Technical docs",
    mcpDocs: "MCP",
    openData: "Open data",
  },
  pt: {
    crumb: "Acesso API",
    title: "API e MCP pagos",
    intro:
      "Os dados abertos estáticos (/api/v1) continuam gratuitos. O chat no site continua disponível sem chave. O acesso programático — MCP para agentes e a API de chat a partir de scripts ou outras origens — exige uma chave Futuros com créditos pré-pagos.",
    why: "Por que pago?",
    whyBody:
      "Cada turno de chat consome modelos e índices; cada chamada MCP lê o corpus no servidor. Sem chave, essa superfície era um amplificador gratuito. Créditos pré-pagos alinham o custo a quem automatiza em escala.",
    packs: "Pacotes de créditos",
    email: "Email (a chave chega aqui)",
    buy: "Pagar com Stripe",
    buying: "Redirecionando…",
    costs: "Custo por unidade",
    costMcp: "MCP tools/call",
    costChat: "Chat API (turno)",
    costBrief: "Chat API (briefing)",
    costUnit: "crédito(s)",
    how: "Como autenticar",
    howBody: "Authorization: Bearer ft_live_…  ·  MCP também aceita X-Api-Key",
    free: "Continua grátis",
    freeBody: "GET /api/v1/** (JSON/CSV/Excel) · chat em futuros.xyz (mesma origem, limite por IP)",
    cancelled: "Pagamento cancelado. Pode tentar de novo quando quiser.",
    success: "Pagamento recebido. Veja o email — a chave é enviada uma vez. Consulte o saldo com GET /api/access-me e o Bearer.",
    notConfigured:
      "O checkout ainda não está configurado neste deploy (Stripe + store + ACCESS_ENABLED). Os dados abertos seguem públicos.",
    invalidEmail: "Email inválido",
    err: "Não foi possível iniciar o pagamento",
    docs: "Documentação técnica",
    mcpDocs: "MCP",
    openData: "Dados abertos",
  },
};

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/;

function formatMoney(cents: number, currency: string, lang: Lang): string {
  try {
    return new Intl.NumberFormat(lang === "en" ? "en-US" : lang === "pt" ? "pt-BR" : "es-MX", {
      style: "currency",
      currency: currency.toUpperCase(),
      maximumFractionDigits: 0,
    }).format(cents / 100);
  } catch {
    return `$${(cents / 100).toFixed(0)}`;
  }
}

function packLabel(p: Pack, lang: Lang): string {
  return lang === "en" ? p.label_en : lang === "pt" ? p.label_pt : p.label_es;
}

export function AccesoPage() {
  const { lang } = useLang();
  const t = UI[lang] ?? UI.es;
  const [status, setStatus] = useState<CheckoutStatus | null>(null);
  const [email, setEmail] = useState("");
  const [pack, setPack] = useState("builder");
  const [busy, setBusy] = useState(false);
  const params = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
  const cancelled = params?.get("cancelled") === "1";
  const success = Boolean(params?.get("session_id"));

  useEffect(() => {
    void fetch("/api/access-checkout")
      .then((r) => r.json())
      .then((d: CheckoutStatus) => {
        setStatus(d);
        if (d.packs?.[0] && !d.packs.find((p) => p.id === pack)) setPack(d.packs[0].id);
      })
      .catch(() => setStatus({ configured: false, access_enabled: false, packs: [] }));
  }, []);

  async function checkout() {
    if (!EMAIL_RE.test(email)) {
      toast(t.invalidEmail, { tone: "warn" });
      return;
    }
    setBusy(true);
    haptic.tick();
    try {
      const res = await fetch("/api/access-checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, pack, lang }),
      });
      const data = (await res.json()) as { ok?: boolean; url?: string; error?: string; message?: string };
      if (!res.ok || !data.url) {
        toast(data.message || data.error || t.err, { tone: "warn" });
        setBusy(false);
        return;
      }
      window.location.href = data.url;
    } catch {
      toast(t.err, { tone: "error" });
      setBusy(false);
    }
  }

  const packs = status?.packs ?? [];

  return (
    <PageShell crumb={t.crumb} title={t.title}>
      <p className="max-w-2xl text-base leading-relaxed text-[var(--fg-muted)]">{t.intro}</p>

      {cancelled && (
        <p className="mt-4 rounded border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm">{t.cancelled}</p>
      )}
      {success && (
        <p className="mt-4 rounded border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-sm">{t.success}</p>
      )}

      {status && !status.configured && (
        <p className="mt-4 rounded border border-[var(--border)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--fg-muted)]">
          {t.notConfigured}
        </p>
      )}

      <section className="mt-10 grid gap-8 md:grid-cols-2">
        <div>
          <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--fg-muted)]">{t.why}</h2>
          <p className="mt-2 text-sm leading-relaxed">{t.whyBody}</p>

          <h2 className="mt-8 text-sm font-semibold uppercase tracking-wide text-[var(--fg-muted)]">{t.costs}</h2>
          <ul className="mt-2 space-y-1 text-sm">
            <li>
              {t.costMcp}: <strong>1</strong> {t.costUnit}
            </li>
            <li>
              {t.costChat}: <strong>5</strong> {t.costUnit}
            </li>
            <li>
              {t.costBrief}: <strong>15</strong> {t.costUnit}
            </li>
          </ul>

          <h2 className="mt-8 text-sm font-semibold uppercase tracking-wide text-[var(--fg-muted)]">{t.how}</h2>
          <pre className="mt-2 overflow-x-auto rounded bg-[var(--bg-elevated)] p-3 text-xs">{t.howBody}</pre>

          <h2 className="mt-8 text-sm font-semibold uppercase tracking-wide text-[var(--fg-muted)]">{t.free}</h2>
          <p className="mt-2 text-sm leading-relaxed">{t.freeBody}</p>

          <p className="mt-6 flex flex-wrap gap-4 text-sm">
            <Link to="/datos-abiertos" className="underline">
              {t.openData}
            </Link>
            <a href="https://docs.futuros.xyz/dev/mcp" className="underline" target="_blank" rel="noreferrer">
              {t.mcpDocs}
            </a>
            <a href="https://docs.futuros.xyz/dev/public-api" className="underline" target="_blank" rel="noreferrer">
              {t.docs}
            </a>
          </p>
        </div>

        <div className="rounded border border-[var(--border)] bg-[var(--bg-elevated)] p-5">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--fg-muted)]">{t.packs}</h2>
          <div className="mt-4 space-y-2">
            {packs.map((p) => (
              <label
                key={p.id}
                className={`flex cursor-pointer items-center justify-between gap-3 rounded border px-3 py-3 text-sm ${
                  pack === p.id ? "border-[var(--accent)] bg-[var(--bg)]" : "border-[var(--border)]"
                }`}
              >
                <span className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="pack"
                    value={p.id}
                    checked={pack === p.id}
                    onChange={() => setPack(p.id)}
                  />
                  {packLabel(p, lang)}
                </span>
                <strong>{formatMoney(p.amount_cents, p.currency, lang)}</strong>
              </label>
            ))}
            {packs.length === 0 && (
              <p className="text-sm text-[var(--fg-muted)]">Starter $29 · Builder $99 · Institution $299</p>
            )}
          </div>

          <label className="mt-6 block text-sm">
            <span className="text-[var(--fg-muted)]">{t.email}</span>
            <input
              type="email"
              className="mt-1 w-full rounded border border-[var(--border)] bg-[var(--bg)] px-3 py-2"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
            />
          </label>

          <button
            type="button"
            disabled={busy || status?.configured === false}
            onClick={() => void checkout()}
            className="mt-6 w-full rounded bg-[var(--fg)] px-4 py-3 text-sm font-medium text-[var(--bg)] disabled:opacity-40"
          >
            {busy ? t.buying : t.buy}
          </button>
        </div>
      </section>
    </PageShell>
  );
}
