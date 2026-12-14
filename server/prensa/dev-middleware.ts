// Vite dev middleware: /api/prensa/{access,content} during `bun run dev` (and
// `vite preview`, for scripts/prensa-screenshots.ts). Production is the Vercel
// functions in api/prensa/. Same handlers.

import type { Connect, Plugin, PreviewServer, ViteDevServer } from "vite";
import type { IncomingMessage, ServerResponse } from "node:http";
import { handleAccess, handleContent } from "./handler.js";

const ROUTES: Record<string, (req: Request) => Promise<Response>> = {
  "/api/prensa/access": (r) => handleAccess(r),
  "/api/prensa/content": (r) => handleContent(r),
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

export function prensaDevApiPlugin(): Plugin {
  return {
    name: "futuros-prensa-dev-api",
    configureServer(server: ViteDevServer) {
      server.middlewares.use(handler);
    },
    configurePreviewServer(server: PreviewServer) {
      // vercel.json's /prensa/:slug → /shells/prensa.html, so `vite preview`
      // serves the built link-preview shell like production does.
      server.middlewares.use((req, _res, next) => {
        const path = req.url?.split("?")[0] ?? "";
        if (/^\/prensa\/[^/]+\/?$/.test(path)) req.url = "/shells/prensa.html";
        next();
      });
      server.middlewares.use(handler);
    },
  };
}
