"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, Suspense, useState } from "react";
import { ApiError, api } from "@/lib/api";

function AcceptForm() {
  const router = useRouter();
  const token = useSearchParams().get("token") ?? "";
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    try {
      await api("/v1/invites/accept", { method: "POST", body: { token, name, password } });
      router.replace("/");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not reach the API");
    }
  }

  const input =
    "w-full rounded-md border border-white/10 bg-white/[0.03] px-3 py-2 text-[14px] outline-none focus:border-indigo-400";
  return (
    <form onSubmit={submit} className="w-[340px] space-y-3">
      <div className="mb-6 flex flex-col items-center gap-3">
        <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-indigo-500 text-lg font-bold">
          B
        </span>
        <h1 className="text-[18px] font-medium">Join Baton</h1>
      </div>
      {!token && <p className="text-[13px] text-red-400">This invite link is missing its token.</p>}
      <input
        aria-label="Name"
        placeholder="Your name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        className={input}
      />
      <input
        aria-label="Password"
        type="password"
        placeholder="Password (at least 8 characters)"
        minLength={8}
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        className={input}
      />
      {error && <p className="text-[13px] text-red-400">{error}</p>}
      <button
        type="submit"
        disabled={!token || !name.trim() || password.length < 8}
        className="w-full rounded-md bg-indigo-500 py-2 text-[14px] font-medium text-white disabled:opacity-50"
      >
        Accept invite
      </button>
    </form>
  );
}

export default function AcceptPage() {
  return (
    <div className="flex h-screen items-center justify-center">
      <Suspense>
        <AcceptForm />
      </Suspense>
    </div>
  );
}
