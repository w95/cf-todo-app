"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { ApiError, api } from "@/lib/api";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    try {
      await api("/v1/session", { method: "POST", body: { email, password } });
      router.replace("/");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not reach the API");
    }
  }

  const input =
    "w-full rounded-md border border-white/10 bg-white/[0.03] px-3 py-2 text-[14px] outline-none focus:border-indigo-400";
  return (
    <div className="flex h-screen items-center justify-center">
      <form onSubmit={submit} className="w-[340px] space-y-3">
        <div className="mb-6 flex flex-col items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-indigo-500 text-lg font-bold">
            B
          </span>
          <h1 className="text-[18px] font-medium">Sign in to Baton</h1>
        </div>
        <input
          aria-label="Email"
          type="email"
          placeholder="Email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className={input}
        />
        <input
          aria-label="Password"
          type="password"
          placeholder="Password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className={input}
        />
        {error && <p className="text-[13px] text-red-400">{error}</p>}
        <button
          type="submit"
          className="w-full rounded-md bg-indigo-500 py-2 text-[14px] font-medium text-white"
        >
          Continue
        </button>
        <p className="text-center text-[12px] text-zinc-500">
          Demo: admin@baton.local / baton (after <code>pnpm db:seed</code>)
        </p>
      </form>
    </div>
  );
}
