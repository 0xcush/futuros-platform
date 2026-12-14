// Vite dev middleware: /api/deck-access and /api/deck-slide during `bun run dev`.
// Production is the Vercel functions in api/. Same handlers.

import type { Connect, Plugin } from "vite";
import type { IncomingMessage, ServerResponse } from "node:http";
import { handleDeckAccess, handleDeckSlide } from "./handler.js";

async function toWebRequest(req: IncomingMessage): Promise<Request> {
  const host = req.headers.host ?? "localhost:5173";
  const url = `http://${host}${req.url ?? "/"}`;
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (value == null) continue;
    if (Array.isArray(value)) {
      for (const v of value) headers.append(key, v);
    } else {
      headers.set(key, value);
    }
  }
  if (req.method === "GET" || req.method === "HEAD") {
    return new Request(url, { method: req.method, headers });
  }
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return new Request(url, { method: req.method, headers, body: Buffer.concat(chunks) });
}

async function writeResponse(res: ServerResponse, out: Response): Promise<void> {
  res.statusCode = out.status;
  out.headers.forEach((value, key) => {
    if (key === "set-cookie") res.setHeader(key, out.headers.getSetCookie?.() ?? value);
    else res.setHeader(key, value);
  });
  if (out.body) {
    const buf = Buffer.from(await out.arrayBuffer());
    res.end(buf);
  } else {
    res.end();
  }
}

export function deckDevApiPlugin(): Plugin {
  return {
    name: "futuros-deck-dev-api",
    configureServer(server) {
      const handler: Connect.NextHandleFunction = async (req, res, next) => {
        const path = req.url?.split("?")[0] ?? "";
        if (path !== "/api/deck-access" && path !== "/api/deck-slide") return next();
        try {
          const web = await toWebRequest(req);
          const out = path === "/api/deck-slide" ? await handleDeckSlide(web) : await handleDeckAccess(web);
          await writeResponse(res, out);
        } catch (err) {
          res.statusCode = 500;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : "deck error" }));
        }
      };
      server.middlewares.use(handler);
    },
  };
}
