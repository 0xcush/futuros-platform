// Vite dev middleware: serves POST /api/chat during `bun run dev`, so the chat
// works locally without `vercel dev`. Reads the corpus from public/data on
// disk and reads the chat key from the env (Bun auto-loads .env.local into
// process.env): OPENROUTER_API_KEY (preferred) or ANTHROPIC_API_KEY.
//
// Registered as a Vite plugin in vite.config.ts. Production never uses this
// path — Vercel serves api/chat.ts instead.

import type { Connect, Plugin } from "vite";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { FsDataSource } from "./data-fs.js";
import { headerFromNode, parseAnalyticsIdentity } from "../analytics/identity.js";
import { ChatBadRequest, parseChatRequest, runChat } from "./handler.js";
import { chatApiKey, providerChain, providerChainForRequest } from "./provider.js";
import { readJsonLimited, BodyTooLargeError } from "../http/body-limit.js";
import { MemoryConversationStore, createTurnPersistence, type Actor } from "./persist.js";
import { handleConversations } from "./conversations-handler.js";

/** One in-memory history for the whole dev server, shared with the
 *  /api/conversations dev plugin so `/chat` works locally without
 *  Postgres or a login. Lost on restart — that is the point of dev. */
export const devConversationStore = new MemoryConversationStore();
export const DEV_ACTOR: Actor = { userId: "dev-user", orgIds: [], memberships: [], activeOrgId: null };

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, "../../public/data");

function sseError(res: ServerResponse, code: string, message: string) {
  res.statusCode = 200;
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.end(`event: error\ndata: ${JSON.stringify({ code, message })}\n\n`);
}

// Parity with production: cap the body size (readJsonLimited handles the Node
// IncomingMessage async-iterable shape) so dev behaves like the Vercel function.
const MAX_BODY_BYTES = 128_000;

export function chatDevApiPlugin(): Plugin {
  return {
    name: "futuros-chat-dev-api",
    configureServer(server) {
      const handler: Connect.NextHandleFunction = async (req, res, next) => {
        if (!req.url || !req.url.startsWith("/api/chat")) return next();
        if (req.method !== "POST") {
          res.statusCode = 405;
          res.end("method not allowed");
          return;
        }

        // Gate on the provider CHAIN, not key presence — mirrors api/chat.ts:
        // SOVEREIGN_INFERENCE_KEY set without its URL yields a non-null
        // chatApiKey() but zero usable providers, which would otherwise send the
        // sovereign key to api.anthropic.com. `chatApiKey()!` is safe here: a
        // non-empty chain implies a non-null key (provider.test.ts invariant).
        const chain = providerChain();
        if (!chain.length)
          return sseError(res, "not_configured", "set OPENROUTER_API_KEY (or ANTHROPIC_API_KEY) in .env.local");
        const apiKey = chatApiKey()!;

        let parsed;
        try {
          parsed = parseChatRequest(await readJsonLimited(req, MAX_BODY_BYTES));
        } catch (e) {
          if (e instanceof BodyTooLargeError) return sseError(res, "bad_request", "request body too large");
          return sseError(res, "bad_request", e instanceof ChatBadRequest ? e.message : "invalid request");
        }

        res.statusCode = 200;
        res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
        res.setHeader("Cache-Control", "no-cache, no-transform");

        const data = new FsDataSource(DATA_DIR);
        const identity = parseAnalyticsIdentity((name) => headerFromNode(req.headers, name));
        // Honor the composer model the same way production does — the gate-time
        // `chain` is config-only; the request chain re-resolves for `parsed.model`.
        const requestChain = providerChainForRequest(parsed.model);
        if (!requestChain.length) {
          return sseError(res, "not_configured", "set OPENROUTER_API_KEY (or ANTHROPIC_API_KEY) in .env.local");
        }
        const stream = await runChat(parsed, {
          data,
          apiKey,
          providers: requestChain,
          identity,
          persist: createTurnPersistence({ store: devConversationStore, actor: DEV_ACTOR, request: parsed }),
        });
        const reader = stream.getReader();
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            res.write(Buffer.from(value));
          }
        } catch {
          // client disconnect or upstream abort — nothing to recover
        } finally {
          res.end();
        }
      };
      server.middlewares.use(handler);
    },
  };
}

/** Node IncomingMessage → Web Request, preserving the dev host so the
 *  same-origin check sees `http://localhost:5173` like the browser does. */
async function toWebRequest(req: IncomingMessage): Promise<Request> {
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) {
    if (typeof v === "string") headers.set(k, v);
    else if (Array.isArray(v)) headers.set(k, v.join(", "));
  }
  const method = req.method ?? "GET";
  let body: string | undefined;
  if (method !== "GET" && method !== "HEAD") {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    body = Buffer.concat(chunks).toString("utf8");
  }
  return new Request(`http://${req.headers.host ?? "localhost:5173"}${req.url ?? "/"}`, { method, headers, body });
}

/** Serves /api/conversations* during `bun run dev` against the same in-memory
 *  store the chat dev plugin persists into, as the fixed dev user. */
export function conversationsDevApiPlugin(): Plugin {
  return {
    name: "futuros-conversations-dev-api",
    configureServer(server) {
      const handler: Connect.NextHandleFunction = async (req, res, next) => {
        if (!req.url || !req.url.startsWith("/api/conversations")) return next();
        const out = await handleConversations(await toWebRequest(req), { store: devConversationStore, actor: DEV_ACTOR });
        res.statusCode = out.status;
        out.headers.forEach((v, k) => res.setHeader(k, v));
        res.end(await out.text());
      };
      server.middlewares.use(handler);
    },
  };
}
