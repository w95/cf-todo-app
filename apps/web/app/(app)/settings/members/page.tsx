"use client";

import type { HumanMember, Invite, NewInviteResult } from "@baton/core";
import { type FormEvent, useState } from "react";
import { Avatar } from "@/components/icons";
import { useShell } from "@/components/shell";
import { ApiError, api, useResource } from "@/lib/api";
import { timeAgo } from "@/lib/format";

export default function MembersPage() {
  const { toast } = useShell();
  const { data: members, reload: reloadMembers } = useResource<HumanMember[]>(
    "/v1/members",
    () => false,
  );
  const { data: invites, reload: reloadInvites } = useResource<Invite[]>(
    "/v1/invites",
    () => false,
  );
  const [email, setEmail] = useState("");
  const [revealed, setRevealed] = useState<{ email: string; link: string } | null>(null);

  async function run(fn: () => Promise<void>) {
    try {
      await fn();
      await Promise.all([reloadMembers(), reloadInvites()]);
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Something went wrong", "error");
    }
  }

  const create = (e: FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    void run(async () => {
      const invite = await api<NewInviteResult>("/v1/invites", {
        method: "POST",
        body: { email },
      });
      const link = `${window.location.origin}/accept?token=${encodeURIComponent(invite.token)}`;
      setRevealed({ email: invite.email, link });
      setEmail("");
    });
  };

  const revoke = (invite: Invite) =>
    run(async () => {
      await api(`/v1/invites/${invite.id}`, { method: "DELETE" });
      if (revealed?.email === invite.email) setRevealed(null);
      toast(`Revoked invite for ${invite.email}`);
    });

  const input =
    "rounded-md border border-white/10 bg-white/[0.03] px-3 py-1.5 text-[13px] outline-none placeholder:text-zinc-600 focus:border-indigo-400";
  return (
    <div className="h-full overflow-y-auto">
      <header className="flex h-12 items-center border-b border-white/[0.06] px-5 text-[13px] font-medium">
        Members
      </header>
      <div className="mx-auto max-w-3xl px-8 py-8">
        <p className="mb-6 text-[13px] text-zinc-400">
          Invite a teammate by email. Baton does not send email, so copy the link and share it
          yourself. The link works once and expires after 7 days.
        </p>
        <form onSubmit={create} className="mb-8 flex gap-2">
          <input
            aria-label="Email to invite"
            type="email"
            placeholder="teammate@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={`${input} flex-1`}
          />
          <button
            type="submit"
            className="rounded-md bg-indigo-500 px-3 text-[13px] font-medium text-white"
          >
            Create invite
          </button>
        </form>

        {revealed && (
          <div className="mb-8 rounded-lg border border-emerald-500/30 bg-emerald-500/[0.06] p-4 text-[13px]">
            <div className="mb-2 font-medium text-emerald-300">
              Invite link for {revealed.email}. Copy it now.
            </div>
            <div className="flex gap-2">
              <code className="flex-1 truncate rounded bg-black/40 px-2 py-1.5 font-mono text-[12px]">
                {revealed.link}
              </code>
              <button
                type="button"
                onClick={() =>
                  navigator.clipboard.writeText(revealed.link).then(() => toast("Link copied"))
                }
                className="rounded-md border border-white/10 px-2 text-[12px]"
              >
                Copy
              </button>
            </div>
          </div>
        )}

        <h2 className="mb-2 text-[12px] font-medium uppercase tracking-wide text-zinc-500">
          Pending invites
        </h2>
        <div className="mb-8 divide-y divide-white/[0.05] rounded-lg border border-white/[0.06]">
          {invites?.length === 0 && (
            <div className="p-4 text-[13px] text-zinc-500">No pending invites.</div>
          )}
          {invites?.map((invite) => (
            <div key={invite.id} className="flex items-center gap-3 px-4 py-3 text-[13px]">
              <div className="min-w-0">
                <div className="font-medium">{invite.email}</div>
                <div className="text-[12px] text-zinc-500">
                  Invited by {invite.invited_by.name} · {timeAgo(invite.created_at)}
                </div>
              </div>
              <span className="ml-auto text-[12px] text-amber-400">Pending</span>
              <button
                type="button"
                onClick={() => void revoke(invite)}
                className="rounded-md border border-red-500/30 px-2 py-1 text-[12px] text-red-300 hover:bg-red-500/10"
              >
                Revoke
              </button>
            </div>
          ))}
        </div>

        <h2 className="mb-2 text-[12px] font-medium uppercase tracking-wide text-zinc-500">
          Members
        </h2>
        <div className="divide-y divide-white/[0.05] rounded-lg border border-white/[0.06]">
          {members?.map((member) => (
            <div key={member.id} className="flex items-center gap-3 px-4 py-3 text-[13px]">
              <Avatar member={member} size={22} />
              <div className="min-w-0">
                <div className="font-medium">{member.name}</div>
                <div className="text-[12px] text-zinc-500">
                  {member.email} · joined {timeAgo(member.created_at)}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
