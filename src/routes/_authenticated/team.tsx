import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Download, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { createTeamMember } from "@/lib/team.functions";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { canPlan, roleLabel, useAuth, type AppRole } from "@/lib/auth";
import { downloadCsv, fetchProfiles, fetchTasks, statusLabel, toCsv } from "@/lib/tasks";

export const Route = createFileRoute("/_authenticated/team")({
  head: () => ({
    meta: [
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { title: "Team — Werkplanning" },
      { name: "description", content: "Beheer medewerkers, rollen en exporteer je planning." },
      { property: "og:title", content: "Team — Werkplanning" },
      {
        property: "og:description",
        content: "Beheer medewerkers, rollen en exporteer je planning.",
      },
    ],
  }),
  component: TeamPage,
});

function TeamPage() {
  const { role } = useAuth();
  const isAdmin = role === "admin";
  const addMember = useServerFn(createTeamMember);

  const [addOpen, setAddOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    fullName: "",
    email: "",
    phone: "",
    password: "",
    role: "staff" as AppRole,
  });


  const profilesQuery = useQuery({ queryKey: ["profiles"], queryFn: fetchProfiles });
  const rolesQuery = useQuery({
    queryKey: ["user_roles"],
    queryFn: async () => {
      const { data, error } = await supabase.from("user_roles").select("user_id, role");
      if (error) throw error;
      return (data ?? []) as { user_id: string; role: AppRole }[];
    },
  });

  const roleOf = (userId: string): AppRole => {
    const list = (rolesQuery.data ?? []).filter((r) => r.user_id === userId).map((r) => r.role);
    return list.includes("admin") ? "admin" : list.includes("planner") ? "planner" : "staff";
  };

  const changeRole = async (userId: string, newRole: AppRole) => {
    const { error: delError } = await supabase.from("user_roles").delete().eq("user_id", userId);
    if (delError) {
      toast.error("Rol wijzigen lukte niet.");
      return;
    }
    const { error } = await supabase.from("user_roles").insert({ user_id: userId, role: newRole });
    if (error) {
      toast.error("Rol wijzigen lukte niet.");
      return;
    }
    toast.success("Rol bijgewerkt.");
    void rolesQuery.refetch();
  };

  const exportEverything = async () => {
    const [tasks, profiles] = await Promise.all([fetchTasks(), fetchProfiles()]);
    const nameById = new Map(profiles.map((p) => [p.id, p.full_name || p.email || ""]));
    downloadCsv(
      `taken-export-${new Date().toISOString().slice(0, 10)}.csv`,
      toCsv(
        tasks.map((t) => ({
          titel: t.title,
          omschrijving: t.description,
          start: new Date(t.starts_at).toLocaleString("nl-NL"),
          einde: new Date(t.ends_at).toLocaleString("nl-NL"),
          status: statusLabel[t.status],
          medewerker: t.assignee_id ? (nameById.get(t.assignee_id) ?? "") : "",
          adres: t.address ?? "",
          latitude: t.latitude ?? "",
          longitude: t.longitude ?? "",
        })),
      ),
    );
    downloadCsv(
      `medewerkers-export-${new Date().toISOString().slice(0, 10)}.csv`,
      toCsv(
        profiles.map((p) => ({
          naam: p.full_name,
          email: p.email ?? "",
          telefoon: p.phone ?? "",
          rol: roleLabel[roleOf(p.id)],
        })),
      ),
    );
  };

  const submitNewMember = async () => {
    if (!form.fullName.trim() || !form.email.trim() || form.password.length < 8) {
      toast.error("Vul naam, e-mail en een wachtwoord van minstens 8 tekens in.");
      return;
    }
    setSaving(true);
    try {
      await addMember({
        data: {
          fullName: form.fullName.trim(),
          email: form.email.trim(),
          phone: form.phone.trim(),
          password: form.password,
          role: form.role,
        },
      });
      toast.success("Medewerker toegevoegd.");
      setAddOpen(false);
      setForm({ fullName: "", email: "", phone: "", password: "", role: "staff" });
      void profilesQuery.refetch();
      void rolesQuery.refetch();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Toevoegen is mislukt.");
    } finally {
      setSaving(false);
    }
  };

  if (!canPlan(role)) {
    return (
      <AppShell title="Team">
        <p className="text-sm text-muted-foreground">Je hebt geen toegang tot deze pagina.</p>
      </AppShell>
    );
  }

  return (
    <AppShell
      title="Team"
      actions={
        <>
          {isAdmin && (
            <Button onClick={() => setAddOpen(true)}>
              <UserPlus className="mr-2 size-4" /> Medewerker toevoegen
            </Button>
          )}
          <Button variant="outline" onClick={() => void exportEverything()}>
            <Download className="mr-2 size-4" /> Alles exporteren
          </Button>
        </>
      }
    >
      <Card>
        <CardContent className="p-0">
          {profilesQuery.isLoading ? (
            <div className="space-y-2 p-4">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Naam</TableHead>
                  <TableHead>E-mail</TableHead>
                  <TableHead className="w-52">Rol</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(profilesQuery.data ?? []).map((p) => (
                  <TableRow key={p.id}>
                    <TableCell className="font-medium">{p.full_name || "—"}</TableCell>
                    <TableCell className="text-muted-foreground">{p.email}</TableCell>
                    <TableCell>
                      {isAdmin ? (
                        <Select
                          value={roleOf(p.id)}
                          onValueChange={(v) => void changeRole(p.id, v as AppRole)}
                        >
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {(["admin", "planner", "staff"] as AppRole[]).map((r) => (
                              <SelectItem key={r} value={r}>
                                {roleLabel[r]}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      ) : (
                        roleLabel[roleOf(p.id)]
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {!isAdmin && (
        <p className="mt-4 text-sm text-muted-foreground">
          Alleen een beheerder kan rollen wijzigen.
        </p>
      )}

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Medewerker toevoegen</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="member-name">Naam</Label>
              <Input
                id="member-name"
                value={form.fullName}
                onChange={(e) => setForm((f) => ({ ...f, fullName: e.target.value }))}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="member-email">E-mail</Label>
              <Input
                id="member-email"
                type="email"
                value={form.email}
                onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="member-phone">Telefoon (optioneel)</Label>
              <Input
                id="member-phone"
                value={form.phone}
                onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="member-password">Tijdelijk wachtwoord</Label>
              <Input
                id="member-password"
                type="text"
                value={form.password}
                onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
                placeholder="Minstens 8 tekens"
              />
            </div>
            <div className="space-y-2">
              <Label>Rol</Label>
              <Select
                value={form.role}
                onValueChange={(v) => setForm((f) => ({ ...f, role: v as AppRole }))}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(["admin", "planner", "staff"] as AppRole[]).map((r) => (
                    <SelectItem key={r} value={r}>
                      {roleLabel[r]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddOpen(false)} disabled={saving}>
              Annuleren
            </Button>
            <Button onClick={() => void submitNewMember()} disabled={saving}>
              {saving ? "Bezig…" : "Toevoegen"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AppShell>
  );
}
