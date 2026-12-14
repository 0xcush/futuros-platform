// Vite dev middleware: mounts Better Auth at /api/auth/* during `bun run dev`.
// Production is api/auth-handler.ts (vercel.json rewrites /api/auth/* to it). Without this,
// every SPA route would hit beforeLoad → get-session → network fail → /login
// with no handler behind it.
//
// When accounts are not configured locally (no DATABASE_URL / secret), get-session
// answers 200 null with X-Futuros-Auth-Wall: disabled so the client guard stays
// off — same posture as AUTH_WALL_DISABLED=1 in production until email is ready.

import type { Connect, Plugin } from "vite";
import type { IncomingMessage, ServerResponse } from "node:http";
import { getAuth } from "./auth.js";
import { authConfigured, authWallDisabled } from "./env.js";

const WALL_HEADER = "X-Futuros-Auth-Wall";
const WALL_DISABLED = "disabled";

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
  if (authWallDisabled() && !out.headers.has(WALL_HEADER)) {
    res.setHeader(WALL_HEADER, WALL_DISABLED);
  }
  if (out.body) {
    const buf = Buffer.from(await out.arrayBuffer());
    res.end(buf);
  } else {
    res.end();
  }
}

function unconfiguredGetSession(res: ServerResponse): void {
  res.statusCode = 200;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  // Local bun run without Neon: behave as wall-off so routes stay usable.
  res.setHeader(WALL_HEADER, WALL_DISABLED);
  res.end("null");
}

export function authDevApiPlugin(): Plugin {
  return {
    name: "futuros-auth-dev-api",
    configureServer(server) {
      const handler: Connect.NextHandleFunction = async (req, res, next) => {
        const path = req.url?.split("?")[0] ?? "";
        if (!path.startsWith("/api/auth")) return next();
        try {
          if (!authConfigured()) {
            if (path === "/api/auth/get-session" || path.endsWith("/get-session")) {
              unconfiguredGetSession(res);
              return;
            }
            res.statusCode = 503;
            res.setHeader("Content-Type", "application/json; charset=utf-8");
            res.setHeader(WALL_HEADER, WALL_DISABLED);
            res.end(JSON.stringify({ error: "auth_not_configured" }));
            return;
          }
          const web = await toWebRequest(req);
          const out = await getAuth().handler(web);
          await writeResponse(res, out);
        } catch (err) {
          res.statusCode = 500;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ error: err instanceof Error ? err.message : "auth error" }));
        }
      };
      server.middlewares.use(handler);
    },
  };
}
