import { describe, expect, test } from "bun:test";

import { buildSections, canFinish, needsMyConfirmation, normalizeServerUrl, taskTimes, type Task } from "./planning";

const task = (over: Partial<Task>): Task => ({
  id: "t", title: "Taak", description: null, starts_at: "2026-12-19T08:00:00+01:00", ends_at: "2026-12-19T12:00:00+01:00",
  all_day: false, status: "planned", address: null, assignee_ids: ["u1"], assignees: [{ id: "u1", name: "Vincent", confirmed: false }],
  creator_name: "Jan", confirmed_at: null, requires_confirmation: true, is_priority: false, ...over,
});

describe("server address", () => {
  test("a bare host becomes an https address", () => {
    expect(normalizeServerUrl(" planner.nl.hostground.org/ ")).toBe("https://planner.nl.hostground.org");
  });
  test("page links are reduced to the installation address", () => {
    expect(normalizeServerUrl("https://planner.nl.hostground.org/index.php?page=planning")).toBe("https://planner.nl.hostground.org");
  });
  test("an unencrypted address is refused", () => {
    expect(normalizeServerUrl("http://planner.nl.hostground.org")).toBeNull();
    expect(normalizeServerUrl("planner")).toBeNull();
  });
});

describe("confirm before finishing", () => {
  test("staff cannot finish a task they have not confirmed", () => {
    expect(needsMyConfirmation(task({}), "u1")).toBe(true);
    expect(canFinish(task({}), "u1", "staff")).toBe(false);
  });
  test("after confirming, staff can finish", () => {
    const t = task({ assignees: [{ id: "u1", name: "Vincent", confirmed: true }] });
    expect(canFinish(t, "u1", "staff")).toBe(true);
  });
  test("tasks that ask no confirmation can be finished at once", () => {
    expect(canFinish(task({ requires_confirmation: false }), "u1", "staff")).toBe(true);
  });
  test("planners can always finish", () => {
    expect(canFinish(task({}), "p1", "planner")).toBe(true);
  });
});

describe("planning list", () => {
  const today = "2026-12-19";
  test("today leads even when empty, overdue open tasks follow, finished past tasks are left out", () => {
    const s = buildSections([
      task({ id: "old-open", starts_at: "2026-12-17T08:00:00+01:00" }),
      task({ id: "old-done", starts_at: "2026-12-16T08:00:00+01:00", status: "done" }),
      task({ id: "tomorrow", starts_at: "2026-12-20T09:00:00+01:00" }),
    ], today);
    expect(s.map((x) => x.title)).toEqual(["Vandaag", "Achterstallig", "Morgen"]);
    expect(s[0].data).toEqual([]);
    expect(s[1].data.map((t) => t.id)).toEqual(["old-open"]);
  });
  test("tasks without a time show no hours", () => {
    expect(taskTimes(task({ all_day: true }))).toBeNull();
    expect(taskTimes(task({}))).toEqual({ start: "08:00", end: "12:00" });
  });
});
