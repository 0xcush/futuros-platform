// Lowercase + diacritic folding shared by the chat tools, so "Chocó", "choco"
// and "CHOCO" are one token. Two call sites differ on purpose:
//  - `property: true` strips every Unicode Diacritic (also ASCII ^ and `),
//    the default strips only combining marks U+0300–U+036F.
//  - `trim: true` also trims surrounding whitespace.
export function fold(v: unknown, opts: { property?: boolean; trim?: boolean } = {}): string {
  const s = String(v ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(opts.property ? /\p{Diacritic}/gu : /[\u0300-\u036f]/g, "");
  return opts.trim ? s.trim() : s;
}
