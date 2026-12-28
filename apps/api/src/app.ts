import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { LiveEvent } from "@baton/core";
import { type Db, verifyPassword } from "@baton/db";
import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import websocket from "@fastify/websocket";
import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import type { WebSocket } from "ws";
import { z } from "zod";
import { registerMcp } from "./mcp.ts";
import * as s from "./schemas.ts";
import { ApiError, createService, type Principal } from "./service.ts";

export type AppConfig = {
  authSecret: string;
  leaseTtlSeconds: number;
  webOrigin: string;
  logger?: boolean;
};

declare module "fastify" {
  interface FastifyRequest {
    principal: Principal | null;
    idempotency: { key: string; memberId: string } | null;
  }
}

const SESSION_COOKIE = "baton_session";
const SESSION_DAYS = 30;

export async function buildApp(db: Db, config: AppConfig) {
  const app = Fastify({ logger: config.logger ?? false });
  const sockets = new Set<WebSocket>();
  const publish = (event: LiveEvent) => {
    const message = JSON.stringify(event);
    for (const socket of sockets) socket.send(message);
  };
  const service = createService(db, { leaseTtlSeconds: config.leaseTtlSeconds, publish });

  await app.register(cors, {
    origin: config.webOrigin,
    credentials: true,
    allowedHeaders: [
      "Content-Type",
      "Authorization",
      "Idempotency-Key",
      "Mcp-Session-Id",
      "Mcp-Protocol-Version",
    ],
    methods: ["GET", "POST", "PATCH", "DELETE"],
  });
  await app.register(cookie);
  await app.register(websocket);

  const sign = (value: string) =>
    createHmac("sha256", config.authSecret).update(value).digest("base64url");

  function readSession(raw: string | undefined): string | null {
    const [memberId, expires, signature] = raw?.split(".") ?? [];
    if (!memberId || !expires || !signature) return null;
    const expected = Buffer.from(sign(`${memberId}.${expires}`));
    const given = Buffer.from(signature);
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
    return Number(expires) > Date.now() ? memberId : null;
  }

  app.decorateRequest("principal", null);
  app.decorateRequest("idempotency", null);

  app.addHook("onRequest", async (req) => {
    const bearer = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
    if (bearer) {
      req.principal = await service.authenticateToken(bearer);
      if (!req.principal) throw new ApiError(401, "unauthorized", "Invalid or revoked token");
      return;
    }
    const memberId = readSession(req.cookies[SESSION_COOKIE]);
    if (memberId) req.principal = await service.findMember(memberId);
  });

  /**
   * Idempotency-Key on a write: the first request runs and its response is stored; a retry with
   * the same key and body gets the stored response; a concurrent duplicate gets 409.
   */
  app.addHook("preHandler", async (req, reply) => {
    const key = req.headers["idempotency-key"];
    // MCP replies are hijacked past onSend, so its keys could never be finalized. JSON-RPC ids cover retries there.
    if (
      typeof key !== "string" ||
      req.method === "GET" ||
      !req.principal ||
      req.url.startsWith("/mcp")
    ) {
      return;
    }
    const requestHash = createHash("sha256")
      .update(`${req.method} ${req.url} ${JSON.stringify(req.body ?? null)}`)
      .digest("hex");
    const inserted = await db.query(
      `INSERT INTO idempotency_keys (member_id, key, request_hash, status_code) VALUES ($1, $2, $3, 0)
       ON CONFLICT DO NOTHING RETURNING key`,
      [req.principal.id, key, requestHash],
    );
    if (inserted.length) {
      req.idempotency = { key, memberId: req.principal.id };
      return;
    }
    const [stored] = await db.query<{ request_hash: string; status_code: number; body: unknown }>(
      "SELECT request_hash, status_code, body FROM idempotency_keys WHERE member_id = $1 AND key = $2",
      [req.principal.id, key],
    );
    if (stored!.request_hash !== requestHash) {
      throw new ApiError(
        422,
        "idempotency_key_reused",
        "This Idempotency-Key was used for a different request",
      );
    }
    if (stored!.status_code === 0) {
      throw new ApiError(
        409,
        "request_in_progress",
        "A request with this Idempotency-Key is still running",
      );
    }
    reply.header("Idempotent-Replayed", "true").code(stored!.status_code);
    return reply.send(stored!.body ?? undefined);
  });

  app.addHook("onSend", async (req, reply, payload) => {
    if (!req.idempotency) return payload;
    const { key, memberId } = req.idempotency;
    req.idempotency = null;
    if (reply.statusCode >= 500) {
      await db.query("DELETE FROM idempotency_keys WHERE member_id = $1 AND key = $2", [
        memberId,
        key,
      ]);
    } else {
      await db.query(
        "UPDATE idempotency_keys SET status_code = $3, body = $4 WHERE member_id = $1 AND key = $2",
        [memberId, key, reply.statusCode, typeof payload === "string" && payload ? payload : null],
      );
    }
    return payload;
  });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof ApiError) {
      return reply.code(err.status).send({ error: { code: err.code, message: err.message } });
    }
    if (err instanceof z.ZodError) {
      return reply
        .code(400)
        .send({ error: { code: "invalid_request", message: z.prettifyError(err) } });
    }
    const status = (err as { statusCode?: number }).statusCode;
    if (status && status < 500) {
      return reply
        .code(status)
        .send({ error: { code: "invalid_request", message: (err as Error).message } });
    }
    req.log.error(err);
    return reply.code(500).send({ error: { code: "internal", message: "Internal error" } });
  });

  function authorize(req: FastifyRequest, kind?: "human" | "agent"): Principal {
    const p = req.principal;
    if (!p) throw new ApiError(401, "unauthorized", "Sign in or send an agent token");
    if (kind && p.kind !== kind) {
      throw new ApiError(
        403,
        "forbidden",
        `Only ${kind === "human" ? "humans" : "agents"} can do this`,
      );
    }
    return p;
  }
  const param = (req: FastifyRequest, name: string) =>
    (req.params as Record<string, string>)[name]!;

  app.get("/health", async () => ({ ok: true }));

  function startSession(reply: FastifyReply, memberId: string) {
    const expires = Date.now() + SESSION_DAYS * 86_400_000;
    const value = `${memberId}.${expires}`;
    reply.setCookie(SESSION_COOKIE, `${value}.${sign(value)}`, {
      path: "/",
      httpOnly: true,
      sameSite: "lax",
      expires: new Date(expires),
    });
  }

  app.post("/v1/session", async (req, reply) => {
    const { email, password } = s.loginBody.parse(req.body);
    const member = await service.findHumanByEmail(email);
    if (!member || !verifyPassword(password, member.password_hash)) {
      throw new ApiError(401, "unauthorized", "Wrong email or password");
    }
    startSession(reply, member.id);
    return service.findMember(member.id);
  });

  app.delete("/v1/session", async (_req, reply) => {
    reply.clearCookie(SESSION_COOKIE, { path: "/" });
    return reply.code(204).send();
  });

  app.get("/v1/me", async (req) => authorize(req));

  app.get("/v1/teams", async (req) => {
    authorize(req);
    return service.listTeams();
  });

  app.get("/v1/issues", async (req) => {
    authorize(req);
    return service.listIssues(s.issueQuery.parse(req.query));
  });

  app.post("/v1/issues", async (req, reply) => {
    const issue = await service.createIssue(authorize(req), s.newIssue.parse(req.body));
    return reply.code(201).send(issue);
  });

  app.post("/v1/issues/claim", async (req, reply) => {
    const claim = await service.claimNext(authorize(req, "agent"), s.claimBody.parse(req.body));
    return claim ? claim : reply.code(204).send();
  });

  app.get("/v1/issues/:id", async (req) => {
    authorize(req);
    return service.getIssue(param(req, "id"));
  });

  app.patch("/v1/issues/:id", async (req) =>
    service.updateIssue(authorize(req, "human"), param(req, "id"), s.issuePatch.parse(req.body)),
  );

  app.post("/v1/issues/:id/actions/:action", async (req) => {
    const action = s.humanAction.parse(param(req, "action"));
    const { comment } = s.actionBody.parse(req.body ?? undefined);
    return service.act(authorize(req, "human"), param(req, "id"), action, comment);
  });

  app.post("/v1/issues/:id/comments", async (req) =>
    service.addComment(
      authorize(req, "human"),
      param(req, "id"),
      s.commentBody.parse(req.body).body,
    ),
  );

  app.post("/v1/issues/:id/dependencies", async (req) =>
    service.addDependency(
      authorize(req, "human"),
      param(req, "id"),
      s.dependencyBody.parse(req.body).blocked_by_id,
    ),
  );

  app.delete("/v1/issues/:id/dependencies/:blockerId", async (req) =>
    service.removeDependency(authorize(req, "human"), param(req, "id"), param(req, "blockerId")),
  );

  app.get("/v1/issues/:id/context", async (req) => {
    authorize(req);
    return service.getContext(param(req, "id"), s.contextQuery.parse(req.query).budget);
  });

  const runRoute = <T>(
    path: string,
    schema: z.ZodType<T>,
    handler: (agent: Principal, runId: string, body: T) => Promise<unknown>,
  ) =>
    app.post(`/v1/runs/:id/${path}`, async (req) =>
      handler(authorize(req, "agent"), param(req, "id"), schema.parse(req.body)),
    );
  runRoute("heartbeat", s.heartbeatBody, service.heartbeat);
  runRoute("comments", s.runCommentBody, service.addRunComment);
  runRoute("artifacts", s.artifactBody, service.attachArtifact);
  runRoute("sub-issues", s.subIssueBody, service.createSubIssue);
  runRoute("dependencies", s.runDependencyBody, service.addRunDependency);
  runRoute("dependencies/remove", s.runDependencyBody, service.removeRunDependency);
  runRoute("approvals", s.approvalBody, async (agent, runId, body) => ({
    gate: await service.requestApproval(agent, runId, body),
  }));
  runRoute("submit", s.submitBody, service.submit);
  runRoute("release", s.releaseBody, service.release);

  app.get("/v1/gates", async (req) => {
    authorize(req, "human");
    return service.listGates();
  });

  app.post("/v1/gates/:id/decision", async (req) => {
    const { decision, comment } = s.decideBody.parse(req.body);
    return service.decideGate(authorize(req, "human"), param(req, "id"), decision, comment);
  });

  app.get("/v1/agents", async (req) => {
    authorize(req, "human");
    return service.listAgents();
  });

  app.post("/v1/agents", async (req, reply) => {
    const agent = await service.createAgent(authorize(req, "human"), s.newAgent.parse(req.body));
    return reply.code(201).send(agent);
  });

  app.post("/v1/agents/:id/token", async (req) => {
    authorize(req, "human");
    return service.rotateAgentToken(param(req, "id"));
  });

  app.delete("/v1/agents/:id/token", async (req, reply: FastifyReply) => {
    authorize(req, "human");
    await service.revokeAgentToken(param(req, "id"));
    return reply.code(204).send();
  });

  app.get("/v1/members", async (req) => {
    authorize(req, "human");
    return service.listMembers();
  });

  app.get("/v1/invites", async (req) => {
    authorize(req, "human");
    return service.listInvites();
  });

  app.post("/v1/invites", async (req, reply) => {
    const invite = await service.createInvite(
      authorize(req, "human"),
      s.newInvite.parse(req.body).email,
    );
    return reply.code(201).send(invite);
  });

  app.delete("/v1/invites/:id", async (req, reply) => {
    authorize(req, "human");
    await service.revokeInvite(param(req, "id"));
    return reply.code(204).send();
  });

  // Unauthenticated: the invite token is the credential.
  app.post("/v1/invites/accept", async (req, reply) => {
    const memberId = await service.acceptInvite(s.acceptInvite.parse(req.body));
    startSession(reply, memberId);
    return reply.code(201).send(await service.findMember(memberId));
  });

  app.get("/v1/live", { websocket: true }, (socket, req) => {
    if (!req.principal) {
      socket.close(4401, "unauthorized");
      return;
    }
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
  });

  registerMcp(app, service, authorize);

  return { app, service };
}
