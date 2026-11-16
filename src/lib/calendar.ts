import type { Task } from "@/lib/tasks";
import { startOfWeek } from "@/lib/tasks";

export type CalendarView = "month" | "week" | "day";

export const viewLabel: Record<CalendarView, string> = {
  month: "Maand",
  week: "Week",
  day: "Dag",
};

export const weekdayShort = ["ma", "di", "wo", "do", "vr", "za", "zo"];

export function startOfDay(date: Date) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

export function addDays(date: Date, days: number) {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

export function startOfMonth(date: Date) {
  const d = new Date(date.getFullYear(), date.getMonth(), 1);
  d.setHours(0, 0, 0, 0);
  return d;
}

export function isSameDay(a: Date, b: Date) {
  return a.toDateString() === b.toDateString();
}

/** Visible range (inclusive from, exclusive to) for the given view and anchor date. */
export function visibleRange(view: CalendarView, anchor: Date) {
  if (view === "day") {
    const from = startOfDay(anchor);
    return { from, to: addDays(from, 1) };
  }
  if (view === "week") {
    const from = startOfWeek(anchor);
    return { from, to: addDays(from, 7) };
  }
  const from = startOfWeek(startOfMonth(anchor));
  return { from, to: addDays(from, 42) };
}

/** Six weeks of seven days, starting on Monday. */
export function monthGrid(anchor: Date) {
  const first = startOfWeek(startOfMonth(anchor));
  const weeks: Date[][] = [];
  for (let w = 0; w < 6; w++) {
    weeks.push(Array.from({ length: 7 }, (_, d) => addDays(first, w * 7 + d)));
  }
  return weeks;
}

export function weekDays(anchor: Date) {
  const first = startOfWeek(anchor);
  return Array.from({ length: 7 }, (_, i) => addDays(first, i));
}

export function groupByDay(tasks: Task[]) {
  const map = new Map<string, Task[]>();
  for (const task of tasks) {
    const key = new Date(task.starts_at).toDateString();
    const list = map.get(key);
    if (list) list.push(task);
    else map.set(key, [task]);
  }
  for (const list of map.values()) {
    list.sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  }
  return map;
}

export function tasksOn(map: Map<string, Task[]>, day: Date) {
  return map.get(day.toDateString()) ?? [];
}

export const HOUR_HEIGHT = 48;

/** Vertical position and height (px) of a task within a day column starting at startHour. */
export function taskGeometry(task: Task, day: Date, startHour = 0, endHour = 24) {
  const dayStart = startOfDay(day).getTime() + startHour * 3_600_000;
  const dayEnd = startOfDay(day).getTime() + endHour * 3_600_000;
  const start = Math.max(new Date(task.starts_at).getTime(), dayStart);
  const end = Math.min(new Date(task.ends_at).getTime(), dayEnd);
  const top = ((start - dayStart) / 3_600_000) * HOUR_HEIGHT;
  const height = Math.max(((end - start) / 3_600_000) * HOUR_HEIGHT, 22);
  return { top, height };
}

/** Date + time derived from a click inside a day column. */
export function slotFromOffset(day: Date, offsetY: number, startHour = 0) {
  const offsetHours = Math.max(0, Math.min(23, startHour + Math.floor(offsetY / HOUR_HEIGHT)));
  const d = startOfDay(day);
  d.setHours(offsetHours, 0, 0, 0);
  return d;
}

/** Default new-task moment for a day click in month view. */
export function defaultSlotForDay(day: Date, hour = 9) {
  const d = startOfDay(day);
  d.setHours(hour, 0, 0, 0);
  return d;
}

/** Hours shown in a day column for the configured working day. */
export function hoursBetween(startHour: number, endHour: number) {
  const from = Math.max(0, Math.min(23, startHour));
  const to = Math.max(from + 1, Math.min(24, endHour));
  return Array.from({ length: to - from }, (_, i) => from + i);
}

export function formatMonthTitle(date: Date) {
  return new Intl.DateTimeFormat("nl-NL", { month: "long", year: "numeric" }).format(date);
}

export function formatRangeTitle(view: CalendarView, anchor: Date) {
  if (view === "month") return formatMonthTitle(anchor);
  if (view === "day") {
    return new Intl.DateTimeFormat("nl-NL", {
      weekday: "long",
      day: "numeric",
      month: "long",
    }).format(anchor);
  }
  const days = weekDays(anchor);
  const fmt = new Intl.DateTimeFormat("nl-NL", { day: "numeric", month: "short" });
  return `${fmt.format(days[0]!)} – ${fmt.format(days[6]!)}`;
}

export const hours = Array.from({ length: 24 }, (_, i) => i);

export function formatHour(hour: number) {
  return `${String(hour).padStart(2, "0")}:00`;
}
