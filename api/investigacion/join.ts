// Vercel function: the Futuros Institute research intake (section VIII of /investigacion).
//   POST  /api/investigacion/join (unlock cookie) → stores once per submission_id + heads-up to the team
//   GET   /api/investigacion/join (Bearer INVESTIGACION_ADMIN_SECRET) → { items } or ?format=csv
//   PATCH /api/investigacion/join (Bearer) { id, status?, teamNotes? }

import { handleJoin } from "../../server/investigacion/handler.js";

export const config = { maxDuration: 15 };

export function GET(req: Request): Promise<Response> {
  return handleJoin(req);
}

export function POST(req: Request): Promise<Response> {
  return handleJoin(req);
}

export function PATCH(req: Request): Promise<Response> {
  return handleJoin(req);
}
