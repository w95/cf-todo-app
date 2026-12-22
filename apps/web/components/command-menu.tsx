"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";

export type Command = {
  id: string;
  label: string;
  group: string;
  shortcut?: string;
  icon?: ReactNode;
  run: () => void;
};

function matches(label: string, query: string) {
  let i = 0;
  const text = label.toLowerCase();
  for (const ch of query.toLowerCase()) {
    i = text.indexOf(ch, i);
    if (i === -1) return false;
    i++;
  }
  return true;
}

export function CommandMenu({
  open,
  onClose,
  commands,
}: {
  open: boolean;
  onClose: () => void;
  commands: Command[];
}) {
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setQuery("");
      setIndex(0);
    }
  }, [open]);

  const visible = commands.filter((c) => matches(`${c.group} ${c.label}`, query));
  const selected = Math.min(index, visible.length - 1);

  useEffect(() => {
    listRef.current
      ?.querySelector(`[data-index="${selected}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  if (!open) return null;

  const run = (c: Command | undefined) => {
    if (!c) return;
    onClose();
    c.run();
  };

  let lastGroup = "";
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: backdrop click closes the dialog.
    // biome-ignore lint/a11y/useKeyWithClickEvents: Escape is handled on the input.
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 pt-[15vh]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command menu"
        className="w-[560px] overflow-hidden rounded-xl border border-white/10 bg-[#1b1c1f] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <input
          // biome-ignore lint/a11y/noAutofocus: the menu exists to be typed into.
          autoFocus
          value={query}
          placeholder="Type a command or search…"
          className="w-full border-b border-white/[0.06] bg-transparent px-4 py-3.5 text-[14px] outline-none placeholder:text-zinc-500"
          onChange={(e) => {
            setQuery(e.target.value);
            setIndex(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") onClose();
            else if (e.key === "ArrowDown" || (e.ctrlKey && e.key === "n")) {
              e.preventDefault();
              setIndex((i) => Math.min(i + 1, visible.length - 1));
            } else if (e.key === "ArrowUp" || (e.ctrlKey && e.key === "p")) {
              e.preventDefault();
              setIndex((i) => Math.max(i - 1, 0));
            } else if (e.key === "Enter") {
              e.preventDefault();
              run(visible[selected]);
            }
          }}
        />
        <div ref={listRef} className="max-h-[360px] overflow-y-auto p-1.5">
          {visible.length === 0 && (
            <div className="px-3 py-6 text-center text-[13px] text-zinc-500">No results</div>
          )}
          {visible.map((c, i) => {
            const header = c.group !== lastGroup ? c.group : null;
            lastGroup = c.group;
            return (
              <div key={c.id}>
                {header && (
                  <div className="px-2.5 pt-2 pb-1 text-[11px] font-medium text-zinc-500">
                    {header}
                  </div>
                )}
                <button
                  type="button"
                  data-index={i}
                  onMouseMove={() => setIndex(i)}
                  onClick={() => run(c)}
                  className={`flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-[13px] ${
                    i === selected ? "bg-white/[0.07] text-zinc-100" : "text-zinc-300"
                  }`}
                >
                  {c.icon}
                  <span className="truncate">{c.label}</span>
                  {c.shortcut && (
                    <kbd className="ml-auto text-[11px] text-zinc-500">{c.shortcut}</kbd>
                  )}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
