import { supabase } from "@/integrations/supabase/client";

export type TaskStatus = "planned" | "in_progress" | "done";

export type Task = {
  id: string;
  title: string;
  description: string;
  starts_at: string;
  ends_at: string;
  status: TaskStatus;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  remember_for_reuse: boolean;
  assignee_id: string | null;
  created_by: string | null;
  confirmed_at: string | null;
  confirmed_by: string | null;
};

export type Profile = { id: string; full_name: string; email: string | null; phone: string | null };

export const statusLabel: Record<TaskStatus, string> = {
  planned: "Gepland",
  in_progress: "Bezig",
  done: "Afgerond",
};

export const statusStyle: Record<TaskStatus, string> = {
  planned: "bg-secondary text-secondary-foreground",
  in_progress: "bg-amber-100 text-amber-900",
  done: "bg-primary text-primary-foreground",
};

export async function fetchTasks(range?: { from: Date; to: Date }) {
  let query = supabase.from("tasks").select("*").order("starts_at", { ascending: true });
  if (range) {
    query = query.gte("starts_at", range.from.toISOString()).lte("starts_at", range.to.toISOString());
  }
  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as Task[];
}

export async function fetchTask(id: string) {
  const { data, error } = await supabase.from("tasks").select("*").eq("id", id).maybeSingle();
  if (error) throw error;
  return data as Task | null;
}

export type TaskTemplate = { title: string; description: string };

export async function fetchTaskTemplates(limit = 50) {
  const { data, error } = await supabase
    .from("tasks")
    .select("title, description")
    .eq("remember_for_reuse", true)
    .order("created_at", { ascending: false })
    .limit(300);
  if (error) throw error;
  const seen = new Set<string>();
  const templates: TaskTemplate[] = [];
  for (const row of data ?? []) {
    const key = row.title.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    templates.push({ title: row.title, description: row.description });
    if (templates.length >= limit) break;
  }
  return templates;
}

export async function fetchProfiles() {
  const { data, error } = await supabase
    .from("profiles")
    .select("id, full_name, email, phone")
    .order("full_name");
  if (error) throw error;
  return (data ?? []) as Profile[];
}

export function formatDayLabel(date: Date) {
  return new Intl.DateTimeFormat("nl-NL", { weekday: "long", day: "numeric", month: "long" }).format(
    date,
  );
}

export function formatTime(value: string) {
  return new Intl.DateTimeFormat("nl-NL", { hour: "2-digit", minute: "2-digit" }).format(
    new Date(value),
  );
}

export function toLocalInputValue(value: string | Date) {
  const d = typeof value === "string" ? new Date(value) : value;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(
    d.getMinutes(),
  )}`;
}

export function startOfWeek(date: Date) {
  const d = new Date(date);
  const day = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - day);
  d.setHours(0, 0, 0, 0);
  return d;
}

export function toCsv(rows: Record<string, unknown>[]) {
  if (rows.length === 0) return "";
  const headers = Object.keys(rows[0]!);
  const escape = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  return [
    headers.join(";"),
    ...rows.map((row) => headers.map((h) => escape(row[h])).join(";")),
  ].join("\n");
}

export function downloadCsv(filename: string, csv: string) {
  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export type TaskReminder = {
  id: string;
  task_id: string;
  channel: string;
  email_ok: boolean;
  push_ok: boolean;
  note: string | null;
  created_at: string;
};

export async function fetchLastReminder(taskId: string): Promise<TaskReminder | null> {
  const { data, error } = await supabase
    .from("task_reminders")
    .select("id, task_id, channel, email_ok, push_ok, note, created_at")
    .eq("task_id", taskId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) return null;
  return (data as TaskReminder | null) ?? null;
}
