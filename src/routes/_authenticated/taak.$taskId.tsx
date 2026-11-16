import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, CheckCircle2, Clock, Clock3, Navigation, Pencil, Trash2, User } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { AppShell } from "@/components/AppShell";
import { LocationPicker } from "@/components/LocationPicker";
import { TaskPhotos } from "@/components/TaskPhotos";
import { TaskFormDialog } from "@/components/TaskFormDialog";
import { ReminderButton } from "@/components/ReminderButton";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { canPlan, useAuth } from "@/lib/auth";
import {
  fetchProfiles,
  fetchTask,
  formatDayLabel,
  formatTime,
  statusLabel,
  type TaskStatus,
} from "@/lib/tasks";

export const Route = createFileRoute("/_authenticated/taak/$taskId")({
  head: () => ({
    meta: [
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { title: "Taakdetail — Werkplanning" },
      {
        name: "description",
        content: "Bekijk de details van een taak: tijden, medewerker, foto's en locatie.",
      },
      { property: "og:title", content: "Taakdetail — Werkplanning" },
      {
        property: "og:description",
        content: "Bekijk de details van een taak: tijden, medewerker, foto's en locatie.",
      },
    ],
  }),
  component: TaskDetail,
});

function TaskDetail() {
  const { taskId } = Route.useParams();
  const { role, user } = useAuth();
  const planner = canPlan(role);
  const navigate = useNavigate();
  const [editOpen, setEditOpen] = useState(false);

  const taskQuery = useQuery({ queryKey: ["task", taskId], queryFn: () => fetchTask(taskId) });
  const profilesQuery = useQuery({ queryKey: ["profiles"], queryFn: fetchProfiles });
  const task = taskQuery.data;
  const assignee = profilesQuery.data?.find((p) => p.id === task?.assignee_id);

  const setStatus = async (status: TaskStatus) => {
    const { error } = await supabase.from("tasks").update({ status }).eq("id", taskId);
    if (error) {
      toast.error("Status bijwerken lukte niet.");
      return;
    }
    toast.success("Status bijgewerkt.");
    void taskQuery.refetch();
  };

  const confirmTask = async () => {
    const { error } = await supabase
      .from("tasks")
      .update({ confirmed_at: new Date().toISOString(), confirmed_by: user?.id ?? null })
      .eq("id", taskId);
    if (error) {
      toast.error("Bevestigen lukte niet.");
      return;
    }
    toast.success("Taak bevestigd.");
    void taskQuery.refetch();
  };

  const removeTask = async () => {
    const { error } = await supabase.from("tasks").delete().eq("id", taskId);
    if (error) {
      toast.error("Verwijderen lukte niet.");
      return;
    }
    toast.success("Taak verwijderd.");
    void navigate({ to: "/planning" });
  };

  return (
    <AppShell
      title={task?.title ?? "Taak"}
      actions={
        <>
          <Button variant="ghost" onClick={() => void navigate({ to: "/planning" })}>
            <ArrowLeft className="mr-2 size-4" /> Terug
          </Button>
          {planner && task && (
            <>
              <Button variant="outline" onClick={() => setEditOpen(true)}>
                <Pencil className="mr-2 size-4" /> Bewerken
              </Button>
              <Button variant="ghost" onClick={() => void removeTask()}>
                <Trash2 className="mr-2 size-4" /> Verwijderen
              </Button>
            </>
          )}
        </>
      }
    >
      {taskQuery.isLoading ? (
        <Skeleton className="h-64 w-full rounded-xl" />
      ) : !task ? (
        <p className="text-sm text-muted-foreground">Deze taak bestaat niet of is niet van jou.</p>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
          <div className="space-y-6">
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base font-medium">Gegevens</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="text-sm whitespace-pre-wrap">
                  {task.description || "Geen omschrijving."}
                </p>
                <div className="flex flex-wrap gap-4 text-sm text-muted-foreground">
                  <span className="flex items-center gap-2">
                    <Clock className="size-4 text-primary" />
                    <span className="capitalize">{formatDayLabel(new Date(task.starts_at))}</span>,{" "}
                    {formatTime(task.starts_at)} – {formatTime(task.ends_at)}
                  </span>
                  <span className="flex items-center gap-2">
                    <User className="size-4 text-primary" />
                    {assignee?.full_name || assignee?.email || "Nog niet toegewezen"}
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-sm">Status</span>
                  <Select value={task.status} onValueChange={(v) => void setStatus(v as TaskStatus)}>
                    <SelectTrigger className="w-48">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(["planned", "in_progress", "done"] as TaskStatus[]).map((s) => (
                        <SelectItem key={s} value={s}>
                          {statusLabel[s]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="flex flex-wrap items-center gap-3 border-t pt-4">
                  {task.confirmed_at ? (
                    <span className="flex items-center gap-2 text-sm text-muted-foreground">
                      <CheckCircle2 className="size-4 text-primary" />
                      Bevestigd op{" "}
                      {new Intl.DateTimeFormat("nl-NL", {
                        dateStyle: "long",
                        timeStyle: "short",
                      }).format(new Date(task.confirmed_at))}
                      {task.confirmed_by
                        ? ` door ${
                            profilesQuery.data?.find((p) => p.id === task.confirmed_by)?.full_name ||
                            "medewerker"
                          }`
                        : ""}
                    </span>
                  ) : (
                    <span className="flex items-center gap-2 text-sm text-muted-foreground">
                      <Clock3 className="size-4" />
                      Nog niet bevestigd door de medewerker
                    </span>
                  )}
                  {!task.confirmed_at && task.assignee_id === user?.id && (
                    <Button onClick={() => void confirmTask()}>Taak bevestigen</Button>
                  )}
                  {!task.confirmed_at && planner && task.assignee_id && (
                    <ReminderButton taskId={task.id} />
                  )}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base font-medium">Foto's</CardTitle>
              </CardHeader>
              <CardContent>
                <TaskPhotos taskId={task.id} />
              </CardContent>
            </Card>
          </div>

          <Card className="h-fit">
            <CardHeader className="pb-3">
              <CardTitle className="text-base font-medium">Locatie</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <LocationPicker
                readOnly
                value={{
                  address: task.address,
                  latitude: task.latitude,
                  longitude: task.longitude,
                }}
                height={280}
              />
              {task.latitude != null && task.longitude != null && (
                <Button asChild variant="outline" className="w-full">
                  <a
                    href={`https://www.google.com/maps/dir/?api=1&destination=${task.latitude},${task.longitude}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <Navigation className="mr-2 size-4" /> Route starten
                  </a>
                </Button>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      <TaskFormDialog
        open={editOpen}
        onOpenChange={setEditOpen}
        task={task ?? null}
        profiles={profilesQuery.data ?? []}
        onSaved={() => void taskQuery.refetch()}
      />
    </AppShell>
  );
}
