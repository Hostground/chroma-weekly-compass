import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const schema = z.object({
  taskId: z.string().uuid(),
  channel: z.enum(["email", "push", "both"]),
});

export type ReminderOutcome = {
  emailOk: boolean;
  pushOk: boolean;
  note: string;
};

const GATEWAY_URL = "https://connector-gateway.lovable.dev/firebase_messaging";

function formatDate(value: string, timezone: string) {
  return new Intl.DateTimeFormat("nl-NL", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: timezone,
  }).format(new Date(value));
}

function formatTime(value: string, timezone: string) {
  return new Intl.DateTimeFormat("nl-NL", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: timezone,
  }).format(new Date(value));
}

export const sendTaskReminder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => schema.parse(data))
  .handler(async ({ data, context }): Promise<ReminderOutcome> => {
    const { data: roles, error: roleError } = await context.supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId);
    if (roleError) throw new Error("Kon rollen niet controleren.");
    const isPlanner = (roles ?? []).some((r) => r.role === "admin" || r.role === "planner");
    if (!isPlanner) throw new Error("Alleen een planner of beheerder kan een herinnering sturen.");

    const { data: task, error: taskError } = await context.supabase
      .from("tasks")
      .select("id, title, description, starts_at, address, assignee_id, confirmed_at")
      .eq("id", data.taskId)
      .maybeSingle();
    if (taskError) throw new Error("Kon de taak niet ophalen.");
    if (!task) throw new Error("Deze taak bestaat niet.");
    if (!task.assignee_id) throw new Error("Aan deze taak is nog geen medewerker toegewezen.");
    if (task.confirmed_at) throw new Error("Deze taak is al bevestigd.");

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: profile } = await supabaseAdmin
      .from("profiles")
      .select("id, full_name, email")
      .eq("id", task.assignee_id)
      .maybeSingle();

    const { data: settings } = await supabaseAdmin
      .from("app_settings")
      .select("company_name, timezone")
      .maybeSingle();
    const companyName = settings?.company_name ?? "Werkplanning";
    const timezone = settings?.timezone ?? "Europe/Brussels";

    const dateLabel = formatDate(task.starts_at, timezone);
    const timeLabel = formatTime(task.starts_at, timezone);
    const link = `${process.env['PUBLIC_APP_URL'] ?? ""}/taak/${task.id}`;

    const notes: string[] = [];
    let emailOk = false;
    let pushOk = false;

    if (data.channel === "email" || data.channel === "both") {
      const result = await sendReminderEmail({
        to: profile?.email ?? null,
        name: profile?.full_name ?? "",
        companyName,
        title: task.title,
        dateLabel,
        timeLabel,
        address: task.address,
        link,
      });
      emailOk = result.ok;
      if (!result.ok) notes.push(result.note);
    }

    if (data.channel === "push" || data.channel === "both") {
      const result = await sendReminderPush({
        userId: task.assignee_id,
        title: `Bevestig: ${task.title}`,
        body: `${dateLabel} om ${timeLabel}${task.address ? ` — ${task.address}` : ""}`,
        path: `/taak/${task.id}`,
      });
      pushOk = result.ok;
      if (!result.ok) notes.push(result.note);
    }

    const note = notes.join(" ");

    await supabaseAdmin.from("task_reminders").insert({
      task_id: task.id,
      recipient_id: task.assignee_id,
      channel: data.channel,
      sent_by: context.userId,
      email_ok: emailOk,
      push_ok: pushOk,
      note: note || null,
    });

    return { emailOk, pushOk, note };
  });

async function sendReminderEmail(input: {
  to: string | null;
  name: string;
  companyName: string;
  title: string;
  dateLabel: string;
  timeLabel: string;
  address: string | null;
  link: string;
}): Promise<{ ok: boolean; note: string }> {
  if (!input.to) return { ok: false, note: "De medewerker heeft geen e-mailadres." };
  try {
    const specifier = "@/lib/email-templates/send-email";
    const mod = (await import(/* @vite-ignore */ specifier).catch(() => null)) as {
      sendTemplateEmail: (
        template: string,
        to: string,
        options: { templateData: Record<string, string> },
      ) => Promise<{ sent: boolean; reason?: string }>;
    } | null;
    if (!mod) {
      return { ok: false, note: "E-mail is nog niet ingesteld: stel eerst een afzenderdomein in." };
    }
    const result = await mod.sendTemplateEmail("task-reminder", input.to, {
      templateData: {
        name: input.name,
        companyName: input.companyName,
        title: input.title,
        dateLabel: input.dateLabel,
        timeLabel: input.timeLabel,
        address: input.address ?? "",
        link: input.link,
      },
    });
    if (!result.sent) {
      return {
        ok: false,
        note: "De medewerker ontvangt geen e-mail meer (uitgeschreven of eerder onbestelbaar).",
      };
    }
    return { ok: true, note: "" };
  } catch (error) {
    console.error("Reminder email failed", error);
    return { ok: false, note: "Versturen van de e-mail is mislukt." };
  }
}

async function sendReminderPush(input: {
  userId: string;
  title: string;
  body: string;
  path: string;
}): Promise<{ ok: boolean; note: string }> {
  const lovableKey = process.env['LOVABLE_API_KEY'];
  const connectionKey = process.env['FIREBASE_MESSAGING_API_KEY'];
  if (!lovableKey || !connectionKey) {
    return { ok: false, note: "De meldingsdienst is nog niet gekoppeld." };
  }

  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: subs } = await supabaseAdmin
    .from("push_subscriptions")
    .select("token")
    .eq("user_id", input.userId);

  const tokens = (subs ?? []).map((s) => s.token);
  if (tokens.length === 0) {
    return { ok: false, note: "De medewerker heeft meldingen nog niet aangezet." };
  }

  let delivered = 0;
  for (const token of tokens) {
    const response = await fetch(`${GATEWAY_URL}/v1/projects/_/messages:send`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${lovableKey}`,
        "X-Connection-Api-Key": connectionKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        message: {
          token,
          notification: { title: input.title, body: input.body },
          data: { path: input.path },
        },
      }),
    });
    if (response.ok) {
      delivered += 1;
      continue;
    }
    const errorBody = await response.text();
    console.error(`FCM send failed [${response.status}]: ${errorBody}`);
    if (response.status === 404 || response.status === 400) {
      await supabaseAdmin.from("push_subscriptions").delete().eq("token", token);
    }
  }

  if (delivered === 0) return { ok: false, note: "De pushmelding kon niet bezorgd worden." };
  return { ok: true, note: "" };
}
