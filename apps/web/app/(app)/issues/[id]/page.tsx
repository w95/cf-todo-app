"use client";

import {
  ACTION_LABELS,
  availableActions,
  type Gate,
  type IssueAction,
  type IssueDetail,
  type IssueLink,
  type IssuePatch,
  PRIORITIES,
  PRIORITY_LABELS,
  type Priority,
  type Run,
  STATE_LABELS,
  type TimelineEvent,
  TRANSITIONS,
} from "@baton/core";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { type ReactNode, useRef, useState } from "react";
import { Avatar, PriorityIcon, StateIcon } from "@/components/icons";
import { LeaseTimer } from "@/components/lease-timer";
import { usePageCommands, useShell } from "@/components/shell";
import { ApiError, api, useResource } from "@/lib/api";
import { money, timeAgo } from "@/lib/format";
import { useHotkeys } from "@/lib/hotkeys";

export default function IssuePage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { toast } = useShell();
  const {
    data: issue,
    setData,
    error,
  } = useResource<IssueDetail>(`/v1/issues/${id}`, (e) => e.issue_id === id || e.issue_id === null);
  const [draft, setDraft] = useState("");
  const commentRef = useRef<HTMLTextAreaElement>(null);

  async function write(path: string, body: unknown, optimistic?: Partial<IssueDetail>) {
    if (!issue) return;
    const before = issue;
    if (optimistic) setData({ ...issue, ...optimistic });
    try {
      setData(
        await api<IssueDetail>(`/v1/issues/${id}${path}`, {
          method: path ? "POST" : "PATCH",
          body,
        }),
      );
      return true;
    } catch (err) {
      setData(before);
      toast(err instanceof ApiError ? err.message : "Something went wrong", "error");
      return false;
    }
  }

  const act = async (action: IssueAction) => {
    const comment = draft.trim() || undefined;
    if (await write(`/actions/${action}`, { comment }, { state: TRANSITIONS[action].to })) {
      setDraft("");
      toast(ACTION_LABELS[action]);
    }
  };
  const patch = (p: IssuePatch) => write("", p, p);
  const comment = async () => {
    if (draft.trim() && (await write("/comments", { body: draft }))) setDraft("");
  };

  const actions = issue ? availableActions(issue.state, "human") : [];
  usePageCommands([
    ...actions.map((a) => ({
      id: `action-${a}`,
      group: issue?.id ?? "Issue",
      label: ACTION_LABELS[a],
      run: () => void act(a),
    })),
    ...PRIORITIES.map((p) => ({
      id: `priority-${p}`,
      group: "Set priority",
      label: PRIORITY_LABELS[p],
      icon: <PriorityIcon priority={p} />,
      run: () => void patch({ priority: p }),
    })),
    {
      id: "comment",
      group: issue?.id ?? "Issue",
      label: "Add comment",
      run: () => commentRef.current?.focus(),
    },
  ]);
  useHotkeys({ Escape: () => router.push("/"), r: () => commentRef.current?.focus() });

  if (error) return <div className="p-10 text-[13px] text-zinc-400">{error.message}</div>;
  if (!issue) return <div className="p-5 text-[13px] text-zinc-500">Loading…</div>;

  const activeRun = issue.runs.find((r) => r.status === "active");
  const activity = [
    // A claim already shows as "moved Ready → In Progress", so its run.started twin adds nothing.
    ...issue.timeline
      .filter((e) => e.type !== "run.started" && !e.type.startsWith("gate."))
      .map((e) => ({
        at: e.created_at,
        key: `e${e.id}`,
        node: <EventRow event={e} />,
      })),
    // A gate shows as one card that carries its question and, later, the decision.
    ...issue.gates.map((g) => ({
      at: g.created_at,
      key: g.id,
      node: <GateCard gate={g} />,
    })),
    ...issue.comments.map((c) => ({
      at: c.created_at,
      key: c.id,
      node: (
        <div className="rounded-lg border border-white/[0.06] bg-white/[0.02] p-3">
          <div className="mb-1.5 flex items-center gap-2 text-[12px]">
            <Avatar member={c.author} size={16} />
            <span className="font-medium">{c.author.name}</span>
            {c.author.kind === "agent" && <span className="text-zinc-500">agent</span>}
            <span className="text-zinc-500">{timeAgo(c.created_at)}</span>
          </div>
          <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-zinc-300">{c.body}</p>
        </div>
      ),
    })),
  ].sort((a, b) => a.at.localeCompare(b.at));

  return (
    <div className="flex h-full flex-col">
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-white/[0.06] px-5 text-[13px]">
        <Link href="/" className="text-zinc-500 hover:text-zinc-300">
          Issues
        </Link>
        <span className="text-zinc-600">›</span>
        {issue.parent_id && (
          <>
            <Link href={`/issues/${issue.parent_id}`} className="text-zinc-500 hover:text-zinc-300">
              {issue.parent_id}
            </Link>
            <span className="text-zinc-600">›</span>
          </>
        )}
        <span>{issue.id}</span>
        <div className="ml-auto flex gap-2">
          {actions.map((a) => (
            <button
              key={a}
              type="button"
              onClick={() => void act(a)}
              className={`rounded-md px-2.5 py-1 text-[12px] font-medium ${
                a === "accept" || a === "triage"
                  ? "bg-indigo-500 text-white"
                  : "border border-white/10 text-zinc-300 hover:bg-white/[0.04]"
              }`}
            >
              {ACTION_LABELS[a]}
            </button>
          ))}
        </div>
      </header>
      <div className="flex min-h-0 flex-1">
        <div className="flex-1 overflow-y-auto">
          <div className="mx-auto max-w-3xl px-10 py-8">
            <input
              key={`t-${issue.title}`}
              aria-label="Title"
              defaultValue={issue.title}
              onBlur={(e) =>
                e.target.value.trim() &&
                e.target.value !== issue.title &&
                patch({ title: e.target.value })
              }
              className="w-full bg-transparent text-[22px] font-semibold outline-none"
            />
            <textarea
              key={`d-${issue.description}`}
              aria-label="Description"
              defaultValue={issue.description}
              placeholder="Add a description…"
              rows={Math.max(2, issue.description.split("\n").length)}
              onBlur={(e) =>
                e.target.value !== issue.description && patch({ description: e.target.value })
              }
              className="mt-3 w-full resize-none bg-transparent text-[14px] leading-relaxed text-zinc-300 outline-none placeholder:text-zinc-600"
            />
            {issue.acceptance_criteria.length > 0 && (
              <Section title="Acceptance criteria">
                <ul className="space-y-1.5">
                  {issue.acceptance_criteria.map((c) => (
                    <li key={c} className="flex gap-2 text-[13px] text-zinc-300">
                      <span
                        className={issue.state === "done" ? "text-emerald-400" : "text-zinc-600"}
                      >
                        {issue.state === "done" ? "✓" : "○"}
                      </span>
                      {c}
                    </li>
                  ))}
                </ul>
              </Section>
            )}
            {issue.sub_issues.length > 0 && (
              <Section title="Sub-issues">
                {issue.sub_issues.map((s) => (
                  <Link
                    key={s.id}
                    href={`/issues/${s.id}`}
                    className="flex items-center gap-2 rounded px-1 py-1.5 text-[13px] hover:bg-white/[0.03]"
                  >
                    <StateIcon state={s.state} />
                    <span className="text-zinc-500">{s.id}</span>
                    {s.title}
                  </Link>
                ))}
              </Section>
            )}
            {issue.blocked_by.length > 0 && (
              <Section title="Blocked by">
                <LinkList issues={issue.blocked_by} />
              </Section>
            )}
            {issue.blocks.length > 0 && (
              <Section title="Blocks">
                <LinkList issues={issue.blocks} />
              </Section>
            )}
            <Section title="Activity">
              <div className="space-y-3">
                {activity.map((a) => (
                  <div key={a.key}>{a.node}</div>
                ))}
              </div>
              <div className="mt-4 rounded-lg border border-white/[0.08] bg-white/[0.02] focus-within:border-white/20">
                <textarea
                  ref={commentRef}
                  aria-label="Comment"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void comment();
                    if (e.key === "Escape") e.currentTarget.blur();
                  }}
                  placeholder="Leave a comment… An action button above posts it with the action."
                  rows={3}
                  className="w-full resize-none bg-transparent p-3 text-[13px] outline-none placeholder:text-zinc-600"
                />
                <div className="flex justify-end p-2">
                  <button
                    type="button"
                    disabled={!draft.trim()}
                    onClick={() => void comment()}
                    className="rounded-md bg-white/[0.08] px-3 py-1 text-[12px] disabled:opacity-40"
                  >
                    Comment <span className="text-zinc-500">⌘↵</span>
                  </button>
                </div>
              </div>
            </Section>
          </div>
        </div>
        <aside className="w-80 shrink-0 overflow-y-auto border-l border-white/[0.06] p-5 text-[13px]">
          <Property label="Status">
            <StateIcon state={issue.state} /> {STATE_LABELS[issue.state]}
          </Property>
          <Property label="Priority">
            <PriorityIcon priority={issue.priority} />
            <select
              aria-label="Priority"
              value={issue.priority}
              onChange={(e) => void patch({ priority: e.target.value as Priority })}
              className="bg-transparent outline-none"
            >
              {PRIORITIES.map((p) => (
                <option key={p} value={p} className="bg-zinc-900">
                  {PRIORITY_LABELS[p]}
                </option>
              ))}
            </select>
          </Property>
          <Property label="Assignee">
            {issue.assignee ? (
              <>
                <Avatar member={issue.assignee} size={16} /> {issue.assignee.name}
              </>
            ) : (
              <span className="text-zinc-500">Unassigned</span>
            )}
          </Property>
          {issue.lease_expires_at && (
            <Property label="Lease">
              <LeaseTimer expiresAt={issue.lease_expires_at} />
            </Property>
          )}
          <Property label="Needs">
            {issue.capabilities.length ? (
              <span className="flex flex-wrap gap-1">
                {issue.capabilities.map((c) => (
                  <span
                    key={c}
                    className="rounded-full border border-white/[0.08] px-2 text-[11px] text-zinc-400"
                  >
                    {c}
                  </span>
                ))}
              </span>
            ) : (
              <span className="text-zinc-500">Any agent</span>
            )}
          </Property>
          <Property label="Created">
            <Avatar member={issue.created_by} size={16} /> {timeAgo(issue.created_at)}
          </Property>
          <div className="mt-6 mb-2 text-[12px] font-medium text-zinc-500">
            Runs{" "}
            {issue.runs.length > 0 && <span className="text-zinc-600">{issue.runs.length}</span>}
          </div>
          {issue.runs.length === 0 && (
            <p className="text-[12px] text-zinc-600">No agent has claimed this issue yet.</p>
          )}
          <div className="space-y-2">
            {issue.runs.map((r) => (
              <RunCard key={r.id} run={r} live={r === activeRun} />
            ))}
          </div>
        </aside>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className="mb-3 border-b border-white/[0.06] pb-2 text-[12px] font-medium text-zinc-500">
        {title}
      </h2>
      {children}
    </section>
  );
}

function LinkList({ issues }: { issues: IssueLink[] }) {
  return issues.map((i) => (
    <Link
      key={i.id}
      href={`/issues/${i.id}`}
      className="flex items-center gap-2 rounded px-1 py-1.5 text-[13px] hover:bg-white/[0.03]"
    >
      <StateIcon state={i.state} />
      <span className="text-zinc-500">{i.id}</span>
      {i.title}
    </Link>
  ));
}

function Property({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-8 items-center">
      <span className="w-24 shrink-0 text-zinc-500">{label}</span>
      <span className="flex min-w-0 items-center gap-1.5">{children}</span>
    </div>
  );
}

const RUN_BADGES: Record<Run["status"], string> = {
  active: "bg-amber-400/15 text-amber-300",
  submitted: "bg-indigo-400/15 text-indigo-300",
  released: "bg-zinc-500/15 text-zinc-400",
  expired: "bg-red-400/15 text-red-300",
};

function RunCard({ run, live }: { run: Run; live: boolean }) {
  return (
    <div
      className={`rounded-lg border p-3 ${live ? "border-amber-400/30" : "border-white/[0.06]"}`}
    >
      <div className="flex items-center gap-2">
        <Avatar member={run.agent} size={16} />
        <span className="truncate font-medium">{run.agent.name}</span>
        <span className={`ml-auto rounded px-1.5 py-px text-[11px] ${RUN_BADGES[run.status]}`}>
          {run.status}
        </span>
      </div>
      {run.progress && <p className="mt-2 text-[12px] text-zinc-300">{run.progress}</p>}
      {run.summary && <p className="mt-2 text-[12px] text-zinc-400">{run.summary}</p>}
      <div className="mt-2 flex gap-3 text-[11px] text-zinc-500">
        <span>{run.tokens.toLocaleString()} tokens</span>
        <span>{money(run.cost_usd)}</span>
        <span className="ml-auto">{timeAgo(run.started_at)}</span>
      </div>
      {run.artifacts.map((a) => (
        <a
          key={a.id}
          href={a.url}
          target="_blank"
          rel="noreferrer"
          className="mt-2 flex items-center gap-1.5 truncate text-[12px] text-indigo-300 hover:underline"
        >
          <span className="rounded bg-white/[0.06] px-1 text-[10px] uppercase text-zinc-400">
            {a.kind}
          </span>
          {a.title}
        </a>
      ))}
    </div>
  );
}

function describe(e: TimelineEvent): ReactNode {
  const d = e.data as Record<string, string>;
  switch (e.type) {
    case "issue.created":
      return "created the issue";
    case "issue.updated":
      return `updated ${(e.data.fields as string[]).join(", ").replaceAll("_", " ")}`;
    case "issue.state_changed": {
      if (d.action === "claim") return "claimed the issue";
      const from = STATE_LABELS[d.from as keyof typeof STATE_LABELS];
      const to = STATE_LABELS[d.to as keyof typeof STATE_LABELS];
      const note = d.summary ?? d.reason;
      return (
        <>
          moved {from} → <span className="text-zinc-300">{to}</span>
          {note && <span className="text-zinc-400"> · {note}</span>}
        </>
      );
    }
    case "run.progress":
      return <>reported progress: {d.progress}</>;
    case "lease.expired":
      return "lease expired without a heartbeat; the issue went back to Ready";
    case "artifact.attached":
      return (
        <>
          attached {d.kind}{" "}
          <a
            href={d.url}
            target="_blank"
            rel="noreferrer"
            className="text-indigo-300 hover:underline"
          >
            {d.title}
          </a>
        </>
      );
    case "sub_issue.created":
      return (
        <>
          created sub-issue{" "}
          <Link href={`/issues/${d.id}`} className="text-indigo-300 hover:underline">
            {d.id}
          </Link>
        </>
      );
    case "dependency.added":
    case "dependency.removed":
      return (
        <>
          {e.type === "dependency.added" ? "added" : "removed"} blocker{" "}
          <Link href={`/issues/${d.blocked_by_id}`} className="text-indigo-300 hover:underline">
            {d.blocked_by_id}
          </Link>
        </>
      );
    default:
      return e.type;
  }
}

function EventRow({ event }: { event: TimelineEvent }) {
  return (
    <div className="flex items-center gap-2 pl-1 text-[12px] text-zinc-500">
      {event.actor ? (
        <Avatar member={event.actor} size={14} />
      ) : (
        <span className="w-3.5 text-center">·</span>
      )}
      <span className="font-medium text-zinc-400">{event.actor?.name ?? "Baton"}</span>
      <span className="min-w-0 truncate">{describe(event)}</span>
      <span className="ml-auto shrink-0">{timeAgo(event.created_at)}</span>
    </div>
  );
}

function GateCard({ gate }: { gate: Gate }) {
  const tone =
    gate.status === "pending"
      ? "border-amber-400/30 bg-amber-400/[0.05]"
      : gate.status === "approved"
        ? "border-emerald-400/20 bg-emerald-400/[0.04]"
        : "border-red-400/20 bg-red-400/[0.04]";
  return (
    <div className={`rounded-lg border p-3 ${tone}`}>
      <div className="mb-1.5 flex items-center gap-2 text-[12px]">
        <span className="font-medium">Approval requested</span>
        <span className="text-zinc-400">
          {gate.status === "pending" ? "waiting for a human" : gate.status}
        </span>
        <span className="ml-auto text-zinc-500">{timeAgo(gate.created_at)}</span>
      </div>
      <p className="whitespace-pre-wrap text-[13px] text-zinc-200">{gate.question}</p>
      {gate.context && (
        <p className="mt-1.5 whitespace-pre-wrap text-[12px] text-zinc-400">{gate.context}</p>
      )}
      {gate.status === "pending" ? (
        <Link
          href="/inbox"
          className="mt-2 inline-block text-[12px] text-indigo-300 hover:underline"
        >
          Decide in the inbox
        </Link>
      ) : (
        <p className="mt-2 text-[12px] text-zinc-400">
          {gate.status === "approved" ? "Approved" : "Rejected"} by {gate.decided_by?.name}{" "}
          {gate.decided_at && timeAgo(gate.decided_at)}
          {gate.comment && <span className="text-zinc-300"> · {gate.comment}</span>}
        </p>
      )}
    </div>
  );
}
