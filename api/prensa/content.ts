// Vercel function: GET /api/prensa/content?slug=…. Brief text from
// server/prensa/content/<slug>.json, only with that slug's unlock cookie.

import { handleContent } from "../../server/prensa/handler.js";

export const config = { maxDuration: 10 };

export function GET(req: Request): Promise<Response> {
  return handleContent(req);
}
