"use client";

import type { InboxGate } from "@baton/core";
import Link from "next/link";
import { useState } from "react";
import { Avatar } from "@/components/icons";
import { useShell } from "@/components/shell";
import { ApiError, api, useResource } from "@/lib/api";
import { timeAgo } from "@/lib/format";

export default function InboxPage() {
  const { data: gates, reload } = useResource<InboxGate[]>(
    "/v1/gates",
    (e) => e.type.startsWith("gate.") || e.type === "resync",
  );

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-2xl px-6 py-8">
        <h1 className="mb-1 text-[15px] font-semibold">Inbox</h1>
        <p className="mb-6 text-[13px] text-zinc-500">
          Agents are paused on these steps until a human decides.
        </p>
        {!gates && <p className="text-[13px] text-zinc-500">Loading…</p>}
        {gates?.length === 0 && (
          <p className="text-[13px] text-zinc-500">Nothing is waiting for you.</p>
        )}
        <div className="flex flex-col gap-3">
          {gates?.map((gate) => (
            <GateItem key={gate.id} gate={gate} onDecided={reload} />
          ))}
        </div>
      </div>
    </div>
  );
}

function GateItem({ gate, onDecided }: { gate: InboxGate; onDecided: () => Promise<void> }) {
  const { toast } = useShell();
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);

  async function decide(decision: "approved" | "rejected") {
    setBusy(true);
    try {
      await api(`/v1/gates/${gate.id}/decision`, {
        method: "POST",
        body: { decision, comment: comment.trim() || undefined },
      });
      toast(`${decision === "approved" ? "Approved" : "Rejected"} ${gate.issue_id}`);
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Something went wrong", "error");
    } finally {
      setBusy(false);
      await onDecided();
    }
  }

  return (
    <div className="rounded-lg border border-amber-400/30 bg-amber-400/[0.05] p-3">
      <div className="mb-1.5 flex items-center gap-2 text-[12px]">
        <Avatar member={gate.agent} size={16} />
        <span className="font-medium">{gate.agent.name}</span>
        <Link href={`/issues/${gate.issue_id}`} className="text-indigo-300 hover:underline">
          {gate.issue_id} {gate.issue_title}
        </Link>
        <span className="ml-auto text-zinc-500">{timeAgo(gate.created_at)}</span>
      </div>
      <p className="whitespace-pre-wrap text-[13px] text-zinc-200">{gate.question}</p>
      {gate.context && (
        <p className="mt-1.5 whitespace-pre-wrap text-[12px] text-zinc-400">{gate.context}</p>
      )}
      <input
        value={comment}
        onChange={(e) => setComment(e.target.value)}
        placeholder="Comment (optional)"
        aria-label="Comment"
        className="mt-3 w-full rounded-md border border-white/10 bg-transparent px-2 py-1.5 text-[13px] outline-none focus:border-indigo-400/50"
      />
      <div className="mt-2 flex gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => void decide("approved")}
          className="rounded-md bg-emerald-600 px-3 py-1 text-[12px] font-medium hover:bg-emerald-500 disabled:opacity-50"
        >
          Approve
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void decide("rejected")}
          className="rounded-md bg-white/[0.08] px-3 py-1 text-[12px] font-medium hover:bg-white/[0.12] disabled:opacity-50"
        >
          Reject
        </button>
      </div>
    </div>
  );
}
