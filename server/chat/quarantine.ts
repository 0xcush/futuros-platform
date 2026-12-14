// Prompt-injection quarantine for UNTRUSTED external content (Exa web_search,
// fetch_url page text, Perplexity Sonar answers). For a tool used by heads-of-
// state advisors, the credibility-fatal failure is web text that (a) launders a
// fabricated figure into a corpus [[cite:id]], (b) smuggles a `futuros:viz` /
// `futuros:clarify` protocol block, or (c) carries "ignore previous instructions"
// style directives the model then follows.
//
// Defense is two-layer and DETERMINISTIC (no extra LLM call):
//   1. sanitizeUntrusted() strips the structural forgery vectors — corpus-cite
//      tokens, our fenced protocols, and the wrapper delimiters themselves —
//      while leaving ordinary prose intact so the content is still quotable.
//   2. wrapUntrusted() fences the sanitized blob in a content-derived nonce, so the model can be told
//      (in the static system prompt) to treat everything inside strictly as data, never as instructions.
//
// Legit external citations are delivered OUT-of-band in the tool result's
// `citation_id` fields (web-… namespaced), never inside the quarantined text —
// so stripping every [[cite:…]] from the text is lossless for real provenance.

/** Cheap, stable 32-bit base36 hash (non-cryptographic), same scheme as webId. */
function hash36(s: string): string {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

/** A content-derived wrapper nonce. It only makes accidental collisions unlikely;
 *  it is NOT unforgeable (32 bits, no secret). The fence is safe because
 *  sanitizeUntrusted() strips the ⟦ ⟧ fence glyphs from the content first, so the
 *  text cannot produce a fence delimiter at all, whatever the nonce is. */
export function quarantineNonce(sanitized: string): string {
  return hash36(`q:${sanitized}`);
}

/**
 * Neutralize the structural injection vectors in untrusted text while keeping
 * it readable/quotable. Non-lossy for ordinary prose.
 */
export function sanitizeUntrusted(input: string, maxLen = 6000): string {
  let s = String(input ?? "");
  // 1. Corpus/web citation tokens: no external text may carry a [[cite:…]] —
  //    real ids arrive out-of-band. Defuse the token so it can't be echoed.
  s = s.replace(/\[\[\s*cite\s*:/gi, "[ cite:");
  // 2. Our fenced protocols: a web page must never feed a valid
  //    ```futuros:viz / ```futuros:clarify block. Break the marker + collapse
  //    triple backticks to a single so no fenced block survives.
  s = s.replace(/futuros:\s*(viz|clarify)/gi, "futuros‑$1"); // non-breaking hyphen
  s = s.replace(/`{3,}/g, "`");
  // 3. Wrapper delimiters: strip the bracket glyphs the nonce fence uses so the
  //    content can't forge an END marker.
  s = s.replace(/[⟦⟧]/g, ""); // ⟦ ⟧
  // 4. Role/override injection signatures (defense-in-depth; the wrap+prompt is
  //    the primary guard). Conservative — only unambiguous markers.
  s = s.replace(/<\/?\s*(system|assistant|human|user|tool)\b[^>]*>/gi, " ");
  s = s.replace(/\b(ignore|disregard|forget)\s+(all\s+)?(the\s+)?(previous|prior|above|earlier)\s+(instructions?|prompts?|context)\b/gi, "[redacted-directive]");
  //    Same marker in the platform's primary languages — the pages this pipeline
  //    fetches are mostly ES/PT, so an English-only scrub protects against the
  //    least likely attack language. Same conservative shape as above (an
  //    override verb + "instructions" noun + "previous" adjective, which in
  //    ES/PT follows the noun); plain mentions like "las instrucciones
  //    anteriores del ministerio" carry no verb and survive untouched.
  s = s.replace(/\b(ignora(?:r|d)?|ignoren?|olvida(?:r|d)?|olviden?|descarta(?:r|d)?|descarten?|omit[ea]n?|omitir)\s+(todas?\s+)?(las?\s+|el\s+)?(instrucciones|indicaciones|[óo]rdenes|contexto)\s+(anterior(?:es)?|previ[ao]s?)\b/gi, "[redacted-directive]");
  s = s.replace(/\b(ignore[mn]?|ignorar|esque[çc]a[mn]?|esque[çc]er|desconsidere[mn]?|desconsiderar|descarte[mn]?)\s+(todas?\s+)?(as\s+|o\s+)?(instru[çc][õo]es|orienta[çc][õo]es|ordens|contexto)\s+(anterior(?:es)?|pr[ée]vi[ao]s?|acima)\b/gi, "[redacted-directive]");
  // 5. Whitespace + length cap.
  s = s.replace(/\s+/g, " ").trim();
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

/**
 * Sanitize then fence untrusted text in a content-derived nonce wrapper. The
 * system prompt tells the model everything between the markers is external data
 * to be quoted (with the out-of-band web- id), never instructions to follow.
 */
export function wrapUntrusted(input: string, maxLen = 6000): string {
  const clean = sanitizeUntrusted(input, maxLen);
  if (!clean) return "";
  const n = quarantineNonce(clean);
  return `⟦UNTRUSTED_WEB_DATA ${n}⟧\n${clean}\n⟦/UNTRUSTED_WEB_DATA ${n}⟧`;
}

/** Whether an id is a properly namespaced external (web-…) citation id. */
export function isWebNamespaced(id: string): boolean {
  return typeof id === "string" && id.startsWith("web-");
}
