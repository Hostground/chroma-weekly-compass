import { supabase } from "@/integrations/supabase/client";

export type AppNotification = {
  id: string;
  recipient_id: string;
  kind: string;
  title: string;
  body: string;
  actor_name: string;
  task_id: string | null;
  read_at: string | null;
  created_at: string;
};

export async function fetchNotifications(limit = 30) {
  const { data, error } = await supabase
    .from("notifications")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data ?? []) as AppNotification[];
}

export async function markAllRead(userId: string) {
  const { error } = await supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("recipient_id", userId)
    .is("read_at", null);
  if (error) throw error;
}

export async function clearNotifications(userId: string) {
  const { error } = await supabase.from("notifications").delete().eq("recipient_id", userId);
  if (error) throw error;
}
