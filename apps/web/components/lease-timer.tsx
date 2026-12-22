"use client";

import { useEffect, useState } from "react";

/** Counts down to lease expiry. Turns amber in the last minute, when a missed heartbeat matters. */
export function LeaseTimer({ expiresAt }: { expiresAt: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const left = Math.max(0, Math.round((new Date(expiresAt).getTime() - now) / 1000));
  const label =
    left === 0 ? "expiring" : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
  return (
    <span
      title={`Lease expires at ${new Date(expiresAt).toLocaleTimeString()}`}
      className={`font-mono text-[11px] tabular-nums ${left < 60 ? "text-amber-400" : "text-zinc-500"}`}
    >
      ⏱ {label}
    </span>
  );
}
