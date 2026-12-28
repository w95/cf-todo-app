"use client";

import {
  actionBetween,
  type IssueAction,
  type IssueState,
  type IssueSummary,
  STATE_LABELS,
} from "@baton/core";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { Avatar, PriorityIcon, StateIcon } from "@/components/icons";
import { LeaseTimer } from "@/components/lease-timer";
import { usePageCommands, useShell } from "@/components/shell";
import { ApiError, api, useResource } from "@/lib/api";
import { timeAgo } from "@/lib/format";
import { useHotkeys } from "@/lib/hotkeys";

const LIST_ORDER: IssueState[] = [
  "needs_human",
  "in_review",
  "in_progress",
  "ready",
  "backlog",
  "done",
  "canceled",
];
const BOARD_ORDER: IssueState[] = [
  "backlog",
  "ready",
  "in_progress",
  "needs_human",
  "in_review",
  "done",
];

export default function IssuesPage() {
  return (
    <Suspense>
      <Issues />
    </Suspense>
  );
}

function Issues() {
  const router = useRouter();
  const view = useSearchParams().get("view") === "board" ? "board" : "list";
  const { team, toast } = useShell();
  const { data: issues, setData } = useResource<IssueSummary[]>(`/v1/issues?team=${team}`);
  const setView = (v: "list" | "board") => router.replace(v === "board" ? "/?view=board" : "/");

  /** Moves an issue on screen at once, then asks the API; puts it back if the API says no. */
  async function move(issue: IssueSummary, to: IssueState) {
    if (issue.state === to) return;
    const action = actionBetween(issue.state, to, "human");
    if (!action) {
      toast(
        to === "in_progress"
          ? "Agents move issues to In Progress by claiming them"
          : `${STATE_LABELS[issue.state]} → ${STATE_LABELS[to]} is not a move you can make`,
        "error",
      );
      return;
    }
    const patch = (state: IssueState) =>
      setData((all) => all?.map((i) => (i.id === issue.id ? { ...i, state } : i)) ?? null);
    patch(to);
    try {
      await api(`/v1/issues/${issue.id}/actions/${action satisfies IssueAction}`, {
        method: "POST",
      });
    } catch (err) {
      patch(issue.state);
      toast(err instanceof ApiError ? err.message : "Could not move the issue", "error");
    }
  }

  usePageCommands([
    {
      id: "toggle-view",
      group: "View",
      label: view === "board" ? "Switch to list view" : "Switch to board view",
      shortcut: "B",
      run: () => setView(view === "board" ? "list" : "board"),
    },
    ...(issues ?? []).map((i) => ({
      id: `open-${i.id}`,
      group: "Issues",
      label: `${i.id} ${i.title}`,
      icon: <StateIcon state={i.state} />,
      run: () => router.push(`/issues/${i.id}`),
    })),
  ]);
  useHotkeys({ b: () => setView(view === "board" ? "list" : "board") });

  return (
    <div className="flex h-full flex-col">
      <header className="flex h-12 shrink-0 items-center gap-3 border-b border-white/[0.06] px-5">
        <h1 className="text-[13px] font-medium">Issues</h1>
        <div className="flex rounded-md border border-white/[0.08] p-0.5 text-[12px]">
          {(["list", "board"] as const).map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setView(v)}
              className={`rounded px-2 py-0.5 capitalize ${view === v ? "bg-white/[0.08] text-zinc-100" : "text-zinc-500"}`}
            >
              {v}
            </button>
          ))}
        </div>
        <span className="ml-auto text-[12px] text-zinc-500">
          <kbd>J</kbd>/<kbd>K</kbd> move · <kbd>↵</kbd> open · <kbd>B</kbd> board · <kbd>C</kbd> new
        </span>
      </header>
      {!issues ? (
        <div className="p-5 text-[13px] text-zinc-500">Loading…</div>
      ) : view === "list" ? (
        <ListView issues={issues} />
      ) : (
        <BoardView issues={issues} onMove={move} />
      )}
    </div>
  );
}

function ListView({ issues }: { issues: IssueSummary[] }) {
  const router = useRouter();
  const ordered = LIST_ORDER.flatMap((state) => issues.filter((i) => i.state === state));
  const [cursor, setCursor] = useState(0);
  const selected = ordered[Math.min(cursor, ordered.length - 1)];
  const rowRefs = useRef(new Map<string, HTMLAnchorElement>());

  useEffect(() => {
    if (selected) rowRefs.current.get(selected.id)?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  useHotkeys({
    j: () => setCursor((c) => Math.min(c + 1, ordered.length - 1)),
    k: () => setCursor((c) => Math.max(c - 1, 0)),
    ArrowDown: () => setCursor((c) => Math.min(c + 1, ordered.length - 1)),
    ArrowUp: () => setCursor((c) => Math.max(c - 1, 0)),
    Enter: () => selected && router.push(`/issues/${selected.id}`),
  });

  if (!issues.length) {
    return (
      <div className="p-10 text-center text-[13px] text-zinc-500">
        No issues yet. Press C to create one.
      </div>
    );
  }
  return (
    <div className="flex-1 overflow-y-auto pb-10">
      {LIST_ORDER.map((state) => {
        const group = ordered.filter((i) => i.state === state);
        if (!group.length) return null;
        return (
          <section key={state}>
            <div className="sticky top-0 z-10 flex items-center gap-2 border-b border-white/[0.04] bg-[#141516] px-5 py-1.5 text-[12px] font-medium">
              <StateIcon state={state} />
              {STATE_LABELS[state]}
              <span className="text-zinc-500">{group.length}</span>
            </div>
            {group.map((issue) => (
              <Link
                key={issue.id}
                href={`/issues/${issue.id}`}
                ref={(el) => {
                  if (el) rowRefs.current.set(issue.id, el);
                }}
                onMouseEnter={() => setCursor(ordered.indexOf(issue))}
                className={`flex h-10 items-center gap-3 border-b border-white/[0.03] px-5 text-[13px] ${
                  selected?.id === issue.id ? "bg-white/[0.04]" : ""
                }`}
              >
                <PriorityIcon priority={issue.priority} />
                <span className="w-14 shrink-0 text-zinc-500">{issue.id}</span>
                <StateIcon state={issue.state} />
                <span className="truncate">{issue.title}</span>
                {issue.parent_id && (
                  <span className="shrink-0 text-[11px] text-zinc-500">↳ {issue.parent_id}</span>
                )}
                <span className="ml-auto flex shrink-0 items-center gap-2">
                  {issue.capabilities.map((c) => (
                    <span
                      key={c}
                      className="rounded-full border border-white/[0.08] px-2 py-px text-[11px] text-zinc-400"
                    >
                      {c}
                    </span>
                  ))}
                  {issue.lease_expires_at && <LeaseTimer expiresAt={issue.lease_expires_at} />}
                  <span className="w-16 text-right text-[12px] text-zinc-500">
                    {timeAgo(issue.updated_at)}
                  </span>
                  {issue.assignee ? (
                    <Avatar member={issue.assignee} />
                  ) : (
                    <span className="w-[18px]" />
                  )}
                </span>
              </Link>
            ))}
          </section>
        );
      })}
    </div>
  );
}

function BoardView({
  issues,
  onMove,
}: {
  issues: IssueSummary[];
  onMove: (issue: IssueSummary, to: IssueState) => void;
}) {
  const [dragging, setDragging] = useState<IssueSummary | null>(null);
  const [over, setOver] = useState<IssueState | null>(null);
  return (
    <div className="flex flex-1 gap-3 overflow-x-auto p-4">
      {BOARD_ORDER.map((state) => {
        const column = issues.filter((i) => i.state === state);
        const droppable = dragging && actionBetween(dragging.state, state, "human");
        return (
          <section
            key={state}
            aria-label={STATE_LABELS[state]}
            onDragOver={(e) => {
              e.preventDefault();
              setOver(state);
            }}
            onDragLeave={() => setOver((o) => (o === state ? null : o))}
            onDrop={() => {
              if (dragging) onMove(dragging, state);
              setDragging(null);
              setOver(null);
            }}
            className={`flex min-w-56 flex-1 flex-col rounded-lg transition-colors ${
              over === state
                ? droppable
                  ? "bg-indigo-500/10"
                  : "bg-red-500/5"
                : "bg-white/[0.015]"
            }`}
          >
            <div className="flex items-center gap-2 px-3 py-2.5 text-[12px] font-medium">
              <StateIcon state={state} />
              {STATE_LABELS[state]}
              <span className="text-zinc-500">{column.length}</span>
            </div>
            <div className="flex flex-1 flex-col gap-2 overflow-y-auto px-2 pb-2">
              {column.map((issue) => (
                <Link
                  key={issue.id}
                  href={`/issues/${issue.id}`}
                  draggable
                  onDragStart={() => setDragging(issue)}
                  onDragEnd={() => setDragging(null)}
                  className="rounded-md border border-white/[0.06] bg-[#1a1b1e] p-3 text-[13px] hover:border-white/[0.12]"
                >
                  <div className="mb-1.5 flex items-center gap-2 text-[12px] text-zinc-500">
                    {issue.id}
                    {issue.lease_expires_at && <LeaseTimer expiresAt={issue.lease_expires_at} />}
                    <span className="ml-auto">
                      {issue.assignee && <Avatar member={issue.assignee} size={16} />}
                    </span>
                  </div>
                  <div className="mb-2 leading-snug">{issue.title}</div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <PriorityIcon priority={issue.priority} />
                    {issue.capabilities.map((c) => (
                      <span
                        key={c}
                        className="rounded-full border border-white/[0.08] px-1.5 text-[11px] text-zinc-400"
                      >
                        {c}
                      </span>
                    ))}
                  </div>
                </Link>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
