"use client";

import { useEffect, useRef } from "react";

export type Hotkeys = Record<string, (e: KeyboardEvent) => void>;

function isTyping(target: EventTarget | null) {
  const el = target as HTMLElement | null;
  return !!el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));
}

/**
 * Binds keys like "j", "mod+k", "shift+?" or two-key sequences like "g i".
 * Plain keys are ignored while the user types in a field; "mod+" keys always fire.
 */
export function useHotkeys(keys: Hotkeys, enabled = true) {
  const ref = useRef(keys);
  ref.current = keys;
  useEffect(() => {
    if (!enabled) return;
    let prefix = "";
    let prefixAt = 0;
    const onKey = (e: KeyboardEvent) => {
      // A modal dialog owns the keyboard; the page underneath must not react.
      if (document.querySelector('[aria-modal="true"]')) return;
      const mod = e.metaKey || e.ctrlKey;
      if (!mod && (e.altKey || isTyping(e.target))) return;
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      const name = mod ? `mod+${key}` : key;
      const sequence = prefix && Date.now() - prefixAt < 1000 ? `${prefix} ${name}` : null;
      const handler = (sequence && ref.current[sequence]) || ref.current[name];
      if (handler) {
        e.preventDefault();
        prefix = "";
        handler(e);
        return;
      }
      if (!mod && Object.keys(ref.current).some((k) => k.startsWith(`${name} `))) {
        prefix = name;
        prefixAt = Date.now();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled]);
}
