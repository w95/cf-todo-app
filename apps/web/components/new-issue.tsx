"use client";

import { type IssueDetail, PRIORITIES, PRIORITY_LABELS, type Priority } from "@baton/core";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { ApiError, api } from "@/lib/api";
import { useShell } from "./shell";

const lines = (text: string) =>
  text
    .split("\n")
    .map((l) => l.replace(/^[-*]\s*/, "").trim())
    .filter(Boolean);

export function NewIssueDialog({ team, onClose }: { team: string; onClose: () => void }) {
  const router = useRouter();
  const { toast } = useShell();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [criteria, setCriteria] = useState("");
  const [capabilities, setCapabilities] = useState("");
  const [priority, setPriority] = useState<Priority>("none");
  const [ready, setReady] = useState(true);
  const [saving, setSaving] = useState(false);

  async function submit(e?: FormEvent) {
    e?.preventDefault();
    if (!title.trim() || saving) return;
    setSaving(true);
    try {
      const issue = await api<IssueDetail>("/v1/issues", {
        method: "POST",
        body: {
          team,
          title,
          description,
          priority,
          acceptance_criteria: lines(criteria),
          capabilities: capabilities
            .split(",")
            .map((c) => c.trim())
            .filter(Boolean),
          state: ready ? "ready" : "backlog",
        },
      });
      onClose();
      toast(`Created ${issue.id}`);
      router.push(`/issues/${issue.id}`);
    } catch (err) {
      setSaving(false);
      toast(err instanceof ApiError ? err.message : "Could not create the issue", "error");
    }
  }

  const field = "w-full bg-transparent outline-none placeholder:text-zinc-600";
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 pt-[12vh]">
      <form
        role="dialog"
        aria-modal="true"
        aria-label="New issue"
        onSubmit={submit}
        onKeyDown={(e) => {
          if (e.key === "Escape") onClose();
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void submit();
        }}
        className="w-[640px] rounded-xl border border-white/10 bg-[#1b1c1f] shadow-2xl"
      >
        <div className="flex items-center gap-2 px-5 pt-4 text-[12px] text-zinc-500">
          <span className="rounded bg-white/[0.06] px-1.5 py-0.5 text-zinc-300">{team}</span>
          <span>›</span>
          <span>New issue</span>
        </div>
        <div className="space-y-3 px-5 py-4">
          <input
            // biome-ignore lint/a11y/noAutofocus: the dialog opens to type a title.
            autoFocus
            aria-label="Title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Issue title"
            className={`${field} text-[18px] font-medium`}
          />
          <textarea
            aria-label="Description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Add a description…"
            rows={3}
            className={`${field} resize-none text-[14px] text-zinc-300`}
          />
          <textarea
            aria-label="Acceptance criteria"
            value={criteria}
            onChange={(e) => setCriteria(e.target.value)}
            placeholder={"Acceptance criteria, one per line"}
            rows={3}
            className={`${field} resize-none rounded-md border border-white/[0.06] p-2 text-[13px] text-zinc-300`}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-white/[0.06] px-5 py-3 text-[12px]">
          <select
            aria-label="Priority"
            value={priority}
            onChange={(e) => setPriority(e.target.value as Priority)}
            className="rounded-md border border-white/10 bg-transparent px-2 py-1 text-zinc-300"
          >
            {PRIORITIES.map((p) => (
              <option key={p} value={p} className="bg-zinc-900">
                {PRIORITY_LABELS[p]}
              </option>
            ))}
          </select>
          <input
            aria-label="Capabilities"
            value={capabilities}
            onChange={(e) => setCapabilities(e.target.value)}
            placeholder="Capabilities: typescript, testing"
            className="w-56 rounded-md border border-white/10 bg-transparent px-2 py-1 text-zinc-300 outline-none placeholder:text-zinc-600"
          />
          <label className="flex items-center gap-1.5 text-zinc-400">
            <input type="checkbox" checked={ready} onChange={(e) => setReady(e.target.checked)} />
            Ready for agents
          </label>
          <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-2 py-1 text-zinc-400 hover:text-zinc-200"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!title.trim() || saving}
              className="rounded-md bg-indigo-500 px-3 py-1.5 font-medium text-white disabled:opacity-40"
            >
              Create issue <span className="ml-1 text-indigo-200">⌘↵</span>
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
