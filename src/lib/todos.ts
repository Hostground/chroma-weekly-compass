import { supabase } from "@/integrations/supabase/client";

export type TodoItem = {
  id: string;
  title: string;
  is_done: boolean;
  completed_at: string | null;
  completed_by: string | null;
  assigned_to: string | null;
  created_by: string | null;
  position: number;
  created_at: string;
};

export async function fetchTodos() {
  const { data, error } = await supabase
    .from("todo_items")
    .select("*")
    .order("is_done", { ascending: true })
    .order("position", { ascending: true })
    .order("created_at", { ascending: true });
  if (error) throw error;
  return (data ?? []) as TodoItem[];
}

export async function addTodos(titles: string[], assignedTo: string | null, userId: string) {
  const rows = titles
    .map((t) => t.trim())
    .filter(Boolean)
    .map((title, index) => ({
      title,
      assigned_to: assignedTo,
      created_by: userId,
      position: Date.now() / 1000 + index,
    }));
  if (rows.length === 0) return;
  const { error } = await supabase.from("todo_items").insert(rows);
  if (error) throw error;
}

export async function setTodoDone(id: string, done: boolean, userId: string) {
  const { error } = await supabase
    .from("todo_items")
    .update({
      is_done: done,
      completed_at: done ? new Date().toISOString() : null,
      completed_by: done ? userId : null,
    })
    .eq("id", id);
  if (error) throw error;
}

export async function deleteTodo(id: string) {
  const { error } = await supabase.from("todo_items").delete().eq("id", id);
  if (error) throw error;
}
