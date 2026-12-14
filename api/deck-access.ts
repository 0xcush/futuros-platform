// Vercel function: the deck email gate.
//   GET  /api/deck-access → { unlocked, slides } from the signed cookie.
//        Authorization: Bearer $DECK_GATE_SECRET lists captured leads.
//   POST /api/deck-access { email, name?, company?, referrer? }
//        → stores the lead, sets the unlock cookie.

import { handleDeckAccess } from "../server/deck/handler.js";

export const config = { maxDuration: 15 };

export function GET(req: Request): Promise<Response> {
  return handleDeckAccess(req);
}

export function POST(req: Request): Promise<Response> {
  return handleDeckAccess(req);
}
