// Vercel function: the /prensa/$slug password gate.
//   GET    /api/prensa/access?slug=… → { unlocked, available, expiresAt, preparedFor }
//   POST   /api/prensa/access?slug=… { password } → sets the futuros_prensa_<slug> cookie
//   DELETE /api/prensa/access?slug=… → clears it

import { handleAccess } from "../../server/prensa/handler.js";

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
