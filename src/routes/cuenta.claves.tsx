// /cuenta/claves: account API keys. Create (the plaintext is shown
// once), list with last use, revoke. The limits quoted below mirror the server
// defaults (API_KEY_MAX_PER_MINUTE 600, CHAT_USER_DAILY_MAX 500).
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { keysApi } from "@/auth/org-api";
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

const EXPIRY_CHOICES = [30, 90, 365] as const;
const DOCS_URL = "https://docs.futuros.xyz/dev/public-api";

function errorKey(e: unknown): string {
  const code = e instanceof WorkspaceApiError ? e.code : "";
  const status = e instanceof WorkspaceApiError ? e.status : 0;
  if (code === "too_many_keys") return "routes-cuenta-claves.too_many";
  if (status === 503 && code === "not_configured") return "routes-cuenta-claves.not_configured";
  if (status === 429) return "routes-cuenta-claves.throttled";
  return "routes-cuenta-claves.error";
}

export function CuentaClavesPage() {
  const t = useT();
  const { lang } = useLang();
  const qc = useQueryClient();
  const keys = useQuery({ queryKey: ["api-keys"], queryFn: keysApi.list, retry: false });
  const [name, setName] = useState("");
  const [expiry, setExpiry] = useState<"never" | "30" | "90" | "365">("never");
  const [created, setCreated] = useState<{ key: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  const notConfigured = keys.error instanceof WorkspaceApiError && keys.error.status === 503;
  const rows = keys.data ?? [];
  const day = (iso: string) => new Date(iso).toLocaleDateString(lang, { dateStyle: "medium" });

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const out = await keysApi.create(name.trim(), expiry === "never" ? undefined : Number(expiry));
      track("api_key_created");
      haptic.success();
      setCreated({ key: out.key });
      setName("");
      await qc.invalidateQueries({ queryKey: ["api-keys"] });
    } catch (err) {
      haptic.warn();
      toast(t(errorKey(err)), { tone: "warn" });
    } finally {
      setBusy(false);
    }
  }

  async function revoke(id: string, label: string) {
    if (!window.confirm(t("routes-cuenta-claves.revoke_confirm", { name: label }))) return;
    try {
      await keysApi.revoke(id);
      toast(t("routes-cuenta-claves.revoked_ok"), { tone: "success" });
      await qc.invalidateQueries({ queryKey: ["api-keys"] });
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
    <PageShell crumb={t("routes-cuenta-claves.crumb")} title={t("routes-cuenta-claves.title")}>
      <p className="text-[14px] leading-7 text-[var(--ink-2)] mb-2 max-w-2xl">{t("routes-cuenta-claves.intro")}</p>
      <p className="kicker text-[var(--ink-3)] mb-6">{t("routes-cuenta-claves.limits", { rpm: 600, daily: 500 })}</p>
      {notConfigured && <p className="mb-6 text-[13px] text-[var(--ink-2)]">{t("routes-cuenta-claves.not_configured")}</p>}

      {created && (
        <section data-ph-mask className={`${box} border-[var(--accent)]`} aria-live="polite">
          <h2 className={h2}>{t("routes-cuenta-claves.created_title")}</h2>
          <p className="text-[13px] text-[var(--ink-2)] mb-3">{t("routes-cuenta-claves.created_note")}</p>
          <div className="flex items-center gap-3 flex-wrap">
            <code className="font-mono text-[12px] break-all">{created.key}</code>
            <button type="button" className={btn} onClick={() => void copy(created.key)}>
              {copied ? t("routes-cuenta-claves.copied") : t("routes-cuenta-claves.copy")}
            </button>
          </div>
          <pre className="mt-4 text-[11px] overflow-x-auto bg-[var(--bg)] border border-[var(--hairline)] p-3 rounded-[2px]">{`curl -H "Authorization: Bearer ${created.key}" https://futuros.xyz/api/v1/index.json`}</pre>
        </section>
      )}

      <section className={box} aria-labelledby="claves-new">
        <h2 id="claves-new" className={h2}>{t("routes-cuenta-claves.create_title")}</h2>
        <form onSubmit={create} className="grid gap-3 max-w-md">
          <label className="block">
            <span className="kicker block mb-1">{t("routes-cuenta-claves.name")}</span>
            <input className={input} value={name} onChange={(e) => setName(e.target.value)} required minLength={1} maxLength={60} placeholder={t("routes-cuenta-claves.name_placeholder")} />
          </label>
          <label className="block">
            <span className="kicker block mb-1">{t("routes-cuenta-claves.expiry")}</span>
            <select className={input} value={expiry} onChange={(e) => setExpiry(e.target.value as typeof expiry)}>
              <option value="never">{t("routes-cuenta-claves.expiry_never")}</option>
              {EXPIRY_CHOICES.map((d) => (
                <option key={d} value={String(d)}>{t("routes-cuenta-claves.expiry_days", { days: d })}</option>
              ))}
            </select>
          </label>
          <div>
            <button type="submit" className={btn} disabled={busy || notConfigured}>{t("routes-cuenta-claves.create_submit")}</button>
          </div>
        </form>
      </section>

      <section className={box} aria-labelledby="claves-list">
        <h2 id="claves-list" className={h2}>{t("routes-cuenta-claves.list_title")}</h2>
        {rows.length === 0 ? (
          <p className="text-[13px] text-[var(--ink-3)]">{t("routes-cuenta-claves.list_none")}</p>
        ) : (
          <ul className="divide-y divide-[var(--hairline)]">
            {rows.map((k) => (
              <li key={k.id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-[13px]">
                <div className="min-w-0">
                  <div className="text-[var(--ink)] truncate">
                    {k.name ?? k.id} <span className="font-mono text-[11px] text-[var(--ink-3)]">{k.start ? `${k.start}...` : ""}</span>
                  </div>
                  <div className="kicker text-[var(--ink-3)]">
                    {t("routes-cuenta-claves.col_created")} {day(k.created_at)} · {t("routes-cuenta-claves.col_expires")}{" "}
                    {k.expires_at ? day(k.expires_at) : t("routes-cuenta-claves.never")} · {t("routes-cuenta-claves.col_last")}{" "}
                    {k.last_request ? day(k.last_request) : t("routes-cuenta-claves.never")}
                  </div>
                </div>
                <button type="button" className={btn} onClick={() => void revoke(k.id, k.name ?? k.id)}>{t("routes-cuenta-claves.revoke")}</button>
              </li>
            ))}
          </ul>
        )}
        <a href={DOCS_URL} target="_blank" rel="noreferrer" className="inline-block mt-4 text-[13px] text-[var(--accent)] hover:underline">
          {t("routes-cuenta-claves.docs")}
        </a>
      </section>
    </PageShell>
  );
}
