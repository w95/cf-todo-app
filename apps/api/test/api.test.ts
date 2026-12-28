import { connect, type Db, migrate, seed } from "@baton/db";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.ts";

let db: Db;
let app: FastifyInstance;
let agentToken: string;
let cookie: string;

beforeEach(async () => {
  db = await connect({ dataDir: "memory://" });
  await migrate(db);
  agentToken = (await seed(db))!.agentToken;
  ({ app } = await buildApp(db, {
    authSecret: "test",
    leaseTtlSeconds: 300,
    webOrigin: "http://localhost:3000",
  }));
  const login = await app.inject({
    method: "POST",
    url: "/v1/session",
    payload: { email: "admin@baton.local", password: "baton" },
  });
  cookie = login.headers["set-cookie"] as string;
});

afterEach(async () => {
  await app.close();
  await db.close();
});

const asAgent = (token = agentToken) => ({ authorization: `Bearer ${token}` });
const asHuman = () => ({ cookie });

async function claim(token = agentToken) {
  return app.inject({
    method: "POST",
    url: "/v1/issues/claim",
    headers: asAgent(token),
    payload: { team: "ENG" },
  });
}

describe("claims and leases", () => {
  it("hands out the highest-priority issue the agent can do", async () => {
    const res = await claim();
    expect(res.statusCode).toBe(200);
    const body = res.json();
    // ENG-2 is urgent and needs typescript+testing, which the seeded agent has.
    expect(body.issue.id).toBe("ENG-2");
    expect(body.issue.state).toBe("in_progress");
    expect(body.issue.assignee.name).toBe("builder-1");
    expect(body.lease.token).toMatch(/^lse_/);
  });

  it("never hands one issue to two agents, and returns 204 when nothing matches", async () => {
    const first = await claim();
    const second = await claim();
    const third = await claim();
    expect(first.json().issue.id).toBe("ENG-2");
    expect(second.json().issue.id).toBe("ENG-1");
    // ENG-3 needs "docs", which this agent lacks; the rest are in backlog.
    expect(third.statusCode).toBe(204);
  });

  it("gives concurrent claims different issues", async () => {
    const results = await Promise.all([claim(), claim()]);
    const ids = results.map((r) => r.json().issue.id).sort();
    expect(ids).toEqual(["ENG-1", "ENG-2"]);
  });

  it("requeues the issue when the lease expires and rejects the stale holder", async () => {
    const { run_id, lease, issue } = (await claim()).json();
    await db.query("UPDATE leases SET expires_at = now() - interval '1 second'");

    const late = await app.inject({
      method: "POST",
      url: `/v1/runs/${run_id}/heartbeat`,
      headers: asAgent(),
      payload: { lease_token: lease.token },
    });
    expect(late.statusCode).toBe(409);
    expect(late.json().error.code).toBe("lease_invalid");

    const reclaimed = (await claim()).json();
    expect(reclaimed.issue.id).toBe(issue.id);
    expect(reclaimed.run_id).not.toBe(run_id);
    const statuses = reclaimed.issue.runs.map((r: { status: string }) => r.status);
    expect(statuses).toEqual(["active", "expired"]);
  });

  it("extends the lease and records usage on heartbeat", async () => {
    const { run_id, lease } = (await claim()).json();
    const res = await app.inject({
      method: "POST",
      url: `/v1/runs/${run_id}/heartbeat`,
      headers: asAgent(),
      payload: {
        lease_token: lease.token,
        progress: "Writing tests",
        tokens: 1200,
        cost_usd: 0.04,
      },
    });
    expect(res.statusCode).toBe(200);
    expect(new Date(res.json().lease.expires_at).getTime()).toBeGreaterThanOrEqual(
      new Date(lease.expires_at).getTime(),
    );
    const issue = (await app.inject({ url: "/v1/issues/ENG-2", headers: asHuman() })).json();
    expect(issue.runs[0]).toMatchObject({
      progress: "Writing tests",
      tokens: 1200,
      cost_usd: 0.04,
    });
  });
});

describe("human overrides", () => {
  it("ends the run when a human cancels work in progress, and the queue keeps flowing", async () => {
    const { run_id, lease } = (await claim()).json();
    const canceled = await app.inject({
      method: "POST",
      url: "/v1/issues/ENG-2/actions/cancel",
      headers: asHuman(),
    });
    expect(canceled.json()).toMatchObject({ state: "canceled", lease_expires_at: null });
    expect(canceled.json().runs[0].status).toBe("released");

    const heartbeat = await app.inject({
      method: "POST",
      url: `/v1/runs/${run_id}/heartbeat`,
      headers: asAgent(),
      payload: { lease_token: lease.token },
    });
    expect(heartbeat.statusCode).toBe(409);
    expect((await claim()).json().issue.id).toBe("ENG-1");
  });

  it("puts issues that agents create in the backlog, since only humans triage", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/v1/issues",
      headers: asAgent(),
      payload: { team: "ENG", title: "Self-assigned work", state: "ready" },
    });
    expect(res.json().state).toBe("backlog");
  });

  it("only accepts http and https artifact links", async () => {
    const { run_id, lease } = (await claim()).json();
    const res = await app.inject({
      method: "POST",
      url: `/v1/runs/${run_id}/artifacts`,
      headers: asAgent(),
      payload: { lease_token: lease.token, kind: "link", title: "x", url: "javascript:alert(1)" },
    });
    expect(res.statusCode).toBe(400);
  });
});

describe("review", () => {
  it("runs the full loop: claim, artifact, submit, human accepts", async () => {
    const { run_id, lease } = (await claim()).json();
    const write = (path: string, payload: object) =>
      app.inject({
        method: "POST",
        url: `/v1/runs/${run_id}/${path}`,
        headers: asAgent(),
        payload: { lease_token: lease.token, ...payload },
      });

    expect(
      (
        await write("artifacts", {
          kind: "pr",
          title: "Fix flake",
          url: "https://example.com/pr/1",
        })
      ).statusCode,
    ).toBe(200);
    const submitted = await write("submit", { summary: "Injected a clock" });
    expect(submitted.json().state).toBe("in_review");

    const selfAccept = await app.inject({
      method: "POST",
      url: "/v1/issues/ENG-2/actions/accept",
      headers: asAgent(),
    });
    expect(selfAccept.statusCode).toBe(403);

    const accepted = await app.inject({
      method: "POST",
      url: "/v1/issues/ENG-2/actions/accept",
      headers: asHuman(),
    });
    expect(accepted.json().state).toBe("done");
    expect(accepted.json().runs[0].artifacts[0].url).toBe("https://example.com/pr/1");
  });

  it("sends an issue back to the queue when a human requests changes", async () => {
    const { run_id, lease } = (await claim()).json();
    await app.inject({
      method: "POST",
      url: `/v1/runs/${run_id}/submit`,
      headers: asAgent(),
      payload: { lease_token: lease.token, summary: "Done" },
    });
    const res = await app.inject({
      method: "POST",
      url: "/v1/issues/ENG-2/actions/request_changes",
      headers: asHuman(),
      payload: { comment: "Add a regression test" },
    });
    expect(res.json()).toMatchObject({ state: "ready", assignee: null });
    expect(res.json().comments.at(-1).body).toBe("Add a regression test");
  });
});

describe("idempotency keys", () => {
  it("replays the first response instead of creating a duplicate", async () => {
    const create = () =>
      app.inject({
        method: "POST",
        url: "/v1/issues",
        headers: { ...asHuman(), "idempotency-key": "k1" },
        payload: { team: "ENG", title: "Once only" },
      });
    const first = await create();
    const retry = await create();
    expect(first.statusCode).toBe(201);
    expect(retry.statusCode).toBe(201);
    expect(retry.headers["idempotent-replayed"]).toBe("true");
    expect(retry.json().id).toBe(first.json().id);
    const all = (await app.inject({ url: "/v1/issues?team=ENG", headers: asHuman() })).json();
    expect(all.filter((i: { title: string }) => i.title === "Once only")).toHaveLength(1);
  });

  it("rejects a reused key with a different body", async () => {
    const headers = { ...asHuman(), "idempotency-key": "k2" };
    await app.inject({
      method: "POST",
      url: "/v1/issues",
      headers,
      payload: { team: "ENG", title: "A" },
    });
    const res = await app.inject({
      method: "POST",
      url: "/v1/issues",
      headers,
      payload: { team: "ENG", title: "B" },
    });
    expect(res.statusCode).toBe(422);
  });
});

describe("agents", () => {
  it("creates an agent whose token works until revoked", async () => {
    const created = await app.inject({
      method: "POST",
      url: "/v1/agents",
      headers: asHuman(),
      payload: { name: "writer", capabilities: ["docs"] },
    });
    const { id, token } = created.json();
    const claimed = await claim(token);
    expect(claimed.json().issue.id).toBe("ENG-3");

    await app.inject({ method: "DELETE", url: `/v1/agents/${id}/token`, headers: asHuman() });
    expect((await claim(token)).statusCode).toBe(401);
  });
});

describe("context packs", () => {
  it("stays within the token budget and labels authors", async () => {
    for (let i = 0; i < 20; i++) {
      await app.inject({
        method: "POST",
        url: "/v1/issues/ENG-1/comments",
        headers: asHuman(),
        payload: { body: `Comment ${i} `.repeat(40) },
      });
    }
    const pack = (
      await app.inject({ url: "/v1/issues/ENG-1/context?budget=500", headers: asAgent() })
    ).json();
    expect(pack.estimated_tokens).toBeLessThanOrEqual(500);
    expect(pack.omitted_items).toBeGreaterThan(0);
    expect(pack.items[0]).toMatchObject({ kind: "issue", author: { kind: "human" } });
    expect(pack.items[1].text).toContain("Comment 19");
  });
});

describe("mcp", () => {
  it("lets an agent claim through the MCP endpoint", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/mcp",
      headers: { ...asAgent(), accept: "application/json, text/event-stream" },
      payload: {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "claim_next_issue", arguments: { team: "ENG" } },
      },
    });
    expect(res.statusCode).toBe(200);
    const result = JSON.parse(res.json().result.content[0].text);
    expect(result.issue.id).toBe("ENG-2");
  });
});

describe("invites", () => {
  const invite = (email: string, headers: Record<string, string> = asHuman()) =>
    app.inject({ method: "POST", url: "/v1/invites", headers, payload: { email } });
  const accept = (token: string, name = "New Person") =>
    app.inject({
      method: "POST",
      url: "/v1/invites/accept",
      payload: { token, name, password: "correct horse" },
    });

  it("creates a one-time invite that lists as pending", async () => {
    const res = await invite("Teammate@Example.com");
    expect(res.statusCode).toBe(201);
    expect(res.json().token).toMatch(/^inv_/);
    const list = (await app.inject({ url: "/v1/invites", headers: asHuman() })).json();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ email: "teammate@example.com" });
    expect(list[0].token).toBeUndefined();
    expect(JSON.stringify(await db.query("SELECT * FROM invites"))).not.toContain(res.json().token);
  });

  it("accepts a token once, creates a human and signs them in", async () => {
    const { token } = (await invite("new@example.com")).json();
    const res = await accept(token);
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ name: "New Person", kind: "human" });
    const session = res.headers["set-cookie"] as string;
    const me = await app.inject({ url: "/v1/me", headers: { cookie: session } });
    expect(me.json().name).toBe("New Person");
    const login = await app.inject({
      method: "POST",
      url: "/v1/session",
      payload: { email: "new@example.com", password: "correct horse" },
    });
    expect(login.statusCode).toBe(200);

    expect((await accept(token)).statusCode).toBe(400);
    const list = (await app.inject({ url: "/v1/invites", headers: asHuman() })).json();
    expect(list).toHaveLength(0);
    const members = (await app.inject({ url: "/v1/members", headers: { cookie: session } })).json();
    expect(members.map((m: { email: string }) => m.email)).toContain("new@example.com");
  });

  it("rejects unknown, revoked and expired tokens", async () => {
    expect((await accept("inv_nope")).statusCode).toBe(400);

    const revoked = (await invite("a@example.com")).json();
    const del = await app.inject({
      method: "DELETE",
      url: `/v1/invites/${revoked.id}`,
      headers: asHuman(),
    });
    expect(del.statusCode).toBe(204);
    expect((await accept(revoked.token)).statusCode).toBe(400);

    const expired = (await invite("b@example.com")).json();
    await db.query("UPDATE invites SET expires_at = now() - interval '1 second'");
    expect((await accept(expired.token)).statusCode).toBe(400);
    const list = (await app.inject({ url: "/v1/invites", headers: asHuman() })).json();
    expect(list).toHaveLength(0);
  });

  it("rejects emails that already belong to a member", async () => {
    const res = await invite("admin@baton.local");
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe("already_member");
  });

  it("replaces an open invite for the same email", async () => {
    const first = (await invite("c@example.com")).json();
    const second = (await invite("c@example.com")).json();
    expect((await accept(first.token)).statusCode).toBe(400);
    expect((await accept(second.token)).statusCode).toBe(201);
  });

  it("validates the accept body", async () => {
    const { token } = (await invite("d@example.com")).json();
    const res = await app.inject({
      method: "POST",
      url: "/v1/invites/accept",
      payload: { token, name: "D", password: "short" },
    });
    expect(res.statusCode).toBe(400);
  });

  it("is closed to agents and anonymous callers", async () => {
    const { id } = (await invite("e@example.com")).json();
    expect((await invite("f@example.com", asAgent())).statusCode).toBe(403);
    for (const [method, url] of [
      ["GET", "/v1/invites"],
      ["GET", "/v1/members"],
      ["DELETE", `/v1/invites/${id}`],
    ] as const) {
      expect((await app.inject({ method, url, headers: asAgent() })).statusCode).toBe(403);
      expect((await app.inject({ method, url })).statusCode).toBe(401);
    }
  });
});

describe("dependencies", () => {
  const dep = (id: string, blocker: string, headers = asHuman()) =>
    app.inject({
      method: "POST",
      url: `/v1/issues/${id}/dependencies`,
      headers,
      payload: { blocked_by_id: blocker },
    });
  const mcp = async (name: string, args: object) => {
    const res = await app.inject({
      method: "POST",
      url: "/mcp",
      headers: { ...asAgent(), accept: "application/json, text/event-stream" },
      payload: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } },
    });
    return res.json().result as { isError?: boolean; content: { text: string }[] };
  };
  const act = (id: string, action: string) =>
    app.inject({ method: "POST", url: `/v1/issues/${id}/actions/${action}`, headers: asHuman() });

  it("rejects self-dependencies and cycles", async () => {
    expect((await dep("ENG-1", "ENG-1")).statusCode).toBe(422);
    expect((await dep("ENG-1", "ENG-2")).statusCode).toBe(200);
    expect((await dep("ENG-2", "ENG-4")).statusCode).toBe(200);
    const direct = await dep("ENG-2", "ENG-1");
    expect(direct.statusCode).toBe(422);
    expect(direct.json().error.code).toBe("dependency_cycle");
    expect((await dep("ENG-4", "ENG-1")).json().error.code).toBe("dependency_cycle");
  });

  it("rejects cycles and self-dependencies over MCP", async () => {
    const { run_id, lease } = (await claim()).json();
    const args = { run_id, lease_token: lease.token };
    const self = await mcp("add_dependency", { ...args, blocked_by_id: "ENG-2" });
    expect(self.isError).toBe(true);
    expect(self.content[0]!.text).toContain("self_dependency");
    await dep("ENG-4", "ENG-2");
    const cycle = await mcp("add_dependency", { ...args, blocked_by_id: "ENG-4" });
    expect(cycle.isError).toBe(true);
    expect(cycle.content[0]!.text).toContain("dependency_cycle");
  });

  it("adds and removes dependencies and shows both directions", async () => {
    const added = (await dep("ENG-1", "ENG-2")).json();
    expect(added.blocked_by).toEqual([expect.objectContaining({ id: "ENG-2" })]);
    const blocker = (await app.inject({ url: "/v1/issues/ENG-2", headers: asHuman() })).json();
    expect(blocker.blocks).toEqual([expect.objectContaining({ id: "ENG-1" })]);

    const removed = await app.inject({
      method: "DELETE",
      url: "/v1/issues/ENG-1/dependencies/ENG-2",
      headers: asHuman(),
    });
    expect(removed.json().blocked_by).toEqual([]);
    expect(
      (
        await app.inject({
          method: "DELETE",
          url: "/v1/issues/ENG-1/dependencies/ENG-2",
          headers: asHuman(),
        })
      ).statusCode,
    ).toBe(404);
  });

  it("adds and removes dependencies through MCP for the held issue", async () => {
    const { run_id, lease } = (await claim()).json();
    const args = { run_id, lease_token: lease.token, blocked_by_id: "ENG-4" };
    const added = await mcp("add_dependency", args);
    expect(JSON.parse(added.content[0]!.text).blocked_by[0].id).toBe("ENG-4");
    const removed = await mcp("remove_dependency", args);
    expect(JSON.parse(removed.content[0]!.text).blocked_by).toEqual([]);
  });

  it("skips ready issues with an open blocker, including one in review", async () => {
    // ENG-2 is the top ready issue. Block it by ENG-1, which is ready too.
    await dep("ENG-2", "ENG-1");
    const first = await claim();
    expect(first.json().issue.id).toBe("ENG-1");
    // ENG-1 goes to review and still blocks ENG-2.
    await app.inject({
      method: "POST",
      url: `/v1/runs/${first.json().run_id}/submit`,
      headers: asAgent(),
      payload: { lease_token: first.json().lease.token, summary: "Done" },
    });
    expect((await claim()).statusCode).toBe(204);
    const viaMcp = await mcp("claim_next_issue", { team: "ENG" });
    expect(JSON.parse(viaMcp.content[0]!.text)).toEqual({ claimed: false });
  });

  for (const [action, name] of [
    ["accept", "Done"],
    ["cancel", "Canceled"],
  ] as const) {
    it(`unblocks the dependent when the last blocker is ${name}`, async () => {
      await dep("ENG-2", "ENG-1");
      await dep("ENG-2", "ENG-4");
      const first = (await claim()).json();
      expect(first.issue.id).toBe("ENG-1");
      await app.inject({
        method: "POST",
        url: `/v1/runs/${first.run_id}/submit`,
        headers: asAgent(),
        payload: { lease_token: first.lease.token, summary: "Done" },
      });
      await act("ENG-1", action === "accept" ? "accept" : "cancel");
      // ENG-4 is still open.
      expect((await claim()).statusCode).toBe(204);
      await act("ENG-4", "cancel");
      expect((await claim()).json().issue.id).toBe("ENG-2");
    });
  }

  it("lists open blockers in the context pack and omits resolved ones", async () => {
    await dep("ENG-2", "ENG-1");
    await dep("ENG-2", "ENG-4");
    await act("ENG-4", "cancel");
    const pack = (await app.inject({ url: "/v1/issues/ENG-2/context", headers: asAgent() })).json();
    const item = pack.items.find((i: { kind: string }) => i.kind === "blockers");
    expect(item.text).toContain("ENG-1");
    expect(item.text).not.toContain("ENG-4");
  });
});

describe("approval gates", () => {
  const post = (url: string, headers: Record<string, string>, payload: object = {}) =>
    app.inject({ method: "POST", url, headers, payload });
  const open = async (extra: object = {}) => {
    const claimed = (await claim()).json();
    const res = await post(`/v1/runs/${claimed.run_id}/approvals`, asAgent(), {
      lease_token: claimed.lease.token,
      question: "Drop the legacy table?",
      context: "Migration 12 removes it.",
      ...extra,
    });
    return { claimed, res };
  };
  const decide = (gateId: string, decision: string, comment?: string) =>
    post(`/v1/gates/${gateId}/decision`, asHuman(), { decision, comment });
  const heartbeat = async (claimed: { run_id: string; lease: { token: string } }) =>
    post(`/v1/runs/${claimed.run_id}/heartbeat`, asAgent(), { lease_token: claimed.lease.token });
  const issueState = async (id: string) =>
    (await app.inject({ url: `/v1/issues/${id}`, headers: asHuman() })).json().state;

  it("opens a gate, pauses the run and moves the issue to Needs Human", async () => {
    const { claimed, res } = await open();
    expect(res.statusCode).toBe(200);
    const { gate } = res.json();
    expect(gate).toMatchObject({ status: "pending", question: "Drop the legacy table?" });
    expect(await issueState(claimed.issue.id)).toBe("needs_human");
    const inbox = (await app.inject({ url: "/v1/gates", headers: asHuman() })).json();
    expect(inbox).toHaveLength(1);
    expect(inbox[0]).toMatchObject({ id: gate.id, issue_title: claimed.issue.title });
  });

  it("opens a gate through MCP", async () => {
    const claimed = (await claim()).json();
    const res = await app.inject({
      method: "POST",
      url: "/mcp",
      headers: { ...asAgent(), accept: "application/json, text/event-stream" },
      payload: {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "request_approval",
          arguments: {
            run_id: claimed.run_id,
            lease_token: claimed.lease.token,
            question: "Deploy?",
          },
        },
      },
    });
    const result = JSON.parse(res.json().result.content[0].text);
    expect(result.gate.status).toBe("pending");
    expect(await issueState(claimed.issue.id)).toBe("needs_human");
  });

  it("returns the same gate for a retry with the same idempotency key", async () => {
    const { claimed, res } = await open({ idempotency_key: "k1" });
    const retry = await post(`/v1/runs/${claimed.run_id}/approvals`, asAgent(), {
      lease_token: claimed.lease.token,
      question: "Drop the legacy table?",
      idempotency_key: "k1",
    });
    expect(retry.json().gate.id).toBe(res.json().gate.id);
    const detail = (
      await app.inject({ url: `/v1/issues/${claimed.issue.id}`, headers: asHuman() })
    ).json();
    expect(detail.gates).toHaveLength(1);
  });

  it("never hands out a Needs Human issue", async () => {
    const { claimed } = await open();
    await db.query("UPDATE leases SET expires_at = now() - interval '1 second'");
    const next = (await claim()).json();
    expect(next.issue.id).not.toBe(claimed.issue.id);
    const rest = await claim();
    if (rest.statusCode === 200) expect(rest.json().issue.id).not.toBe(claimed.issue.id);
  });

  it("keeps the lease past its expiry while the gate is pending", async () => {
    const { claimed } = await open();
    await db.query("UPDATE leases SET expires_at = now() - interval '1 hour'");
    await claim();
    await claim();
    expect(await issueState(claimed.issue.id)).toBe("needs_human");
    const hb = await heartbeat(claimed);
    expect(hb.statusCode).toBe(200);
    expect(hb.json().gate.status).toBe("pending");
  });

  it("resumes the run on approval and shows the agent the comment", async () => {
    const { claimed, res } = await open();
    const decided = await decide(res.json().gate.id, "approved", "Go ahead");
    expect(decided.statusCode).toBe(200);
    expect(decided.json()).toMatchObject({
      status: "approved",
      comment: "Go ahead",
      decided_by: { name: "Ada Admin" },
    });
    expect(decided.json().decided_at).toBeTruthy();
    expect(await issueState(claimed.issue.id)).toBe("in_progress");
    const hb = (await heartbeat(claimed)).json();
    expect(hb).toMatchObject({
      run_ended: false,
      gate: { status: "approved", comment: "Go ahead" },
    });
    const pack = (
      await app.inject({ url: `/v1/issues/${claimed.issue.id}/context`, headers: asAgent() })
    ).json();
    expect(JSON.stringify(pack.items)).toContain("Go ahead");
    expect((await app.inject({ url: "/v1/gates", headers: asHuman() })).json()).toEqual([]);
  });

  it("ends the run on rejection and tells the agent through heartbeat", async () => {
    const { claimed, res } = await open();
    await decide(res.json().gate.id, "rejected", "Too risky");
    expect(await issueState(claimed.issue.id)).toBe("ready");
    const hb = await heartbeat(claimed);
    expect(hb.statusCode).toBe(200);
    expect(hb.json()).toMatchObject({
      run_ended: true,
      gate: { status: "rejected", comment: "Too risky" },
    });
    const detail = (
      await app.inject({ url: `/v1/issues/${claimed.issue.id}`, headers: asHuman() })
    ).json();
    expect(detail.runs[0].status).toBe("released");
    expect((await claim()).json().issue.id).toBe(claimed.issue.id);
  });

  it("rejects a second decision and non-human deciders", async () => {
    const { res } = await open();
    const id = res.json().gate.id;
    expect((await decide(id, "approved")).statusCode).toBe(200);
    const again = await decide(id, "rejected");
    expect(again.statusCode).toBe(409);
    expect(again.json().error.code).toBe("gate_decided");
    const asBot = await post(`/v1/gates/${id}/decision`, asAgent(), { decision: "approved" });
    expect(asBot.statusCode).toBe(403);
  });

  it("does not let a human move the issue out of Needs Human through the action endpoint", async () => {
    const { claimed } = await open();
    const res = await post(`/v1/issues/${claimed.issue.id}/actions/approve_gate`, asHuman());
    expect(res.statusCode).toBe(400);
  });
});
