import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const roleEnum = z.enum(["admin", "planner", "staff"]);

async function assertAdmin(context: { supabase: any; userId: string }) {
  const { data, error } = await context.supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", context.userId);
  if (error) throw new Error("Kon je rechten niet controleren.");
  if (!(data ?? []).some((r: { role: string }) => r.role === "admin")) {
    throw new Error("Alleen een beheerder kan dit doen.");
  }
}

async function adminClient() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

async function countAdmins(admin: Awaited<ReturnType<typeof adminClient>>) {
  const { data } = await admin.from("user_roles").select("user_id").eq("role", "admin");
  return (data ?? []).length;
}

export const listAdminUsers = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const admin = await adminClient();
    const [{ data: profiles }, { data: roles }] = await Promise.all([
      admin
        .from("profiles")
        .select("id, full_name, email, phone, deactivated_at, created_at")
        .order("full_name"),
      admin.from("user_roles").select("user_id, role"),
    ]);
    const roleOf = (id: string) => {
      const list = (roles ?? []).filter((r) => r.user_id === id).map((r) => r.role);
      return list.includes("admin") ? "admin" : list.includes("planner") ? "planner" : "staff";
    };
    return (profiles ?? []).map((p) => ({
      id: p.id,
      fullName: p.full_name ?? "",
      email: p.email ?? "",
      phone: p.phone ?? "",
      role: roleOf(p.id) as z.infer<typeof roleEnum>,
      active: !p.deactivated_at,
    }));
  });

export const updateUserDetails = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        userId: z.string().uuid(),
        fullName: z.string().min(1),
        email: z.string().email(),
        phone: z.string().optional().default(""),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const admin = await adminClient();
    const { error: authError } = await admin.auth.admin.updateUserById(data.userId, {
      email: data.email,
      user_metadata: { full_name: data.fullName },
    });
    if (authError) throw new Error(authError.message);
    const { error } = await admin
      .from("profiles")
      .update({ full_name: data.fullName, email: data.email, phone: data.phone || null })
      .eq("id", data.userId);
    if (error) throw new Error("Gegevens opslaan is mislukt.");
    return { ok: true };
  });

export const setUserRole = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ userId: z.string().uuid(), role: roleEnum }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const admin = await adminClient();
    if (data.userId === context.userId && data.role !== "admin") {
      throw new Error("Je kunt je eigen beheerdersrol niet afnemen.");
    }
    if (data.role !== "admin" && (await countAdmins(admin)) <= 1) {
      const { data: cur } = await admin
        .from("user_roles")
        .select("role")
        .eq("user_id", data.userId);
      if ((cur ?? []).some((r) => r.role === "admin")) {
        throw new Error("Er moet minstens één beheerder blijven.");
      }
    }
    await admin.from("user_roles").delete().eq("user_id", data.userId);
    const { error } = await admin.from("user_roles").insert({ user_id: data.userId, role: data.role });
    if (error) throw new Error("Rol wijzigen is mislukt.");
    return { ok: true };
  });

export const setUserPassword = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ userId: z.string().uuid(), password: z.string().min(8) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const admin = await adminClient();
    const { error } = await admin.auth.admin.updateUserById(data.userId, {
      password: data.password,
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const setUserActive = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ userId: z.string().uuid(), active: z.boolean() }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    if (data.userId === context.userId && !data.active) {
      throw new Error("Je kunt jezelf niet deactiveren.");
    }
    const admin = await adminClient();
    const { error } = await admin.auth.admin.updateUserById(data.userId, {
      ban_duration: data.active ? "none" : "876000h",
    });
    if (error) throw new Error(error.message);
    await admin
      .from("profiles")
      .update({ deactivated_at: data.active ? null : new Date().toISOString() })
      .eq("id", data.userId);
    return { ok: true };
  });

export const deleteUser = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ userId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    if (data.userId === context.userId) throw new Error("Je kunt jezelf niet verwijderen.");
    const admin = await adminClient();
    const { data: cur } = await admin.from("user_roles").select("role").eq("user_id", data.userId);
    if ((cur ?? []).some((r) => r.role === "admin") && (await countAdmins(admin)) <= 1) {
      throw new Error("Er moet minstens één beheerder blijven.");
    }
    await admin.from("tasks").update({ assignee_id: null }).eq("assignee_id", data.userId);
    const { error } = await admin.auth.admin.deleteUser(data.userId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const saveAppSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        company_name: z.string().min(1),
        logo_url: z.string().nullable().optional(),
        day_start_hour: z.number().int().min(0).max(23),
        day_end_hour: z.number().int().min(1).max(24),
        default_task_duration_minutes: z.number().int().min(15).max(1440),
        notify_on_assign: z.boolean(),
        notify_on_confirm: z.boolean(),
        language: z.string().min(2),
        timezone: z.string().min(1),
        date_format: z.string().min(1),
        sender_name: z.string().min(1),
        sender_email: z.string().email().nullable().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    if (data.day_end_hour <= data.day_start_hour) {
      throw new Error("Het einduur moet na het beginuur liggen.");
    }
    const admin = await adminClient();
    const { error } = await admin
      .from("app_settings")
      .update({ ...data, logo_url: data.logo_url ?? null, sender_email: data.sender_email ?? null })
      .eq("id", true);
    if (error) throw new Error("Instellingen opslaan is mislukt.");
    return { ok: true };
  });

export const saveEmailTemplate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        key: z.string().min(1),
        subject: z.string().min(1),
        body: z.string().min(1),
        enabled: z.boolean(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const admin = await adminClient();
    const { error } = await admin
      .from("email_templates")
      .update({ subject: data.subject, body: data.body, enabled: data.enabled })
      .eq("key", data.key);
    if (error) throw new Error("Sjabloon opslaan is mislukt.");
    return { ok: true };
  });

export const getSenderEmail = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const admin = await adminClient();
    const { data } = await admin.from("app_settings").select("sender_email").eq("id", true).maybeSingle();
    return { senderEmail: (data?.sender_email as string | null) ?? null };
  });
