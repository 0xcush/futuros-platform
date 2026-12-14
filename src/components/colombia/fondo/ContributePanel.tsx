import { useEffect, useMemo, useState } from "react";
import type { CounterpartyType } from "@/types/colombia";
import { useLang, useT } from "@/i18n/I18nProvider";
import { DemoBanner } from "@/components/colombia/shared/DemoBanner";
import { CopAmount } from "@/components/colombia/shared/CopAmount";
import { downloadFile } from "@/lib/chat-export";
import {
  clearPledges,
  newPledgeId,
  pledgedTotal,
  pushPledge,
  readPledges,
  type FondoPledge,
} from "./pledge-queue";
import { exportStamp } from "./export";
import { Chip, CrossStreamLink, DATE_LOCALE, Pill } from "./ui";

/**
 * «Contribuir» — the intake flow, demonstrated end to end without moving a peso.
 *
 * The Fondo Milagro does not legally exist yet, so a form that took a card number
 * would be a lie with a payment processor attached. Instead the pledge is queued
 * in this browser and exportable as JSON — the same demo-buzón pattern the rest
 * of the platform uses for actions that need a back office that isn't built.
 * What the pitch is showing here is the SHAPE of the intake (who contributes,
 * under what instrument, at what amount), which is the part the fund's operators
 * would have to agree on before any rail is wired.
 */

const DONOR_TYPES: CounterpartyType[] = [
  "privado",
  "persona",
  "internacional",
  "multilateral",
  "nacion",
];

export function ContributePanel() {
  const t = useT();
  const { lang } = useLang();
  const [tab, setTab] = useState<"nacional" | "internacional">("nacional");
  const [pledges, setPledges] = useState<FondoPledge[]>([]);
  const [donorType, setDonorType] = useState<CounterpartyType>("privado");
  const [amount, setAmount] = useState("");
  const [org, setOrg] = useState("");
  const [contact, setContact] = useState("");
  const [note, setNote] = useState("");
  const [status, setStatus] = useState<"idle" | "ok" | "invalid">("idle");

  useEffect(() => {
    const refresh = () => setPledges(readPledges());
    refresh();
    window.addEventListener("futuros:queue", refresh as EventListener);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener("futuros:queue", refresh as EventListener);
      window.removeEventListener("storage", refresh);
    };
  }, []);

  const total = useMemo(() => pledgedTotal(pledges), [pledges]);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const parsed = Number(amount.replace(/[^\d]/g, ""));
    if (!org.trim() || !Number.isFinite(parsed) || parsed <= 0) {
      setStatus("invalid");
      return;
    }
    pushPledge({
      id: newPledgeId(),
      ts: new Date().toISOString(),
      donor_type: donorType,
      amount_cop: parsed,
      org: org.trim(),
      contact: contact.trim() || undefined,
      note: note.trim() || undefined,
      lang,
    });
    setPledges(readPledges());
    setStatus("ok");
    setAmount("");
    setOrg("");
    setContact("");
    setNote("");
  };

  const exportPledges = () => {
    downloadFile(
      `fondo-milagro-intenciones-${exportStamp(new Date())}.json`,
      JSON.stringify({ demo: true, exported_at: new Date().toISOString(), pledges }, null, 2),
      "application/json",
    );
  };

  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,340px)]">
      <div className="min-w-0 border border-[var(--hairline)] rounded-[2px] bg-[var(--paper)] px-5 py-4">
        <DemoBanner detail={t("colombia.fondo.contribute.demo_note")} />

        <div className="mt-4 flex flex-wrap items-center gap-1.5">
          <Pill active={tab === "nacional"} onClick={() => setTab("nacional")}>
            {t("colombia.fondo.contribute.tab_nacional")}
          </Pill>
          <Pill active={tab === "internacional"} onClick={() => setTab("internacional")}>
            {t("colombia.fondo.contribute.tab_internacional")}
          </Pill>
        </div>

        {tab === "nacional" ? (
          <form className="mt-4 grid gap-3" onSubmit={submit}>
            <div>
              <span className="kicker">{t("colombia.fondo.contribute.f_type")}</span>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {DONOR_TYPES.map((dt) => (
                  <Pill key={dt} active={donorType === dt} onClick={() => setDonorType(dt)}>
                    {t(`colombia.fondo.type.${dt}`)}
                  </Pill>
                ))}
              </div>
            </div>

            <Labeled label={t("colombia.fondo.contribute.f_org")} htmlFor="fondo-org">
              <input
                id="fondo-org"
                value={org}
                onChange={(e) => setOrg(e.target.value)}
                className={inputClass}
                placeholder={t("colombia.fondo.contribute.ph_org")}
              />
            </Labeled>

            <Labeled label={t("colombia.fondo.contribute.f_amount")} htmlFor="fondo-amount">
              <input
                id="fondo-amount"
                inputMode="numeric"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className={inputClass}
                placeholder={t("colombia.fondo.contribute.ph_amount")}
              />
            </Labeled>

            <Labeled label={t("colombia.fondo.contribute.f_contact")} htmlFor="fondo-contact">
              <input
                id="fondo-contact"
                value={contact}
                onChange={(e) => setContact(e.target.value)}
                className={inputClass}
                placeholder={t("colombia.fondo.contribute.ph_contact")}
              />
            </Labeled>

            <Labeled label={t("colombia.fondo.contribute.f_note")} htmlFor="fondo-note">
              <textarea
                id="fondo-note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                rows={2}
                className={inputClass}
                placeholder={t("colombia.fondo.contribute.ph_note")}
              />
            </Labeled>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="submit"
                className="border border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-2)] rounded-[2px] px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.16em] transition-colors hover:bg-[var(--accent)] hover:text-[var(--accent-contrast)]"
              >
                {t("colombia.fondo.contribute.submit")}
              </button>
              {status === "ok" && <Chip tone="good">{t("colombia.fondo.contribute.ok")}</Chip>}
              {status === "invalid" && (
                <Chip tone="bad">{t("colombia.fondo.contribute.invalid")}</Chip>
              )}
            </div>
          </form>
        ) : (
          <div className="mt-4">
            <p className="max-w-[68ch] text-xs leading-relaxed text-[var(--ink-2)]">
              {t("colombia.fondo.contribute.wire_body")}
            </p>
            <code className="mt-2 block overflow-x-auto whitespace-pre rounded-[2px] border border-[var(--hairline)] bg-[var(--bg-soft)] px-3 py-2 font-mono text-[10px] text-[var(--ink-2)]">
              {[
                "BENEFICIARIO   : Fondo Milagro (pendiente de constitución)",
                "BANCO          : —",
                "SWIFT / ABA    : —",
                "CUENTA         : —",
                "REFERENCIA     : FM-<país>-<aportante>",
              ].join("\n")}
            </code>
            <p className="mt-2 max-w-[68ch] text-xs leading-relaxed text-[var(--ink-3)]">
              {t("colombia.fondo.contribute.wire_note")}
            </p>
            <div className="mt-3">
              <CrossStreamLink
                to="/colombia/logistica"
                className="kicker border border-[var(--hairline)] px-2 py-1 transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
              >
                ◌ {t("colombia.fondo.contribute.points_link")}
              </CrossStreamLink>
            </div>
          </div>
        )}
      </div>

      <aside className="border border-[var(--hairline)] rounded-[2px] bg-[var(--paper)] px-4 py-3">
        <div className="flex items-baseline justify-between gap-2">
          <span className="kicker">{t("colombia.fondo.contribute.queue_title")}</span>
          <span className="font-mono text-[10px] text-[var(--ink-3)] tabular-nums">
            {pledges.length}
          </span>
        </div>

        {pledges.length === 0 ? (
          <p className="mt-2 text-xs text-[var(--ink-3)]">
            {t("colombia.fondo.contribute.queue_empty")}
          </p>
        ) : (
          <>
            <div className="mt-2">
              <CopAmount cop={total} showUsd />
            </div>
            <ul className="mt-2 grid gap-1.5">
              {pledges.slice(0, 8).map((p) => (
                <li
                  key={p.id}
                  className="border border-[var(--hairline)] rounded-[2px] px-2 py-1.5"
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-[11px] text-[var(--ink)]">{p.org}</span>
                    <CopAmount cop={p.amount_cop} size="xs" />
                  </div>
                  <div className="mt-0.5 font-mono text-[9px] text-[var(--ink-3)]">
                    {t(`colombia.fondo.type.${p.donor_type}`)} ·{" "}
                    {new Date(p.ts).toLocaleDateString(DATE_LOCALE[lang])}
                  </div>
                </li>
              ))}
            </ul>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <Pill onClick={exportPledges}>{t("colombia.fondo.contribute.export")}</Pill>
              <Pill onClick={() => { clearPledges(); setPledges([]); }}>
                {t("colombia.fondo.contribute.clear")}
              </Pill>
            </div>
          </>
        )}
      </aside>
    </div>
  );
}

const inputClass =
  "mt-1 w-full rounded-[2px] border border-[var(--hairline)] bg-[var(--paper)] px-2 py-1 text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[var(--accent)] focus:outline-none";

function Labeled({
  label,
  htmlFor,
  children,
}: {
  label: string;
  htmlFor: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label className="kicker" htmlFor={htmlFor}>
        {label}
      </label>
      {children}
    </div>
  );
}
