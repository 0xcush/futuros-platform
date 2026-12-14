// Vite dev middleware: serves GET /api/consensus (the frozen anonymous baseline)
// during `bun run dev`, so the consensus page works locally without `vercel dev`.
// Uses the same store (Upstash REST via env); with no Redis env it reports
// configured:false, like production. Writes are gone: POST
// answers 410 exactly like the Vercel function. Registered as a Vite plugin in
// vite.config.ts.

import type { Connect, Plugin } from "vite";
import { handleConsensus } from "./handler.js";

export function consensusDevApiPlugin(): Plugin {
  return {
    name: "futuros-consensus-dev-api",
    configureServer(server) {
      const handler: Connect.NextHandleFunction = async (req, res, next) => {
        if (!req.url || !req.url.startsWith("/api/consensus")) return next();
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.setHeader("Cache-Control", "no-store");
        if (req.method === "POST") {
          res.statusCode = 410;
          res.end(JSON.stringify({ error: "consensus_writes_moved", use: "/api/civic" }));
          return;
        }
        if (req.method !== "GET") {
          res.statusCode = 405;
          res.end(JSON.stringify({ error: "method_not_allowed" }));
          return;
        }
        res.statusCode = 200;
        res.end(JSON.stringify(await handleConsensus()));
      };
      server.middlewares.use(handler);
    },
  };
}
