"use client";

import type { Member } from "@baton/core";
import { type FormEvent, useState } from "react";
import { Avatar } from "@/components/icons";
import { useShell } from "@/components/shell";
import { API_URL, ApiError, api, useResource } from "@/lib/api";
import { timeAgo } from "@/lib/format";

type Agent = Member & {
  capabilities: string[];
  owner: Member;
  active: boolean;
  created_at: string;
};

export default function AgentsPage() {
  const { toast } = useShell();
  const { data: agents, reload } = useResource<Agent[]>("/v1/agents", () => false);
  const [name, setName] = useState("");
  const [capabilities, setCapabilities] = useState("");
  const [revealed, setRevealed] = useState<{ name: string; token: string } | null>(null);

  async function run(fn: () => Promise<void>) {
    try {
      await fn();
      await reload();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Something went wrong", "error");
    }
  }

  const create = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    void run(async () => {
      const caps = capabilities
        .split(",")
        .map((c) => c.trim())
        .filter(Boolean);
      const { token } = await api<{ token: string }>("/v1/agents", {
        method: "POST",
        body: { name, capabilities: caps },
      });
      setRevealed({ name, token });
      setName("");
      setCapabilities("");
    });
  };

  const rotate = (agent: Agent) =>
    run(async () => {
      const { token } = await api<{ token: string }>(`/v1/agents/${agent.id}/token`, {
        method: "POST",
      });
      setRevealed({ name: agent.name, token });
    });

  const revoke = (agent: Agent) =>
    run(async () => {
      await api(`/v1/agents/${agent.id}/token`, { method: "DELETE" });
      toast(`Revoked ${agent.name}'s token`);
    });

  const input =
    "rounded-md border border-white/10 bg-white/[0.03] px-3 py-1.5 text-[13px] outline-none placeholder:text-zinc-600 focus:border-indigo-400";
  return (
    <div className="h-full overflow-y-auto">
      <header className="flex h-12 items-center border-b border-white/[0.06] px-5 text-[13px] font-medium">
        Agents
      </header>
      <div className="mx-auto max-w-3xl px-8 py-8">
        <p className="mb-6 text-[13px] text-zinc-400">
          Agents are members with an owner, capabilities and a token. An agent only claims issues
          whose required capabilities it has. Tokens are stored hashed, so each one is shown once.
        </p>
        <form onSubmit={create} className="mb-8 flex gap-2">
          <input
            aria-label="Agent name"
            placeholder="Agent name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className={`${input} w-48`}
          />
          <input
            aria-label="Agent capabilities"
            placeholder="Capabilities: typescript, docs"
            value={capabilities}
            onChange={(e) => setCapabilities(e.target.value)}
            className={`${input} flex-1`}
          />
          <button
            type="submit"
            className="rounded-md bg-indigo-500 px-3 text-[13px] font-medium text-white"
          >
            Create agent
          </button>
        </form>

        {revealed && (
          <div className="mb-8 rounded-lg border border-emerald-500/30 bg-emerald-500/[0.06] p-4 text-[13px]">
            <div className="mb-2 font-medium text-emerald-300">
              Token for {revealed.name}. Copy it now.
            </div>
            <div className="flex gap-2">
              <code className="flex-1 truncate rounded bg-black/40 px-2 py-1.5 font-mono text-[12px]">
                {revealed.token}
              </code>
              <button
                type="button"
                onClick={() =>
                  navigator.clipboard.writeText(revealed.token).then(() => toast("Token copied"))
                }
                className="rounded-md border border-white/10 px-2 text-[12px]"
              >
                Copy
              </button>
            </div>
            <div className="mt-3 mb-1 text-[12px] text-zinc-400">MCP client configuration</div>
            <pre className="overflow-x-auto rounded bg-black/40 p-2 font-mono text-[11px] text-zinc-300">
              {JSON.stringify(
                {
                  mcpServers: {
                    baton: {
                      type: "http",
                      url: `${API_URL}/mcp`,
                      headers: { Authorization: `Bearer ${revealed.token}` },
                    },
                  },
                },
                null,
                2,
              )}
            </pre>
          </div>
        )}

        <div className="divide-y divide-white/[0.05] rounded-lg border border-white/[0.06]">
          {agents?.length === 0 && (
            <div className="p-4 text-[13px] text-zinc-500">No agents yet.</div>
          )}
          {agents?.map((agent) => (
            <div key={agent.id} className="flex items-center gap-3 px-4 py-3 text-[13px]">
              <Avatar member={agent} size={22} />
              <div className="min-w-0">
                <div className="font-medium">{agent.name}</div>
                <div className="text-[12px] text-zinc-500">
                  Owned by {agent.owner.name} · added {timeAgo(agent.created_at)}
                </div>
              </div>
              <div className="flex flex-wrap gap-1">
                {agent.capabilities.map((c) => (
                  <span
                    key={c}
                    className="rounded-full border border-white/[0.08] px-2 text-[11px] text-zinc-400"
                  >
                    {c}
                  </span>
                ))}
              </div>
              <span
                className={`ml-auto text-[12px] ${agent.active ? "text-emerald-400" : "text-zinc-500"}`}
              >
                {agent.active ? "Active" : "Revoked"}
              </span>
              <button
                type="button"
                onClick={() => void rotate(agent)}
                className="rounded-md border border-white/10 px-2 py-1 text-[12px] text-zinc-300 hover:bg-white/[0.04]"
              >
                {agent.active ? "Rotate token" : "New token"}
              </button>
              {agent.active && (
                <button
                  type="button"
                  onClick={() => void revoke(agent)}
                  className="rounded-md border border-red-500/30 px-2 py-1 text-[12px] text-red-300 hover:bg-red-500/10"
                >
                  Revoke
                </button>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
