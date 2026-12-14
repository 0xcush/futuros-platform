// SSE drain for the head-to-head eval. Ported from scripts/chat-eval.ts,
// adding `truncated` (the `done.truncated` flag the eval needs for D6) and
// dropping the fields this harness does not use.

export interface Drained {
  text: string;
  citeIds: Set<string>;
  tools: string[];
  hadDone: boolean;
  hadError: boolean;
  truncated: boolean;
}

export async function drain(stream: ReadableStream<Uint8Array>): Promise<Drained> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  const out: Drained = {
    text: "", citeIds: new Set(), tools: [],
    hadDone: false, hadError: false, truncated: false,
  };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let i: number;
    while ((i = buf.indexOf("\n\n")) !== -1) {
      const block = buf.slice(0, i);
      buf = buf.slice(i + 2);
      let event = "message";
      const dl: string[] = [];
      for (const line of block.split("\n")) {
        if (line.startsWith("event:")) event = line.slice(6).trim();
        else if (line.startsWith("data:")) dl.push(line.slice(5).trim());
      }
      if (!dl.length) continue;
      const payload = JSON.parse(dl.join("\n"));
      if (event === "text") out.text += payload.d;
      // The server wipes interstitial narration and re-streams a reshaped
      // answer; replay those semantics so `text` is what the USER sees.
      else if (event === "reset_text" || event === "revising") out.text = "";
      else if (event === "tool") out.tools.push(payload.name);
      else if (event === "citations") for (const c of payload.items) out.citeIds.add(c.id);
      else if (event === "error") out.hadError = true;
      else if (event === "done") {
        out.hadDone = true;
        out.truncated = payload.truncated === true;
      }
    }
  }
  return out;
}
