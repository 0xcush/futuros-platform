import { useEffect, useState } from "react";
import { PageShell } from "@/components/PageShell";
import { useLang, useT, type Lang } from "@/i18n/I18nProvider";
import {
  clearAllQueues,
  readQueue,
  type EmailCapture,
  type IntroRequest,
  type PilotSubmission,
} from "@/lib/local-queue";

interface State {
  pilots: PilotSubmission[];
  intros: IntroRequest[];
  emails: EmailCapture[];
}

// UI language → BCP-47 locale for the queue timestamps. Explicit three-way map:
// a bare toLocaleString() follows the reader's OS locale, so two readers who both
// chose EN see different stamps. "es-419" is byte-identical to en-US, so it is
// not a usable stand-in for pt-BR.
const DATE_LOCALE: Record<Lang, string> = { es: "es", en: "en-US", pt: "pt-BR" };

function readAll(): State {
  return {
    pilots: readQueue<PilotSubmission>("futuros_q_pilots"),
    intros: readQueue<IntroRequest>("futuros_q_intros"),
    emails: readQueue<EmailCapture>("futuros_q_email_capture"),
  };
}

export function BuzonPage() {
  const t = useT();
  const { lang } = useLang();
  const [data, setData] = useState<State>(readAll);

  useEffect(() => {
    const refresh = () => setData(readAll());
    refresh();
    window.addEventListener("futuros:queue", refresh as EventListener);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener("futuros:queue", refresh as EventListener);
      window.removeEventListener("storage", refresh);
    };
  }, []);

  const exportJson = () => {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `futuros-buzon-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleClear = () => {
    if (window.confirm(t("forms.buzon.confirm_clear"))) {
      clearAllQueues();
      setData(readAll());
    }
  };

  const totalCount = data.pilots.length + data.intros.length + data.emails.length;

  return (
    <PageShell crumb={t("nav.buzon")} title={t("forms.buzon.title")} showShare={false}>
      <p className="text-[var(--ink-2)] mb-6 max-w-2xl">{t("forms.buzon.lede")}</p>

      <div className="flex items-center gap-3 mb-8">
        <span className="kicker">total · {totalCount}</span>
        <button
          onClick={exportJson}
          className="border border-[var(--hairline)] px-3 py-1 font-mono text-[11px] tracking-[0.16em] uppercase text-[var(--ink-2)] hover:text-[var(--accent)] hover:border-[var(--accent)]"
        >
          {t("forms.buzon.export_json")}
        </button>
        <button
          onClick={handleClear}
          className="border border-[var(--hairline)] px-3 py-1 font-mono text-[11px] tracking-[0.16em] uppercase text-[var(--ink-3)] hover:text-[var(--bad)] hover:border-[var(--bad)]"
        >
          {t("forms.buzon.clear")}
        </button>
      </div>

      <Section title={t("forms.buzon.section.pilots")} count={data.pilots.length}>
        {data.pilots.length === 0 ? (
          <Empty t={t} />
        ) : (
          <ul className="grid gap-2">
            {data.pilots.map((p) => (
              <li key={p.id} className="border border-[var(--hairline)] p-3 text-sm">
                <div className="kicker mb-1">
                  {new Date(p.ts).toLocaleString(DATE_LOCALE[lang])} · {p.country} · {p.parameter} · {p.lang}
                </div>
                <div className="text-[var(--ink)]">
                  <strong>{p.name}</strong> &lt;{p.email}&gt;
                </div>
                <p className="text-[var(--ink-2)] mt-1 whitespace-pre-wrap">{p.abstract}</p>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title={t("forms.buzon.section.intros")} count={data.intros.length}>
        {data.intros.length === 0 ? (
          <Empty t={t} />
        ) : (
          <ul className="grid gap-2">
            {data.intros.map((it) => (
              <li key={it.id} className="border border-[var(--hairline)] p-3 text-sm">
                <div className="kicker mb-1">
                  {new Date(it.ts).toLocaleString(DATE_LOCALE[lang])} · target: {it.target} · {it.lang}
                </div>
                <div className="text-[var(--ink)]">
                  <strong>{it.name}</strong> &lt;{it.email}&gt;
                </div>
                <p className="text-[var(--ink-2)] mt-1 whitespace-pre-wrap">{it.context}</p>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title={t("forms.buzon.section.email_capture")} count={data.emails.length}>
        {data.emails.length === 0 ? (
          <Empty t={t} />
        ) : (
          <ul className="grid gap-1">
            {data.emails.map((e) => (
              <li key={e.id} className="border border-[var(--hairline)] p-2 text-sm font-mono">
                <span className="kicker mr-2">{new Date(e.ts).toLocaleString(DATE_LOCALE[lang])}</span>
                <span className="text-[var(--ink)]">{e.email}</span>
                <span className="kicker ml-2">· {e.source}</span>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </PageShell>
  );
}

function Section({
  title,
  count,
  children,
}: {
  title: string;
  count: number;
  children: React.ReactNode;
}) {
  return (
    <section className="mb-10">
      <h2 className="font-mono text-[12px] tracking-[0.22em] uppercase text-[var(--ink-2)] mb-3">
        {title} <span className="text-[var(--accent)]">· {count}</span>
      </h2>
      {children}
    </section>
  );
}

function Empty({ t }: { t: (k: string) => string }) {
  return <div className="text-[var(--ink-3)] text-sm">{t("forms.buzon.empty")}</div>;
}
