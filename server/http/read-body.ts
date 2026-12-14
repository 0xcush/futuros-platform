import { BodyTooLargeError, readJsonLimited } from "./body-limit.js";
import type { JsonFn } from "./json.js";

export type ReadBodyOptions = {
  /** Builds the error responses (each endpoint family has its own headers). */
  respond: JsonFn;
  /** Error bodies carry `ok: false` (the prensa/investigacion shape). */
  okFlag?: boolean;
  /** Reject anything that is not a plain JSON object (arrays, null, scalars). */
  objectOnly?: boolean;
};

/** Read a size-capped JSON body: 413 `body_too_large`, 400 `bad_request`. */
export async function readBody(
  req: Request,
  maxBytes: number,
  opts: ReadBodyOptions,
): Promise<{ body: unknown } | { response: Response }> {
  const fail = (error: string, status: number) =>
    ({ response: opts.respond(opts.okFlag ? { ok: false, error } : { error }, status) });
  try {
    const raw = await readJsonLimited(req, maxBytes);
    if (opts.objectOnly && (!raw || typeof raw !== "object" || Array.isArray(raw))) return fail("bad_request", 400);
    return { body: raw };
  } catch (e) {
    if (e instanceof BodyTooLargeError) return fail("body_too_large", 413);
    return fail("bad_request", 400);
  }
}
