// Pure planning rules shared by the screens and the tests.

export const DEFAULT_SERVER = "https://planner.nl.hostground.org";

export type Assignee = { id: string; name: string; confirmed: boolean };

export type Task = {
  id: string;
  title: string;
  description: string | null;
  starts_at: string;
  ends_at: string | null;
  all_day: boolean;
  status: "planned" | "in_progress" | "done";
  address: string | null;
  assignee_ids: string[];
  assignees: Assignee[];
  creator_name: string;
  confirmed_at: string | null;
  requires_confirmation: boolean;
  is_priority: boolean;
  unread_messages?: number;
};

export type Role = "admin" | "planner" | "staff";

/** Cleans what people type as the server address; null when it cannot be a safe (https) address. */
export function normalizeServerUrl(input: string): string | null {
  let v = input.trim();
  if (!v) return null;
  if (/^http:\/\//i.test(v)) return null;
  if (!/^https:\/\//i.test(v)) v = "https://" + v;
  v = v.replace(/[?#].*$/, "").replace(/\/index\.php$/i, "").replace(/\/+$/, "");
  const host = v.slice(8).split("/")[0];
  if (!/^[a-z0-9.-]+(:\d+)?$/i.test(host) || !host.includes(".")) return null;
  return "https://" + v.slice(8);
}

const pad = (n: number) => String(n).padStart(2, "0");

export function dateKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function addDays(key: string, n: number): string {
  const [y, m, d] = key.split("-").map(Number);
  return dateKey(new Date(y, m - 1, d + n));
}

/** The server reads this as its own local time. */
export function stamp(key: string): string {
  return `${key} 00:00:00`;
}

/** Day and time are read straight from the server's ISO text, so the phone's time zone never shifts a task. */
export function taskDay(t: Pick<Task, "starts_at">): string {
  return t.starts_at.slice(0, 10);
}

export function taskTimes(t: Pick<Task, "starts_at" | "ends_at" | "all_day">): { start: string; end: string } | null {
  if (t.all_day) return null;
  const start = t.starts_at.slice(11, 16);
  const end = t.ends_at ? t.ends_at.slice(11, 16) : "";
  return { start, end: end && end !== start ? end : "" };
}

const DAYS = ["zo", "ma", "di", "wo", "do", "vr", "za"];
const DAYS_LONG = ["zondag", "maandag", "dinsdag", "woensdag", "donderdag", "vrijdag", "zaterdag"];
const MONTHS = ["jan", "feb", "mrt", "apr", "mei", "jun", "jul", "aug", "sep", "okt", "nov", "dec"];
const MONTHS_LONG = ["januari", "februari", "maart", "april", "mei", "juni", "juli", "augustus", "september", "oktober", "november", "december"];

function parts(key: string) {
  const [y, m, d] = key.split("-").map(Number);
  return { y, m, d, wd: new Date(y, m - 1, d).getDay() };
}

export function shortDate(key: string): string {
  const p = parts(key);
  return `${DAYS[p.wd]} ${p.d} ${MONTHS[p.m - 1]}`;
}

export function longDate(key: string): string {
  const p = parts(key);
  return `${DAYS_LONG[p.wd]} ${p.d} ${MONTHS_LONG[p.m - 1]}`;
}

export function dayTitle(key: string, today: string): string {
  if (key === today) return "Vandaag";
  if (key === addDays(today, 1)) return "Morgen";
  return shortDate(key);
}

/** Whether this person still has to confirm the task themselves. */
export function needsMyConfirmation(t: Task, userId: string): boolean {
  if (!t.requires_confirmation || t.confirmed_at !== null || t.status === "done") return false;
  const me = t.assignees.find((a) => a.id === userId);
  return !!me && !me.confirmed;
}

/** Staff confirm a task before they can finish it; planners and admins can always finish. */
export function canFinish(t: Task, userId: string, role: Role): boolean {
  if (role !== "staff") return true;
  return !needsMyConfirmation(t, userId);
}

export function isMine(t: Task, userId: string): boolean {
  return t.assignee_ids.includes(userId);
}

export type Section = { key: string; title: string; overdue: boolean; data: Task[] };

/** Today first (also when empty), then what is overdue and not done, then the coming days. */
export function buildSections(tasks: Task[], today: string): Section[] {
  const sorted = [...tasks].sort((a, b) => (a.starts_at < b.starts_at ? -1 : a.starts_at > b.starts_at ? 1 : 0));
  const overdue: Task[] = [];
  const byDay = new Map<string, Task[]>();
  for (const t of sorted) {
    const day = taskDay(t);
    if (day < today) {
      if (t.status !== "done") overdue.push(t);
      continue;
    }
    byDay.set(day, [...(byDay.get(day) ?? []), t]);
  }
  const out: Section[] = [{ key: today, title: "Vandaag", overdue: false, data: byDay.get(today) ?? [] }];
  if (overdue.length) out.push({ key: "overdue", title: "Achterstallig", overdue: true, data: overdue });
  for (const key of [...byDay.keys()].sort()) {
    if (key !== today) out.push({ key, title: dayTitle(key, today), overdue: false, data: byDay.get(key) ?? [] });
  }
  return out;
}
