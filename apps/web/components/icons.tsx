import type { IssueState, Member, Priority } from "@baton/core";

const STATE_COLORS: Record<IssueState, string> = {
  backlog: "#8a8f98",
  ready: "#e2e2e2",
  in_progress: "#f2c94c",
  needs_human: "#f2994a",
  in_review: "#5e6ad2",
  done: "#4cb782",
  canceled: "#6b6f76",
};

/** Linear-style ring: dashed for backlog, filling up as work advances. */
export function StateIcon({ state, size = 14 }: { state: IssueState; size?: number }) {
  const color = STATE_COLORS[state];
  const fill = {
    backlog: 0,
    ready: 0,
    in_progress: 0.5,
    needs_human: 0.5,
    in_review: 0.75,
    done: 1,
    canceled: 1,
  }[state];
  return (
    <svg width={size} height={size} viewBox="0 0 14 14" aria-hidden="true" className="shrink-0">
      <circle
        cx="7"
        cy="7"
        r="6"
        fill="none"
        stroke={color}
        strokeWidth="1.5"
        strokeDasharray={state === "backlog" ? "1.4 1.6" : undefined}
      />
      {state === "done" && (
        <>
          <circle cx="7" cy="7" r="6" fill={color} />
          <path d="M4.5 7.2l1.7 1.7 3.4-3.6" stroke="#0f1011" strokeWidth="1.5" fill="none" />
        </>
      )}
      {state === "canceled" && (
        <>
          <circle cx="7" cy="7" r="6" fill={color} />
          <path d="M5 5l4 4M9 5l-4 4" stroke="#0f1011" strokeWidth="1.5" />
        </>
      )}
      {fill > 0 && fill < 1 && <path d={arc(fill)} fill={color} transform="translate(7 7)" />}
    </svg>
  );
}

function arc(fraction: number) {
  const r = 3.5;
  const angle = fraction * 2 * Math.PI;
  const x = r * Math.sin(angle);
  const y = -r * Math.cos(angle);
  return `M0 0 L0 ${-r} A${r} ${r} 0 ${fraction > 0.5 ? 1 : 0} 1 ${x} ${y} Z`;
}

export function PriorityIcon({ priority }: { priority: Priority }) {
  if (priority === "urgent") {
    return (
      <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" className="shrink-0">
        <rect x="1" y="1" width="12" height="12" rx="3" fill="#f2994a" />
        <path d="M7 3.5v4.2M7 9.6v.9" stroke="#0f1011" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  }
  if (priority === "none") {
    return (
      <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" className="shrink-0">
        {[2, 6, 10].map((x) => (
          <rect key={x} x={x} y="6.3" width="2" height="1.4" rx="0.5" fill="#6b6f76" />
        ))}
      </svg>
    );
  }
  const level = { high: 3, medium: 2, low: 1 }[priority];
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" className="shrink-0">
      {[0, 1, 2].map((i) => (
        <rect
          key={i}
          x={1.5 + i * 4}
          y={9 - i * 3}
          width="3"
          height={3 + i * 3}
          rx="0.8"
          fill={i < level ? "#d0d6e0" : "#3e3f44"}
        />
      ))}
    </svg>
  );
}

export function Avatar({ member, size = 18 }: { member: Member; size?: number }) {
  const hue = [...member.id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 0);
  return (
    <span
      title={`${member.name} (${member.kind})`}
      className={`inline-flex shrink-0 items-center justify-center font-semibold text-white ${
        member.kind === "agent" ? "rounded-[5px]" : "rounded-full"
      }`}
      style={{ width: size, height: size, fontSize: size * 0.5, background: `hsl(${hue} 45% 42%)` }}
    >
      {member.kind === "agent" ? "⚡" : member.name.slice(0, 1).toUpperCase()}
    </span>
  );
}
