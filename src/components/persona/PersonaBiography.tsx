import type {
  AwardEntry,
  CareerEntry,
  EducationEntry,
  ExtendedPersona,
  PublicationEntry,
  SocialMediaEntry,
} from "@/types/persona";
import { useT } from "@/i18n/I18nProvider";

/**
 * Deep-research biographical layer — renders the fields produced by the
 * persona-deepen pass (education, career timeline, awards, publications,
 * social presence, plus an identity strip). All sections self-hide when
 * empty, so partially-deepened profiles degrade gracefully.
 */

/** Proper-noun platform labels (untranslated); Spanish labels resolve via i18n. */
const SOCIAL_LABEL: Partial<Record<SocialMediaEntry["platform"], string>> = {
  x: "X",
  linkedin: "LinkedIn",
  instagram: "Instagram",
  facebook: "Facebook",
  youtube: "YouTube",
  tiktok: "TikTok",
  threads: "Threads",
  bluesky: "Bluesky",
  github: "GitHub",
};

/** i18n key suffix for each publication type. */
const PUB_LABEL_KEY: Record<NonNullable<PublicationEntry["type"]>, string> = {
  book: "pub_book",
  paper: "pub_paper",
  article: "pub_article",
  report: "pub_report",
  dataset: "pub_dataset",
  other: "pub_other",
};

/** "2014" + "2023" → "2014 – 2023"; open end → "2014 – presente". */
function span(
  t: (k: string) => string,
  start?: string | null,
  end?: string | null,
): string {
  const s = (start || "").trim();
  const e = (end || "").trim();
  if (!s && !e) return "";
  if (s && !e)
    return `${s} – ${t("components-persona-PersonaBiography.present")}`;
  if (!s && e) return e;
  return `${s} – ${e}`;
}

/** Sort a career list most-recent-first using start (then end) as the key. */
function byRecency(a: CareerEntry, b: CareerEntry): number {
  const ka = (a.start || a.end || "").trim();
  const kb = (b.start || b.end || "").trim();
  // open-ended (current) roles float to the top
  const oa = a.start && !a.end ? 1 : 0;
  const ob = b.start && !b.end ? 1 : 0;
  if (oa !== ob) return ob - oa;
  return kb.localeCompare(ka);
}

export function PersonaBiography({ profile }: { profile: ExtendedPersona }) {
  const t = useT();
  const {
    also_known_as,
    birth_place,
    birth_year,
    languages,
    education,
    career,
    awards,
    publications,
    social_media,
  } = profile;

  const hasIdentity =
    birth_place ||
    birth_year ||
    (languages && languages.length > 0) ||
    (also_known_as && also_known_as.length > 0);

  const hasAny =
    hasIdentity ||
    (education && education.length > 0) ||
    (career && career.length > 0) ||
    (awards && awards.length > 0) ||
    (publications && publications.length > 0) ||
    (social_media && social_media.length > 0);

  if (!hasAny) return null;

  return (
    <>
      {hasIdentity && (
        <section>
          <h2 className="kicker mb-2">
            {t("components-persona-PersonaBiography.heading_biographical_data")}
          </h2>
          <dl className="grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-3 text-[12px]">
            {birth_year && (
              <Fact
                label={t("components-persona-PersonaBiography.label_birth")}
                value={String(birth_year)}
              />
            )}
            {birth_place && (
              <Fact
                label={t("components-persona-PersonaBiography.label_place")}
                value={birth_place}
              />
            )}
            {languages && languages.length > 0 && (
              <Fact
                label={t("components-persona-PersonaBiography.label_languages")}
                value={languages.join(", ")}
              />
            )}
            {also_known_as && also_known_as.length > 0 && (
              <Fact
                label={t(
                  "components-persona-PersonaBiography.label_also_known_as",
                )}
                value={also_known_as.join(" · ")}
              />
            )}
          </dl>
        </section>
      )}

      {education && education.length > 0 && (
        <section>
          <h2 className="kicker mb-3">
            {t("components-persona-PersonaBiography.heading_education")}
          </h2>
          <ul className="space-y-2">
            {education.map((e, i) => (
              <EducationRow key={i} e={e} />
            ))}
          </ul>
        </section>
      )}

      {career && career.length > 0 && (
        <section>
          <h2 className="kicker mb-3">
            {t("components-persona-PersonaBiography.heading_career")}
          </h2>
          <ol className="relative border-l border-[var(--hairline)] ml-1 space-y-3 pl-4">
            {[...career].sort(byRecency).map((c, i) => (
              <CareerRow key={i} c={c} />
            ))}
          </ol>
        </section>
      )}

      {awards && awards.length > 0 && (
        <section>
          <h2 className="kicker mb-3">
            {t("components-persona-PersonaBiography.heading_awards")}
          </h2>
          <ul className="space-y-1.5 text-[13px]">
            {awards.map((a, i) => (
              <AwardRow key={i} a={a} />
            ))}
          </ul>
        </section>
      )}

      {publications && publications.length > 0 && (
        <section>
          <h2 className="kicker mb-3">
            {t("components-persona-PersonaBiography.heading_publications")}
          </h2>
          <ul className="space-y-1.5 text-[13px]">
            {publications.map((p, i) => (
              <PublicationRow key={i} p={p} />
            ))}
          </ul>
        </section>
      )}

      {social_media && social_media.length > 0 && (
        <section>
          <h2 className="kicker mb-2">
            {t("components-persona-PersonaBiography.heading_digital_presence")}
          </h2>
          <div className="flex flex-wrap gap-1.5">
            {social_media.map((s, i) => (
              <SocialChip key={i} s={s} />
            ))}
          </div>
        </section>
      )}
    </>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="kicker mb-0.5">{label}</dt>
      <dd className="text-[var(--ink)] leading-snug">{value}</dd>
    </div>
  );
}

function EducationRow({ e }: { e: EducationEntry }) {
  const degree = [e.degree, e.field].filter(Boolean).join(" · ");
  return (
    <li className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] px-3 py-2">
      <p className="text-[13px] text-[var(--ink)]">
        {degree || e.institution}
      </p>
      {degree && (
        <p className="text-[12px] text-[var(--ink-2)] mt-0.5">{e.institution}</p>
      )}
      <p className="text-[10px] font-mono text-[var(--ink-3)] uppercase tracking-wider mt-0.5">
        {[e.country, e.year].filter(Boolean).join(" · ")}
      </p>
    </li>
  );
}

function CareerRow({ c }: { c: CareerEntry }) {
  const t = useT();
  const current = c.start && !c.end;
  return (
    <li className="relative">
      <span
        className={`absolute -left-[21px] top-1 w-2 h-2 rounded-full border ${
          current
            ? "bg-[var(--accent)] border-[var(--accent)]"
            : "bg-[var(--bg)] border-[var(--ink-3)]"
        }`}
      />
      <p className="text-[13px] text-[var(--ink)] leading-snug">{c.role}</p>
      <p className="text-[12px] text-[var(--ink-2)]">{c.organization}</p>
      <p className="text-[10px] font-mono text-[var(--ink-3)] tabular-nums mt-0.5">
        {span(t, c.start, c.end)}
      </p>
      {c.note && (
        <p className="text-[11px] text-[var(--ink-3)] mt-0.5 leading-snug max-w-2xl">
          {c.note}
        </p>
      )}
    </li>
  );
}

function AwardRow({ a }: { a: AwardEntry }) {
  return (
    <li className="flex flex-wrap items-baseline gap-x-2 text-[var(--ink-2)]">
      {a.year && (
        <span className="font-mono text-[11px] text-[var(--ink-3)] tabular-nums shrink-0">
          {a.year}
        </span>
      )}
      <span className="text-[var(--ink)]">{a.title}</span>
      {a.organization && (
        <span className="text-[var(--ink-3)]">· {a.organization}</span>
      )}
      {a.url && (
        <a
          href={a.url}
          target="_blank"
          rel="noreferrer noopener"
          className="text-[var(--accent)] hover:text-[var(--accent-2)] font-mono"
        >
          ↗
        </a>
      )}
    </li>
  );
}

function PublicationRow({ p }: { p: PublicationEntry }) {
  const t = useT();
  return (
    <li className="flex flex-wrap items-baseline gap-x-2 text-[var(--ink-2)]">
      {p.year && (
        <span className="font-mono text-[11px] text-[var(--ink-3)] tabular-nums shrink-0">
          {p.year}
        </span>
      )}
      {p.type && (
        <span className="font-mono text-[9px] uppercase tracking-wider px-1 py-0.5 bg-[var(--paper-2)] border border-[var(--hairline)] rounded-[2px] text-[var(--ink-3)] shrink-0">
          {t(
            `components-persona-PersonaBiography.${PUB_LABEL_KEY[p.type]}`,
          )}
        </span>
      )}
      {p.url ? (
        <a
          href={p.url}
          target="_blank"
          rel="noreferrer noopener"
          className="text-[var(--ink)] hover:text-[var(--accent)] underline-offset-2 hover:underline"
        >
          {p.title}
        </a>
      ) : (
        <span className="text-[var(--ink)]">{p.title}</span>
      )}
      {p.venue && <span className="text-[var(--ink-3)]">· {p.venue}</span>}
    </li>
  );
}

function SocialChip({ s }: { s: SocialMediaEntry }) {
  const t = useT();
  const label =
    s.platform === "personal_site"
      ? t("components-persona-PersonaBiography.social_personal_site")
      : s.platform === "other"
        ? t("components-persona-PersonaBiography.social_other")
        : (SOCIAL_LABEL[s.platform] ?? s.platform);
  const text = s.handle ? `${label} ${s.handle}` : label;
  const href =
    s.url ||
    (s.platform === "x" && s.handle
      ? `https://x.com/${s.handle.replace(/^@/, "")}`
      : undefined);
  const cls =
    "text-[11px] px-2 py-0.5 font-mono rounded-[2px] border border-[var(--hairline)] text-[var(--ink-2)]";
  if (!href) return <span className={cls}>{text}</span>;
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer noopener"
      className={`${cls} hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors`}
    >
      ↗ {text}
    </a>
  );
}
