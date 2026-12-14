// Vercel function: one rendered slide, only with the unlock cookie.
// Images live in deck-slides/ (included via vercel.json), never under public/.

import { handleDeckSlide } from "../server/deck/handler.js";

export const config = { maxDuration: 10 };

export function GET(req: Request): Promise<Response> {
  return handleDeckSlide(req);
}

export function HEAD(req: Request): Promise<Response> {
  return handleDeckSlide(req);
}
