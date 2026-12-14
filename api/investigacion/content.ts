// Vercel function: GET /api/investigacion/content?lang=es|en|pt. Program text
// from server/investigacion/content/*.json, only with a valid unlock cookie.

import { handleContent } from "../../server/investigacion/handler.js";

export const config = { maxDuration: 10 };

export function GET(req: Request): Promise<Response> {
  return handleContent(req);
}
