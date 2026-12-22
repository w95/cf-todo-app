import { describe, expect, it } from "vitest";
import { actionBetween, availableActions, transition } from "./index.ts";

describe("issue lifecycle", () => {
  it("follows the agent happy path", () => {
    expect(transition("backlog", "triage", "human")).toEqual({ ok: true, to: "ready" });
    expect(transition("ready", "claim", "agent")).toEqual({ ok: true, to: "in_progress" });
    expect(transition("in_progress", "submit", "agent")).toEqual({ ok: true, to: "in_review" });
    expect(transition("in_review", "accept", "human")).toEqual({ ok: true, to: "done" });
  });

  it("requeues an issue when its lease expires", () => {
    expect(transition("in_progress", "expire", "system")).toEqual({ ok: true, to: "ready" });
  });

  it("never lets an agent accept work", () => {
    expect(transition("in_review", "accept", "agent")).toEqual({
      ok: false,
      reason: "wrong_actor",
    });
  });

  it("does not hand out issues that are not ready", () => {
    expect(transition("backlog", "claim", "agent")).toEqual({ ok: false, reason: "wrong_state" });
  });

  it("lets humans cancel any open issue but not a closed one", () => {
    expect(availableActions("in_progress", "human")).toEqual(["cancel"]);
    expect(availableActions("done", "human")).toEqual([]);
  });
});

describe("actionBetween", () => {
  it("finds the human action for a board drag, or none when only agents may move it", () => {
    expect(actionBetween("in_review", "done", "human")).toBe("accept");
    expect(actionBetween("ready", "in_progress", "human")).toBeUndefined();
  });
});
