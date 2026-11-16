import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { KeyRound, Pencil, Power, Trash2, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { roleLabel, useAuth, type AppRole } from "@/lib/auth";
import { createTeamMember } from "@/lib/team.functions";
import { getSenderEmail } from "@/lib/admin.functions";
import {
  deleteUser,
  listAdminUsers,
  saveAppSettings,
  saveEmailTemplate,
  setUserActive,
  setUserPassword,
  setUserRole,
  updateUserDetails,
} from "@/lib/admin.functions";
import { defaultSettings, fetchEmailTemplates, fetchSettings, type AppSettings } from "@/lib/settings";

export const Route = createFileRoute("/_authenticated/instellingen")({
  head: () => ({
    meta: [
      { title: "Instellingen — Werkplanning" },
      {
        name: "description",
        content: "Beheer gebruikers, rollen, e-mailsjablonen en systeeminstellingen.",
      },
      { property: "og:title", content: "Instellingen — Werkplanning" },
      {
        property: "og:description",
        content: "Beheer gebruikers, rollen, e-mailsjablonen en systeeminstellingen.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SettingsPage,
});

const roles: AppRole[] = ["admin", "planner", "staff"];

const roleDescription: Record<AppRole, string> = {
  admin: "Ziet en doet alles: taken plannen, team beheren en alle instellingen aanpassen.",
  planner: "Plant taken in, ziet alle medewerkers en hun planning. Geen toegang tot instellingen.",
  staff: "Ziet enkel de eigen taken, kan ze bevestigen, afwerken en foto's toevoegen.",
};

function SettingsPage() {
  const { role, user } = useAuth();
  const isAdmin = role === "admin";

  if (!isAdmin) {
    return (
      <AppShell title="Instellingen">
        <p className="text-sm text-muted-foreground">
          Alleen een beheerder heeft toegang tot deze pagina.
        </p>
      </AppShell>
    );
  }

  return (
    <AppShell title="Instellingen">
      <Tabs defaultValue="users">
        <TabsList className="mb-6 flex w-full flex-wrap justify-start">
          <TabsTrigger value="users">Gebruikers</TabsTrigger>
          <TabsTrigger value="roles">Rollen</TabsTrigger>
          <TabsTrigger value="email">E-mail</TabsTrigger>
          <TabsTrigger value="general">Algemeen</TabsTrigger>
        </TabsList>

        <TabsContent value="users">
          <UsersTab currentUserId={user?.id ?? ""} />
        </TabsContent>
        <TabsContent value="roles">
          <RolesTab />
        </TabsContent>
        <TabsContent value="email">
          <EmailTab />
        </TabsContent>
        <TabsContent value="general">
          <GeneralTab />
        </TabsContent>
      </Tabs>
    </AppShell>
  );
}

type AdminUser = {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  role: AppRole;
  active: boolean;
};

function UsersTab({ currentUserId }: { currentUserId: string }) {
  const listUsers = useServerFn(listAdminUsers);
  const updateDetails = useServerFn(updateUserDetails);
  const changeRole = useServerFn(setUserRole);
  const changePassword = useServerFn(setUserPassword);
  const toggleActive = useServerFn(setUserActive);
  const removeUser = useServerFn(deleteUser);
  const addMember = useServerFn(createTeamMember);

  const usersQuery = useQuery({ queryKey: ["admin_users"], queryFn: () => listUsers() });
  const users = (usersQuery.data ?? []) as AdminUser[];

  const [editing, setEditing] = useState<AdminUser | null>(null);
  const [editForm, setEditForm] = useState({ fullName: "", email: "", phone: "" });
  const [pwUser, setPwUser] = useState<AdminUser | null>(null);
  const [password, setPassword] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [addForm, setAddForm] = useState({
    fullName: "",
    email: "",
    phone: "",
    password: "",
    role: "staff" as AppRole,
  });
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<unknown>, success: string) => {
    setBusy(true);
    try {
      await fn();
      toast.success(success);
      await usersQuery.refetch();
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Er ging iets mis.");
      return false;
    } finally {
      setBusy(false);
    }
  };

  const sendReset = async (email: string) => {
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    if (error) toast.error("Versturen is mislukt.");
    else toast.success("Reset-e-mail verstuurd.");
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-3">
        <div>
          <CardTitle>Gebruikers</CardTitle>
          <CardDescription>Beheer wie toegang heeft en met welke rol.</CardDescription>
        </div>
        <Button onClick={() => setAddOpen(true)}>
          <UserPlus className="mr-2 size-4" /> Gebruiker toevoegen
        </Button>
      </CardHeader>
      <CardContent className="p-0">
        {usersQuery.isLoading ? (
          <div className="space-y-2 p-4">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Naam</TableHead>
                  <TableHead>E-mail</TableHead>
                  <TableHead>Telefoon</TableHead>
                  <TableHead className="w-44">Rol</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="w-44 text-right">Acties</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {users.map((u) => (
                  <TableRow key={u.id}>
                    <TableCell className="font-medium">{u.fullName || "—"}</TableCell>
                    <TableCell className="text-muted-foreground">{u.email}</TableCell>
                    <TableCell className="text-muted-foreground">{u.phone || "—"}</TableCell>
                    <TableCell>
                      <Select
                        value={u.role}
                        onValueChange={(v) =>
                          void run(
                            () => changeRole({ data: { userId: u.id, role: v as AppRole } }),
                            "Rol bijgewerkt.",
                          )
                        }
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {roles.map((r) => (
                            <SelectItem key={r} value={r}>
                              {roleLabel[r]}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </TableCell>
                    <TableCell>
                      <Badge variant={u.active ? "secondary" : "outline"}>
                        {u.active ? "Actief" : "Gedeactiveerd"}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right whitespace-nowrap">
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Bewerken"
                        onClick={() => {
                          setEditing(u);
                          setEditForm({ fullName: u.fullName, email: u.email, phone: u.phone });
                        }}
                      >
                        <Pencil className="size-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Wachtwoord"
                        onClick={() => {
                          setPwUser(u);
                          setPassword("");
                        }}
                      >
                        <KeyRound className="size-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={u.active ? "Deactiveren" : "Activeren"}
                        disabled={busy || u.id === currentUserId}
                        onClick={() =>
                          void run(
                            () => toggleActive({ data: { userId: u.id, active: !u.active } }),
                            u.active ? "Gebruiker gedeactiveerd." : "Gebruiker geactiveerd.",
                          )
                        }
                      >
                        <Power className="size-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Verwijderen"
                        disabled={busy || u.id === currentUserId}
                        onClick={() => {
                          if (!window.confirm(`${u.fullName || u.email} definitief verwijderen?`))
                            return;
                          void run(
                            () => removeUser({ data: { userId: u.id } }),
                            "Gebruiker verwijderd.",
                          );
                        }}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>

      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Gegevens bewerken</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="edit-name">Naam</Label>
              <Input
                id="edit-name"
                value={editForm.fullName}
                onChange={(e) => setEditForm((f) => ({ ...f, fullName: e.target.value }))}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-email">E-mail</Label>
              <Input
                id="edit-email"
                type="email"
                value={editForm.email}
                onChange={(e) => setEditForm((f) => ({ ...f, email: e.target.value }))}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-phone">Telefoon</Label>
              <Input
                id="edit-phone"
                value={editForm.phone}
                onChange={(e) => setEditForm((f) => ({ ...f, phone: e.target.value }))}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)} disabled={busy}>
              Annuleren
            </Button>
            <Button
              disabled={busy}
              onClick={() =>
                void (async () => {
                  if (!editing) return;
                  const ok = await run(
                    () =>
                      updateDetails({
                        data: {
                          userId: editing.id,
                          fullName: editForm.fullName.trim(),
                          email: editForm.email.trim(),
                          phone: editForm.phone.trim(),
                        },
                      }),
                    "Gegevens opgeslagen.",
                  );
                  if (ok) setEditing(null);
                })()
              }
            >
              Opslaan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!pwUser} onOpenChange={(o) => !o && setPwUser(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Wachtwoord van {pwUser?.fullName || pwUser?.email}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <Button
              variant="outline"
              className="w-full"
              onClick={() => {
                if (pwUser?.email) void sendReset(pwUser.email);
                setPwUser(null);
              }}
            >
              Reset-e-mail sturen
            </Button>
            <div className="space-y-2">
              <Label htmlFor="new-pw">Of stel direct een tijdelijk wachtwoord in</Label>
              <Input
                id="new-pw"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minstens 8 tekens"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPwUser(null)} disabled={busy}>
              Annuleren
            </Button>
            <Button
              disabled={busy || password.length < 8}
              onClick={() =>
                void (async () => {
                  if (!pwUser) return;
                  const ok = await run(
                    () => changePassword({ data: { userId: pwUser.id, password } }),
                    "Wachtwoord ingesteld.",
                  );
                  if (ok) setPwUser(null);
                })()
              }
            >
              Wachtwoord instellen
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Gebruiker toevoegen</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="add-name">Naam</Label>
              <Input
                id="add-name"
                value={addForm.fullName}
                onChange={(e) => setAddForm((f) => ({ ...f, fullName: e.target.value }))}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="add-email">E-mail</Label>
              <Input
                id="add-email"
                type="email"
                value={addForm.email}
                onChange={(e) => setAddForm((f) => ({ ...f, email: e.target.value }))}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="add-phone">Telefoon (optioneel)</Label>
              <Input
                id="add-phone"
                value={addForm.phone}
                onChange={(e) => setAddForm((f) => ({ ...f, phone: e.target.value }))}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="add-pw">Tijdelijk wachtwoord</Label>
              <Input
                id="add-pw"
                value={addForm.password}
                onChange={(e) => setAddForm((f) => ({ ...f, password: e.target.value }))}
                placeholder="Minstens 8 tekens"
              />
            </div>
            <div className="space-y-2">
              <Label>Rol</Label>
              <Select
                value={addForm.role}
                onValueChange={(v) => setAddForm((f) => ({ ...f, role: v as AppRole }))}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {roles.map((r) => (
                    <SelectItem key={r} value={r}>
                      {roleLabel[r]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddOpen(false)} disabled={busy}>
              Annuleren
            </Button>
            <Button
              disabled={busy}
              onClick={() =>
                void (async () => {
                  if (
                    !addForm.fullName.trim() ||
                    !addForm.email.trim() ||
                    addForm.password.length < 8
                  ) {
                    toast.error("Vul naam, e-mail en een wachtwoord van minstens 8 tekens in.");
                    return;
                  }
                  const ok = await run(
                    () =>
                      addMember({
                        data: {
                          fullName: addForm.fullName.trim(),
                          email: addForm.email.trim(),
                          phone: addForm.phone.trim(),
                          password: addForm.password,
                          role: addForm.role,
                        },
                      }),
                    "Gebruiker toegevoegd.",
                  );
                  if (ok) {
                    setAddOpen(false);
                    setAddForm({
                      fullName: "",
                      email: "",
                      phone: "",
                      password: "",
                      role: "staff",
                    });
                  }
                })()
              }
            >
              Toevoegen
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

function RolesTab() {
  const listUsers = useServerFn(listAdminUsers);
  const usersQuery = useQuery({ queryKey: ["admin_users"], queryFn: () => listUsers() });
  const users = (usersQuery.data ?? []) as AdminUser[];

  return (
    <div className="grid gap-4 md:grid-cols-3">
      {roles.map((r) => (
        <Card key={r}>
          <CardHeader>
            <CardTitle className="flex items-center justify-between">
              {roleLabel[r]}
              <Badge variant="secondary">{users.filter((u) => u.role === r).length}</Badge>
            </CardTitle>
            <CardDescription>{roleDescription[r]}</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="space-y-1 text-sm text-muted-foreground">
              {users
                .filter((u) => u.role === r)
                .map((u) => (
                  <li key={u.id}>{u.fullName || u.email}</li>
                ))}
              {users.filter((u) => u.role === r).length === 0 && <li>Nog niemand.</li>}
            </ul>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

function EmailTab() {
  const templatesQuery = useQuery({ queryKey: ["email_templates"], queryFn: fetchEmailTemplates });
  const settingsQuery = useQuery({ queryKey: ["app_settings"], queryFn: fetchSettings });
  const saveTemplate = useServerFn(saveEmailTemplate);
  const saveSettings = useServerFn(saveAppSettings);
  const fetchSender = useServerFn(getSenderEmail);
  const senderQuery = useQuery({ queryKey: ["sender_email"], queryFn: () => fetchSender() });

  const [drafts, setDrafts] = useState<Record<string, { subject: string; body: string; enabled: boolean }>>({});
  const [sender, setSender] = useState({ name: "", email: "" });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (settingsQuery.data) {
      setSender({
        name: settingsQuery.data.sender_name,
        email: senderQuery.data?.senderEmail ?? "",
      });
    }
  }, [settingsQuery.data, senderQuery.data]);

  useEffect(() => {
    if (templatesQuery.data) {
      setDrafts(
        Object.fromEntries(
          templatesQuery.data.map((t) => [
            t.key,
            { subject: t.subject, body: t.body, enabled: t.enabled },
          ]),
        ),
      );
    }
  }, [templatesQuery.data]);

  const templates = templatesQuery.data ?? [];

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Afzender</CardTitle>
          <CardDescription>
            Naam en adres waarmee e-mails vertrekken. Een eigen SMTP-server (host, poort,
            gebruiker, wachtwoord) kan hier niet ingesteld worden: de verzending loopt via de
            ingebouwde e-maildienst. Zodra je eigen domein als afzender is ingesteld, vertrekken de
            e-mails van dat adres.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="sender-name">Afzendernaam</Label>
            <Input
              id="sender-name"
              value={sender.name}
              onChange={(e) => setSender((s) => ({ ...s, name: e.target.value }))}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="sender-email">Afzenderadres</Label>
            <Input
              id="sender-email"
              type="email"
              value={sender.email}
              onChange={(e) => setSender((s) => ({ ...s, email: e.target.value }))}
              placeholder="planning@jouwdomein.be"
            />
          </div>
          <div>
            <Button
              disabled={busy || !settingsQuery.data}
              onClick={() =>
                void (async () => {
                  if (!settingsQuery.data) return;
                  setBusy(true);
                  try {
                    await saveSettings({
                      data: {
                        ...settingsQuery.data,
                        sender_name: sender.name.trim() || "Werkplanning",
                        sender_email: sender.email.trim() || null,
                      },
                    });
                    toast.success("Afzender opgeslagen.");
                    await settingsQuery.refetch();
                  } catch (e) {
                    toast.error(e instanceof Error ? e.message : "Opslaan mislukt.");
                  } finally {
                    setBusy(false);
                  }
                })()
              }
            >
              Afzender opslaan
            </Button>
          </div>
        </CardContent>
      </Card>

      {(["auth", "task"] as const).map((category) => (
        <Card key={category}>
          <CardHeader>
            <CardTitle>{category === "auth" ? "Inlog-e-mails" : "Taak-e-mails"}</CardTitle>
            <CardDescription>
              Gebruik {"{{naam}}"}, {"{{bedrijf}}"}, {"{{taak}}"}, {"{{datum}}"}, {"{{tijd}}"},{" "}
              {"{{adres}}"} en {"{{link}}"} als invulvelden.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            {templates
              .filter((t) => t.category === category)
              .map((t) => {
                const draft = drafts[t.key] ?? {
                  subject: t.subject,
                  body: t.body,
                  enabled: t.enabled,
                };
                return (
                  <div key={t.key} className="space-y-3 rounded-lg border p-4">
                    <div className="flex items-center justify-between gap-3">
                      <p className="font-medium">{t.display_name}</p>
                      <div className="flex items-center gap-2">
                        <Label htmlFor={`on-${t.key}`} className="text-sm text-muted-foreground">
                          Actief
                        </Label>
                        <Switch
                          id={`on-${t.key}`}
                          checked={draft.enabled}
                          onCheckedChange={(v) =>
                            setDrafts((d) => ({ ...d, [t.key]: { ...draft, enabled: v } }))
                          }
                        />
                      </div>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor={`subject-${t.key}`}>Onderwerp</Label>
                      <Input
                        id={`subject-${t.key}`}
                        value={draft.subject}
                        onChange={(e) =>
                          setDrafts((d) => ({ ...d, [t.key]: { ...draft, subject: e.target.value } }))
                        }
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor={`body-${t.key}`}>Tekst</Label>
                      <Textarea
                        id={`body-${t.key}`}
                        rows={6}
                        value={draft.body}
                        onChange={(e) =>
                          setDrafts((d) => ({ ...d, [t.key]: { ...draft, body: e.target.value } }))
                        }
                      />
                    </div>
                    <div className="rounded-md bg-muted/50 p-3 text-sm">
                      <p className="font-medium">Voorbeeld</p>
                      <p className="mt-1 text-muted-foreground">{preview(draft.subject)}</p>
                      <p className="mt-2 whitespace-pre-wrap text-muted-foreground">
                        {preview(draft.body)}
                      </p>
                    </div>
                    <Button
                      variant="outline"
                      disabled={busy}
                      onClick={() =>
                        void (async () => {
                          setBusy(true);
                          try {
                            await saveTemplate({ data: { key: t.key, ...draft } });
                            toast.success("Sjabloon opgeslagen.");
                            await templatesQuery.refetch();
                          } catch (e) {
                            toast.error(e instanceof Error ? e.message : "Opslaan mislukt.");
                          } finally {
                            setBusy(false);
                          }
                        })()
                      }
                    >
                      Opslaan
                    </Button>
                  </div>
                );
              })}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

function preview(text: string) {
  return text
    .replaceAll("{{naam}}", "Jan Peeters")
    .replaceAll("{{bedrijf}}", "Werkplanning")
    .replaceAll("{{taak}}", "Dakgoot herstellen")
    .replaceAll("{{datum}}", "maandag 21 september")
    .replaceAll("{{tijd}}", "09:00")
    .replaceAll("{{adres}}", "Kerkstraat 12, Gent")
    .replaceAll("{{link}}", "https://voorbeeld.be/link");
}

function GeneralTab() {
  const settingsQuery = useQuery({ queryKey: ["app_settings"], queryFn: fetchSettings });
  const saveSettings = useServerFn(saveAppSettings);
  const [form, setForm] = useState<AppSettings>(defaultSettings);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (settingsQuery.data) setForm(settingsQuery.data);
  }, [settingsQuery.data]);

  const set = <K extends keyof AppSettings>(key: K, value: AppSettings[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Bedrijf</CardTitle>
          <CardDescription>Naam en logo die in de app en in e-mails verschijnen.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="company">Bedrijfsnaam</Label>
            <Input
              id="company"
              value={form.company_name}
              onChange={(e) => set("company_name", e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="logo">Logo (webadres van de afbeelding)</Label>
            <Input
              id="logo"
              value={form.logo_url ?? ""}
              onChange={(e) => set("logo_url", e.target.value || null)}
              placeholder="https://…/logo.png"
            />
          </div>
          {form.logo_url && (
            <img
              src={form.logo_url}
              alt="Logo van het bedrijf"
              className="h-12 w-auto object-contain"
            />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Werktijden</CardTitle>
          <CardDescription>Bepaalt het uurbereik in de kalender en de standaardduur.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-3">
          <div className="space-y-2">
            <Label htmlFor="start-hour">Begin van de dag</Label>
            <Input
              id="start-hour"
              type="number"
              min={0}
              max={23}
              value={form.day_start_hour}
              onChange={(e) => set("day_start_hour", Number(e.target.value))}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="end-hour">Einde van de dag</Label>
            <Input
              id="end-hour"
              type="number"
              min={1}
              max={24}
              value={form.day_end_hour}
              onChange={(e) => set("day_end_hour", Number(e.target.value))}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="duration">Standaardduur taak (minuten)</Label>
            <Input
              id="duration"
              type="number"
              min={15}
              step={15}
              value={form.default_task_duration_minutes}
              onChange={(e) => set("default_task_duration_minutes", Number(e.target.value))}
            />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Meldingen</CardTitle>
          <CardDescription>E-mail sturen bij belangrijke momenten.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between">
            <Label htmlFor="notify-assign">E-mail bij toewijzing van een taak</Label>
            <Switch
              id="notify-assign"
              checked={form.notify_on_assign}
              onCheckedChange={(v) => set("notify_on_assign", v)}
            />
          </div>
          <div className="flex items-center justify-between">
            <Label htmlFor="notify-confirm">E-mail bij bevestiging door de medewerker</Label>
            <Switch
              id="notify-confirm"
              checked={form.notify_on_confirm}
              onCheckedChange={(v) => set("notify_on_confirm", v)}
            />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Regio</CardTitle>
          <CardDescription>Taal, tijdzone en datumnotatie voor de hele app.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-3">
          <div className="space-y-2">
            <Label>Taal</Label>
            <Select value={form.language} onValueChange={(v) => set("language", v)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="nl">Nederlands</SelectItem>
                <SelectItem value="fr">Frans</SelectItem>
                <SelectItem value="en">Engels</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>Tijdzone</Label>
            <Select value={form.timezone} onValueChange={(v) => set("timezone", v)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="Europe/Brussels">Brussel</SelectItem>
                <SelectItem value="Europe/Amsterdam">Amsterdam</SelectItem>
                <SelectItem value="Europe/Paris">Parijs</SelectItem>
                <SelectItem value="UTC">UTC</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>Datumnotatie</Label>
            <Select value={form.date_format} onValueChange={(v) => set("date_format", v)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="dd-MM-yyyy">31-12-2026</SelectItem>
                <SelectItem value="dd/MM/yyyy">31/12/2026</SelectItem>
                <SelectItem value="yyyy-MM-dd">2026-12-31</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      <Button
        disabled={busy}
        onClick={() =>
          void (async () => {
            setBusy(true);
            try {
              await saveSettings({ data: form });
              toast.success("Instellingen opgeslagen.");
              await settingsQuery.refetch();
            } catch (e) {
              toast.error(e instanceof Error ? e.message : "Opslaan mislukt.");
            } finally {
              setBusy(false);
            }
          })()
        }
      >
        Instellingen opslaan
      </Button>
    </div>
  );
}
