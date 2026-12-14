import type { ChatCitation } from "@server/chat/types";
import type { Citation } from "@/types/parameter";

/** ChatCitation → registry Citation (which requires retrieved_at/url strings).
 *  Shared so the launcher's one-tap starter registers chips identically —
 *  two shapes of the same mapping is how a chip silently stops resolving.
 *  Lives outside ChatPanel so the launcher can use it without pulling the
 *  lazily-loaded panel into the entry chunk. */
export function registerInto(register: (cs: Citation[]) => void, items: ChatCitation[]) {
  register(
    items.map((c) => ({
      id: c.id,
      source: c.source,
      title: c.title,
      url: c.url || undefined,
      retrieved_at: c.retrieved_at ?? "",
      year: c.year,
    })),
  );
}
