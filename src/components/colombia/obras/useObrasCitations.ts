import { useEffect } from "react";
import { useCitations } from "@/components/citations/CitationDrawer";
import { useColombiaCitations } from "@/components/colombia/shared/useColombiaData";

/**
 * Feed the Colombia source records into the platform's citation registry.
 *
 * `<Traced/>` renders a `<CiteRef/>` marker that resolves its id against that
 * registry. Colombia's sources live in their own file, so without this the
 * markers would fall back to a *synthetic* record reconstructed from the id
 * alone — a made-up publisher and title presented as evidence, on a page whose
 * entire argument is that its numbers are traceable. Registering the real
 * records is what makes the footnote on "1.819 sedes educativas" open the UNGRD
 * balance instead of a guess.
 *
 * Idempotent: the registry is a Map keyed by id, so mounting this on both the
 * index and the detail page re-registers the same six records harmlessly.
 */
export function useObrasCitations(): void {
  const { registerCitations } = useCitations();
  const { data } = useColombiaCitations();

  useEffect(() => {
    if (!data?.citations?.length) return;
    registerCitations(
      data.citations.map((c) => ({
        id: c.id,
        source: c.source,
        title: c.title,
        url: c.url,
        retrieved_at: c.retrieved_at,
        year: c.year,
        notes: c.note,
      })),
    );
  }, [data, registerCitations]);
}
