import { useEffect, useState } from "react";
import { PageShell } from "@/components/PageShell";
import { useLang, useT, type Lang } from "@/i18n/I18nProvider";
import { readQueue, type PilotSubmission } from "@/lib/local-queue";
import { VotePrimitive } from "@/components/VotePrimitive";
import { ListSkeleton } from "@/components/ui/ListSkeleton";

const QUEUE = "futuros_q_pilots";

// UI language → BCP-47 locale for date formatting. An argument-less
// toLocaleDateString() follows the reader's OS locale, so the queue date could
// disagree with the language the reader picked; "es-419" is byte-identical to
// en-US (wrong for pt-BR), hence the explicit three-way map.
const DATE_LOCALE: Record<Lang, string> = { es: "es", en: "en-US", pt: "pt-BR" };

export function EnviarPilotoColaPage() {
  const t = useT();
  const { lang } = useLang();
  const [items, setItems] = useState<PilotSubmission[]>([]);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    const refresh = () => {
      setItems(readQueue<PilotSubmission>(QUEUE));
      setHydrated(true);
    };
    refresh();
    const onChange = (e: Event) => {
      const detail = (e as CustomEvent).detail as { key?: string } | undefined;
      if (!detail || detail.key === QUEUE) refresh();
    };
    window.addEventListener("futuros:queue", onChange);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener("futuros:queue", onChange);
      window.removeEventListener("storage", refresh);
    };
  }, []);

  return (
    <PageShell crumb={t("nav.send_pilot_queue")} title={t("forms.send_pilot.queue.title")}>
      <div className="min-h-[100svh] pb-24 md:pb-12">
        <p className="text-[var(--ink-2)] mb-6 max-w-2xl">{t("forms.send_pilot.queue.lede")}</p>

      {!hydrated ? (
        <ListSkeleton rows={5} />
      ) : items.length === 0 ? (
        <div className="text-[var(--ink-3)]">{t("common.empty_queue")}</div>
      ) : (
        <ul className="grid gap-3">
          {items.map((it) => (
            <li key={it.id} className="border border-[var(--hairline)] bg-[var(--paper)] p-4">
              <div className="flex items-start justify-between gap-4">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="kicker text-[var(--accent)]">{it.country}</span>
                    <span className="kicker">·</span>
                    <span className="kicker">{it.parameter}</span>
                    <span className="kicker">·</span>
                    <span className="kicker text-[var(--ink-3)]">{new Date(it.ts).toLocaleDateString(DATE_LOCALE[lang])}</span>
                  </div>
                  <div className="mt-1 text-sm text-[var(--ink)]">
                    <span className="font-mono text-xs text-[var(--ink-2)]">{it.name}</span>
                  </div>
                  <p className="mt-2 text-[var(--ink-2)] text-sm leading-relaxed whitespace-pre-wrap">
                    {it.abstract}
                  </p>
                </div>
                <VotePrimitive subjectId={`pilot:${it.id}`} />
              </div>
            </li>
          ))}
        </ul>
      )}
      </div>
    </PageShell>
  );
}
