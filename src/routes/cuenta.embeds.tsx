// /cuenta/embeds: embed tokens. Create (the token is shown once),
// list with status, revoke. The server hashes the token; only the account holder
// who created it ever sees the plaintext.
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { embedTokensApi, type EmbedTokenRow } from "@/auth/org-api";
import { WorkspaceApiError } from "@/auth/workspace-api";
import { PageShell } from "@/components/PageShell";
import { toast } from "@/components/ui/Toast";
import { useLang, useT } from "@/i18n/I18nProvider";
import { haptic } from "@/lib/haptics";
import { track } from "@/lib/analytics";

const box = "bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-4 sm:p-5 mb-6";
const h2 = "font-mono text-[11px] uppercase tracking-[0.2em] text-[var(--accent)] mb-3";
const input =
  "w-full min-h-[44px] bg-[var(--bg)] border border-[var(--hairline)] focus:border-[var(--accent)]/60 rounded-[2px] px-3 py-2 text-[16px] sm:text-[13px] text-[var(--ink)] outline-none";
const btn =
  "tap-bounce font-mono text-[11px] uppercase tracking-wider px-4 py-2 min-h-[44px] rounded-[2px] border border-[var(--accent)]/40 text-[var(--accent)] hover:bg-[var(--accent)]/10 disabled:opacity-40 disabled:cursor-not-allowed";

const SCOPES = [
  { value: "/embed/stat", key: "routes-cuenta-embeds.scope_stat" },
  { value: "/embed/chart", key: "routes-cuenta-embeds.scope_chart" },
  { value: "/embed/board", key: "routes-cuenta-embeds.scope_board" },
] as const;
const DOCS_URL = "https://docs.futuros.xyz/dev/embeds";

export function tokenStatus(row: Pick<EmbedTokenRow, "revoked_at" | "expires_at">, now: number): "active" | "revoked" | "expired" {
  if (row.revoked_at) return "revoked";
  if (new Date(row.expires_at).getTime() <= now) return "expired";
  return "active";
}

function errorKey(e: unknown): string {
  const code = e instanceof WorkspaceApiError ? e.code : "";
  const status = e instanceof WorkspaceApiError ? e.status : 0;
  if (code === "too_many_tokens") return "routes-cuenta-embeds.too_many";
  if (status === 503) return "routes-cuenta-embeds.not_configured";
  if (status === 429) return "routes-cuenta-embeds.throttled";
  return "routes-cuenta-embeds.error";
}

export function CuentaEmbedsPage() {
  const t = useT();
  const { lang } = useLang();
  const qc = useQueryClient();
  const tokens = useQuery({ queryKey: ["embed-tokens"], queryFn: embedTokensApi.list, retry: false });
  const [label, setLabel] = useState("");
  const [scope, setScope] = useState<string[]>(SCOPES.map((s) => s.value));
  const [days, setDays] = useState(365);
  const [created, setCreated] = useState<{ token: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  const notConfigured = tokens.error instanceof WorkspaceApiError && tokens.error.status === 503;
  const rows = tokens.data ?? [];
  const now = Date.now();
  const day = (iso: string) => new Date(iso).toLocaleDateString(lang, { dateStyle: "medium" });
  const STATUS_KEY = {
    active: "routes-cuenta-embeds.status_active",
    revoked: "routes-cuenta-embeds.status_revoked",
    expired: "routes-cuenta-embeds.status_expired",
  } as const;

  const toggleScope = (v: string) => setScope((prev) => (prev.includes(v) ? prev.filter((x) => x !== v) : [...prev, v]));

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (scope.length === 0) {
      toast(t("routes-cuenta-embeds.error"), { tone: "warn" });
      return;
    }
    setBusy(true);
    try {
      const out = await embedTokensApi.create(label.trim(), scope, days);
      track("embed_token_created", { scope });
      haptic.success();
      setCreated({ token: out.token });
      setLabel("");
      await qc.invalidateQueries({ queryKey: ["embed-tokens"] });
    } catch (err) {
      haptic.warn();
      toast(t(errorKey(err)), { tone: "warn" });
    } finally {
      setBusy(false);
    }
  }

  async function revoke(row: EmbedTokenRow) {
    if (!window.confirm(t("routes-cuenta-embeds.revoke_confirm", { label: row.label }))) return;
    try {
      await embedTokensApi.revoke(row.id);
      toast(t("routes-cuenta-embeds.revoked_ok"), { tone: "success" });
      await qc.invalidateQueries({ queryKey: ["embed-tokens"] });
    } catch (err) {
      toast(t(errorKey(err)), { tone: "warn" });
    }
  }

  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  return (
    <PageShell crumb={t("routes-cuenta-embeds.crumb")} title={t("routes-cuenta-embeds.title")}>
      <p className="text-[14px] leading-7 text-[var(--ink-2)] mb-6 max-w-2xl">{t("routes-cuenta-embeds.intro")}</p>
      {notConfigured && <p className="mb-6 text-[13px] text-[var(--ink-2)]">{t("routes-cuenta-embeds.not_configured")}</p>}

      {created && (
        <section data-ph-mask className={`${box} border-[var(--accent)]`} aria-live="polite">
          <h2 className={h2}>{t("routes-cuenta-embeds.created_title")}</h2>
          <p className="text-[13px] text-[var(--ink-2)] mb-3">{t("routes-cuenta-embeds.created_note")}</p>
          <div className="flex items-center gap-3 flex-wrap">
            <code className="font-mono text-[12px] break-all">{created.token}</code>
            <button type="button" className={btn} onClick={() => void copy(created.token)}>
              {copied ? t("routes-cuenta-embeds.copied") : t("routes-cuenta-embeds.copy")}
            </button>
          </div>
          <h3 className="kicker mt-4 mb-1">{t("routes-cuenta-embeds.snippet_title")}</h3>
          <pre className="text-[11px] overflow-x-auto bg-[var(--bg)] border border-[var(--hairline)] p-3 rounded-[2px]">{`<iframe src="https://futuros.xyz/embed/stat?param=salud&iso=MEX&theme=light&et=${created.token}" width="320" height="180" style="border:0" loading="lazy" title="Futuros"></iframe>`}</pre>
        </section>
      )}

      <section className={box} aria-labelledby="embeds-new">
        <h2 id="embeds-new" className={h2}>{t("routes-cuenta-embeds.create_title")}</h2>
        <form onSubmit={create} className="grid gap-4 max-w-md">
          <label className="block">
            <span className="kicker block mb-1">{t("routes-cuenta-embeds.label")}</span>
            <input className={input} value={label} onChange={(e) => setLabel(e.target.value)} required minLength={1} maxLength={60} placeholder={t("routes-cuenta-embeds.label_placeholder")} />
          </label>
          <fieldset>
            <legend className="kicker mb-1">{t("routes-cuenta-embeds.scope")}</legend>
            {SCOPES.map((s) => (
              <label key={s.value} className="flex items-center gap-3 min-h-[44px] text-[13px]">
                <input type="checkbox" className="h-5 w-5" checked={scope.includes(s.value)} onChange={() => toggleScope(s.value)} />
                <span className="font-mono text-[12px]">{t(s.key)}</span>
              </label>
            ))}
          </fieldset>
          <label className="block">
            <span className="kicker block mb-1">{t("routes-cuenta-embeds.expiry")}</span>
            <input
              type="number"
              inputMode="numeric"
              className={`${input} w-32`}
              min={1}
              max={730}
              value={days}
              onChange={(e) => setDays(Math.max(1, Math.min(730, Number(e.target.value) || 1)))}
            />
          </label>
          <div>
            <button type="submit" className={btn} disabled={busy || notConfigured}>{t("routes-cuenta-embeds.create_submit")}</button>
          </div>
        </form>
      </section>

      <section className={box} aria-labelledby="embeds-list">
        <h2 id="embeds-list" className={h2}>{t("routes-cuenta-embeds.list_title")}</h2>
        {rows.length === 0 ? (
          <p className="text-[13px] text-[var(--ink-3)]">{t("routes-cuenta-embeds.list_none")}</p>
        ) : (
          <ul className="divide-y divide-[var(--hairline)]">
            {rows.map((row) => {
              const st = tokenStatus(row, now);
              return (
                <li key={row.id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-[13px]">
                  <div className="min-w-0">
                    <div className="text-[var(--ink)] truncate">
                      {row.label} <span className="kicker text-[var(--ink-3)]">{t(STATUS_KEY[st])}</span>
                    </div>
                    <div className="kicker text-[var(--ink-3)]">
                      {row.scope.map((s) => s.replace("/embed/", "")).join(", ")} · {t("routes-cuenta-embeds.col_created")} {day(row.created_at)} ·{" "}
                      {t("routes-cuenta-embeds.col_expires")} {day(row.expires_at)}
                    </div>
                  </div>
                  {st === "active" && (
                    <button type="button" className={btn} onClick={() => void revoke(row)}>{t("routes-cuenta-embeds.revoke")}</button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <div className="flex flex-wrap gap-4 mt-4 text-[13px]">
          <Link to="/incrustar" className="text-[var(--accent)] hover:underline">{t("routes-cuenta-embeds.builder")}</Link>
          <a href={DOCS_URL} target="_blank" rel="noreferrer" className="text-[var(--accent)] hover:underline">{t("routes-cuenta-embeds.docs")}</a>
        </div>
      </section>
    </PageShell>
  );
}
