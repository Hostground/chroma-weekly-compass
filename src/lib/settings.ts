import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type AppSettings = {
  company_name: string;
  logo_url: string | null;
  day_start_hour: number;
  day_end_hour: number;
  default_task_duration_minutes: number;
  notify_on_assign: boolean;
  notify_on_confirm: boolean;
  language: string;
  timezone: string;
  date_format: string;
  sender_name: string;
  sender_email: string | null;
};

export const defaultSettings: AppSettings = {
  company_name: "Werkplanning",
  logo_url: null,
  day_start_hour: 7,
  day_end_hour: 19,
  default_task_duration_minutes: 120,
  notify_on_assign: true,
  notify_on_confirm: false,
  language: "nl",
  timezone: "Europe/Brussels",
  date_format: "dd-MM-yyyy",
  sender_name: "Werkplanning",
  sender_email: null,
};

export async function fetchSettings(): Promise<AppSettings> {
  const { data, error } = await supabase
    .from("app_settings")
    .select(
      "company_name, logo_url, day_start_hour, day_end_hour, default_task_duration_minutes, notify_on_assign, notify_on_confirm, language, timezone, date_format, sender_name",
    )
    .maybeSingle();
  if (error || !data) return defaultSettings;
  return { ...data, sender_email: null } as AppSettings;
}

export type EmailTemplate = {
  key: string;
  category: string;
  display_name: string;
  subject: string;
  body: string;
  enabled: boolean;
};

export async function fetchEmailTemplates(): Promise<EmailTemplate[]> {
  const { data, error } = await supabase
    .from("email_templates")
    .select("key, category, display_name, subject, body, enabled")
    .order("category")
    .order("key");
  if (error) throw error;
  return (data ?? []) as EmailTemplate[];
}

export function useSettings() {
  const query = useQuery({ queryKey: ["app_settings"], queryFn: fetchSettings });
  return { settings: query.data ?? defaultSettings, query };
}
