// Vite dev middleware: /api/investigacion/{access,content,join} during
// `bun run dev`. Production is the Vercel functions in api/investigacion/.
// Same handlers.

import type { Connect, Plugin } from "vite";
import type { IncomingMessage, ServerResponse } from "node:http";
import { handleAccess, handleContent, handleJoin } from "./handler.js";

const ROUTES: Record<string, (req: Request) => Promise<Response>> = {
  "/api/investigacion/access": (r) => handleAccess(r),
  "/api/investigacion/content": (r) => handleContent(r),
  "/api/investigacion/join": (r) => handleJoin(r),
};

async function toWebRequest(req: IncomingMessage): Promise<Request> {
  const host = req.headers.host ?? "localhost:5173";
  const url = `http://${host}${req.url ?? "/"}`;
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (value == null) continue;
    if (Array.isArray(value)) for (const v of value) headers.append(key, v);
    else headers.set(key, value);
  }
  if (req.method === "GET" || req.method === "HEAD") return new Request(url, { method: req.method, headers });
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
  res.end(out.body ? Buffer.from(await out.arrayBuffer()) : undefined);
}

export function investigacionDevApiPlugin(): Plugin {
  return {
    name: "futuros-investigacion-dev-api",
    configureServer(server) {
      const handler: Connect.NextHandleFunction = async (req, res, next) => {
        const path = req.url?.split("?")[0] ?? "";
        const route = ROUTES[path];
        if (!route) return next();
        try {
          await writeResponse(res, await route(await toWebRequest(req)));
        } catch {
          // Never echo the error: it could carry request data.
          res.statusCode = 500;
          res.setHeader("Content-Type", "application/json");
          res.setHeader("Cache-Control", "private, no-store");
          res.end(JSON.stringify({ ok: false, error: "internal" }));
        }
      };
      server.middlewares.use(handler);
    },
  };
}
