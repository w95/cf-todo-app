"use client";

import type { LiveEvent } from "@baton/core";
import { useCallback, useEffect, useRef, useState } from "react";

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export async function api<T>(
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    method: init.method ?? "GET",
    credentials: "include",
    headers: init.body === undefined ? {} : { "Content-Type": "application/json" },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  if (res.status === 204) return undefined as T;
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401 && path !== "/v1/session") window.location.assign("/login");
    throw new ApiError(
      res.status,
      json?.error?.code ?? "error",
      json?.error?.message ?? res.statusText,
    );
  }
  return json as T;
}

const LIVE_EVENT = "baton:live";
const RESYNC: LiveEvent = { type: "resync", issue_id: null };

/** One WebSocket per tab. Each server event is re-dispatched on `window` for hooks to hear. */
export function useLiveConnection() {
  const [connected, setConnected] = useState(false);
  useEffect(() => {
    let socket: WebSocket | null = null;
    let retry = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    const open = () => {
      socket = new WebSocket(`${API_URL.replace(/^http/, "ws")}/v1/live`);
      socket.onopen = () => {
        // Events sent while we were disconnected are lost, so a reconnect refreshes everything.
        if (retry > 0) window.dispatchEvent(new CustomEvent(LIVE_EVENT, { detail: RESYNC }));
        retry = 0;
        setConnected(true);
      };
      socket.onmessage = (msg) => {
        window.dispatchEvent(new CustomEvent(LIVE_EVENT, { detail: JSON.parse(msg.data) }));
      };
      socket.onclose = (e) => {
        setConnected(false);
        // 4401 means signed out; retrying cannot help.
        if (!stopped && e.code !== 4401)
          timer = setTimeout(open, Math.min(10_000, 500 * 2 ** retry++));
      };
    };
    open();
    return () => {
      stopped = true;
      clearTimeout(timer);
      socket?.close();
    };
  }, []);
  return connected;
}

/**
 * Loads `path` and reloads it when a live event passes `filter`. `setData` lets callers apply
 * optimistic updates; the next load replaces them with the server's truth.
 */
export function useResource<T>(
  path: string | null,
  filter: (e: LiveEvent) => boolean = () => true,
) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const filterRef = useRef(filter);
  filterRef.current = filter;

  const reload = useCallback(async () => {
    if (!path) return;
    try {
      setData(await api<T>(path));
      setError(null);
    } catch (err) {
      // A network failure keeps the last data on screen; the live socket resyncs once it is back.
      if (err instanceof ApiError) setError(err);
    }
  }, [path]);

  useEffect(() => {
    void reload();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onLive = (e: Event) => {
      if (!filterRef.current((e as CustomEvent<LiveEvent>).detail)) return;
      clearTimeout(timer);
      timer = setTimeout(() => void reload(), 100);
    };
    window.addEventListener(LIVE_EVENT, onLive);
    return () => {
      clearTimeout(timer);
      window.removeEventListener(LIVE_EVENT, onLive);
    };
  }, [reload]);

  return { data, setData, error, reload };
}
