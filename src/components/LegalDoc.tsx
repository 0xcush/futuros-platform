import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { PageShell } from "@/components/PageShell";
import { useT } from "@/i18n/I18nProvider";

const CONTACT_EMAIL = "hola@futuros.xyz";

export type LegalSection = {
  /** Key stem under the namespace, e.g. "s1" → `routes-privacidad.s1_title`. */
  id: string;
  /** Number of bullet keys `sN_li1` … `sN_liK` to render (0 = none). */
  items?: number;
};

function paragraphs(text: string): string[] {
  return text
    .split(/\n\n+/)
    .map((p) => p.trim())
    .filter(Boolean);
}

function SectionBody({
  ns,
  section,
}: {
  ns: string;
  section: LegalSection;
}) {
  const t = useT();
  const body = t(`${ns}.${section.id}_body`);
  const itemCount = section.items ?? 0;

  return (
    <div id={section.id}>
      <h2 className="text-[var(--ink)] font-medium mb-2 text-[16px]">
        {t(`${ns}.${section.id}_title`)}
      </h2>
      <div className="space-y-3">
        {paragraphs(body).map((p, i) => (
          <p key={`${section.id}-p${i}`}>{p}</p>
        ))}
      </div>
      {itemCount > 0 ? (
        <ul className="mt-3 list-disc pl-5 space-y-1.5">
          {Array.from({ length: itemCount }, (_, i) => {
            const key = `${ns}.${section.id}_li${i + 1}`;
            return <li key={key}>{t(key)}</li>;
          })}
        </ul>
      ) : null}
    </div>
  );
}

/**
 * Shared shell for /privacidad and /terminos — multi-section legal copy with
 * optional bullet lists, updated stamp, contact mailto, and cross-link.
 */
export function LegalDoc({
  ns,
  sections,
  crossLink,
  footer,
}: {
  ns: "routes-privacidad" | "routes-terminos";
  sections: readonly LegalSection[];
  crossLink: { to: "/privacidad" | "/terminos"; labelKey: string };
  footer?: ReactNode;
}) {
  const t = useT();
  return (
    <PageShell crumb={t(`${ns}.crumb`)} title={t(`${ns}.title`)}>
      <p className="text-[13px] text-[var(--ink-3)] mb-3 font-mono tracking-wide">
        {t(`${ns}.updated`)}
      </p>
      <div className="space-y-3 text-[15px] text-[var(--ink-2)] leading-relaxed mb-8">
        {paragraphs(t(`${ns}.lede`)).map((p, i) => (
          <p key={`lede-${i}`}>{p}</p>
        ))}
      </div>
      <section className="space-y-8 text-[15px] text-[var(--ink-2)] leading-relaxed">
        {sections.map((section) => (
          <SectionBody key={section.id} ns={ns} section={section} />
        ))}
        <div id="contacto">
          <h2 className="text-[var(--ink)] font-medium mb-2 text-[16px]">
            {t(`${ns}.contact_title`)}
          </h2>
          <p>
            {t(`${ns}.contact_body`)}{" "}
            <a className="underline underline-offset-2" href={`mailto:${CONTACT_EMAIL}`}>
              {CONTACT_EMAIL}
            </a>
            .
          </p>
        </div>
      </section>
      {footer}
      <p className="mt-10 text-[13px] text-[var(--ink-3)]">
        <Link to={crossLink.to} className="underline underline-offset-2">
          {t(crossLink.labelKey)}
        </Link>
      </p>
    </PageShell>
  );
}
