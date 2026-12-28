"use client";

import type { Member } from "@baton/core";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { api, useLiveConnection } from "@/lib/api";
import { useHotkeys } from "@/lib/hotkeys";
import { type Command, CommandMenu } from "./command-menu";
import { Avatar } from "./icons";
import { NewIssueDialog } from "./new-issue";

type Toast = { id: number; message: string; tone: "info" | "error" };

type Shell = {
  me: Member;
  team: string;
  toast: (message: string, tone?: Toast["tone"]) => void;
  openNewIssue: () => void;
  pageCommands: { current: () => Command[] };
};

const ShellContext = createContext<Shell | null>(null);

export function useShell() {
  const shell = useContext(ShellContext);
  if (!shell) throw new Error("useShell must be used inside <AppShell>");
  return shell;
}

/** Adds commands to ⌘K while the calling component is mounted. Always reads the latest closures. */
export function usePageCommands(commands: Command[]) {
  const { pageCommands } = useShell();
  const latest = useRef(commands);
  latest.current = commands;
  useEffect(() => {
    const get = () => latest.current;
    pageCommands.current = get;
    return () => {
      if (pageCommands.current === get) pageCommands.current = () => [];
    };
  }, [pageCommands]);
}

const TEAM = "ENG";

export function AppShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [me, setMe] = useState<Member | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [newIssueOpen, setNewIssueOpen] = useState(false);
  const pageCommands = useRef<() => Command[]>(() => []);
  const live = useLiveConnection();

  useEffect(() => {
    api<Member>("/v1/me").then(setMe, () => router.replace("/login"));
  }, [router]);

  const toast = useCallback((message: string, tone: Toast["tone"] = "info") => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, message, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4000);
  }, []);

  const signOut = useCallback(async () => {
    await api("/v1/session", { method: "DELETE" });
    router.replace("/login");
  }, [router]);

  const globalCommands = useMemo<Command[]>(
    () => [
      {
        id: "new-issue",
        group: "Issues",
        label: "Create new issue",
        shortcut: "C",
        run: () => setNewIssueOpen(true),
      },
      {
        id: "go-issues",
        group: "Navigation",
        label: "Go to issues",
        shortcut: "G I",
        run: () => router.push("/"),
      },
      {
        id: "go-board",
        group: "Navigation",
        label: "Go to board",
        shortcut: "G B",
        run: () => router.push("/?view=board"),
      },
      {
        id: "go-inbox",
        group: "Navigation",
        label: "Go to inbox",
        shortcut: "G N",
        run: () => router.push("/inbox"),
      },
      {
        id: "go-agents",
        group: "Navigation",
        label: "Go to agents",
        shortcut: "G A",
        run: () => router.push("/settings/agents"),
      },
      {
        id: "go-members",
        group: "Navigation",
        label: "Go to members",
        run: () => router.push("/settings/members"),
      },
      { id: "sign-out", group: "Account", label: "Sign out", run: signOut },
    ],
    [router, signOut],
  );

  useHotkeys(
    {
      "mod+k": () => setPaletteOpen((o) => !o),
      c: () => setNewIssueOpen(true),
      "g i": () => router.push("/"),
      "g b": () => router.push("/?view=board"),
      "g n": () => router.push("/inbox"),
      "g a": () => router.push("/settings/agents"),
    },
    !newIssueOpen,
  );

  const shell = useMemo<Shell | null>(
    () =>
      me
        ? { me, team: TEAM, toast, openNewIssue: () => setNewIssueOpen(true), pageCommands }
        : null,
    [me, toast],
  );

  if (!shell || !me) {
    return (
      <div className="flex h-screen items-center justify-center text-[13px] text-zinc-500">
        Loading…
      </div>
    );
  }

  const nav = [
    { href: "/", label: "Issues", active: pathname === "/" || pathname.startsWith("/issues") },
    { href: "/inbox", label: "Inbox", active: pathname.startsWith("/inbox") },
    { href: "/settings/agents", label: "Agents", active: pathname.startsWith("/settings/agents") },
    {
      href: "/settings/members",
      label: "Members",
      active: pathname.startsWith("/settings/members"),
    },
  ];

  return (
    <ShellContext.Provider value={shell}>
      <div className="flex h-screen overflow-hidden">
        <aside className="flex w-56 shrink-0 flex-col border-r border-white/[0.06] bg-[#0b0b0c] px-2 py-3">
          <div className="mb-4 flex items-center gap-2 px-2">
            <span className="flex h-5 w-5 items-center justify-center rounded bg-indigo-500 text-[11px] font-bold">
              B
            </span>
            <span className="text-[13px] font-semibold">Baton</span>
            <span
              title={live ? "Live updates connected" : "Reconnecting…"}
              className={`ml-auto h-1.5 w-1.5 rounded-full ${live ? "bg-emerald-400" : "bg-zinc-600"}`}
            />
          </div>
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            className="mb-1 flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] text-zinc-400 hover:bg-white/[0.04]"
          >
            Search…
            <kbd className="ml-auto text-[11px] text-zinc-500">⌘K</kbd>
          </button>
          <button
            type="button"
            onClick={() => setNewIssueOpen(true)}
            className="mb-3 flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] text-zinc-400 hover:bg-white/[0.04]"
          >
            New issue
            <kbd className="ml-auto text-[11px] text-zinc-500">C</kbd>
          </button>
          <div className="mb-1 px-2 text-[11px] font-medium text-zinc-500">Engineering</div>
          {nav.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={`rounded-md px-2 py-1.5 text-[13px] ${
                item.active
                  ? "bg-white/[0.07] text-zinc-100"
                  : "text-zinc-400 hover:bg-white/[0.04]"
              }`}
            >
              {item.label}
            </Link>
          ))}
          <div className="mt-auto flex items-center gap-2 px-2 text-[13px] text-zinc-400">
            <Avatar member={me} />
            <span className="truncate">{me.name}</span>
            <button
              type="button"
              onClick={signOut}
              className="ml-auto text-[12px] text-zinc-500 hover:text-zinc-300"
            >
              Sign out
            </button>
          </div>
        </aside>
        <main className="min-w-0 flex-1 overflow-hidden">{children}</main>
      </div>
      <CommandMenu
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        commands={paletteOpen ? [...pageCommands.current(), ...globalCommands] : []}
      />
      {newIssueOpen && <NewIssueDialog team={TEAM} onClose={() => setNewIssueOpen(false)} />}
      <div className="pointer-events-none fixed right-4 bottom-4 flex flex-col gap-2">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`rounded-lg border px-3 py-2 text-[13px] shadow-xl ${
              t.tone === "error"
                ? "border-red-500/30 bg-red-950/90 text-red-200"
                : "border-white/10 bg-zinc-900/95 text-zinc-200"
            }`}
          >
            {t.message}
          </div>
        ))}
      </div>
    </ShellContext.Provider>
  );
}
