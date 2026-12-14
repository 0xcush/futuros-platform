// Vercel function: the /investigacion password gate.
//   GET    /api/investigacion/access → { unlocked, available, expiresAt }
//   POST   /api/investigacion/access { password } → sets the futuros_inv cookie
//   DELETE /api/investigacion/access → clears it

import { handleAccess } from "../../server/investigacion/handler.js";

export const config = { maxDuration: 10 };

export function GET(req: Request): Promise<Response> {
  return handleAccess(req);
}

export function POST(req: Request): Promise<Response> {
  return handleAccess(req);
}

export function DELETE(req: Request): Promise<Response> {
  return handleAccess(req);
}
