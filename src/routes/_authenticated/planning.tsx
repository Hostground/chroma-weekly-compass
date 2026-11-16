import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, ChevronLeft, ChevronRight, Clock3, Download, MapPin, Plus } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { TaskFormDialog } from "@/components/TaskFormDialog";
import { ReminderButton } from "@/components/ReminderButton";
import { TodoPool } from "@/components/TodoPool";
import { EnablePushButton } from "@/components/EnablePushButton";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { canPlan, useAuth } from "@/lib/auth";
import {
  downloadCsv,
  fetchProfiles,
  fetchTasks,
  formatDayLabel,
  formatTime,
  startOfWeek,
  statusLabel,
  statusStyle,
  toCsv,
  type Task,
} from "@/lib/tasks";

export const Route = createFileRoute("/_authenticated/planning")({
  head: () => ({
    meta: [
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { title: "Planning — Werkplanning" },
      { name: "description", content: "Weekoverzicht van alle ingeplande taken en toewijzingen." },
      { property: "og:title", content: "Planning — Werkplanning" },
      {
        property: "og:description",
        content: "Weekoverzicht van alle ingeplande taken en toewijzingen.",
      },
    ],
  }),
  component: PlanningPage,
});

function PlanningPage() {
  const { role } = useAuth();
  const planner = canPlan(role);
  const [weekStart, setWeekStart] = useState(() => startOfWeek(new Date()));
  const [dialogOpen, setDialogOpen] = useState(false);

  const weekEnd = useMemo(() => {
    const d = new Date(weekStart);
    d.setDate(d.getDate() + 7);
    return d;
  }, [weekStart]);

  const tasksQuery = useQuery({
    queryKey: ["tasks", weekStart.toISOString()],
    queryFn: () => fetchTasks({ from: weekStart, to: weekEnd }),
  });

  const profilesQuery = useQuery({ queryKey: ["profiles"], queryFn: fetchProfiles });
  const nameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of profilesQuery.data ?? []) map.set(p.id, p.full_name || p.email || "Onbekend");
    return map;
  }, [profilesQuery.data]);

  const days = useMemo(() => {
    const grouped = new Map<string, Task[]>();
    const today = new Date();
    for (let i = 0; i < 7; i++) {
      const day = new Date(weekStart);
      day.setDate(day.getDate() + i);
      grouped.set(day.toDateString(), []);
    }
    for (const task of tasksQuery.data ?? []) {
      const key = new Date(task.starts_at).toDateString();
      grouped.get(key)?.push(task);
    }
    return [...grouped.entries()].sort(([firstKey], [secondKey]) => {
      const firstIsToday = new Date(firstKey).toDateString() === today.toDateString();
      const secondIsToday = new Date(secondKey).toDateString() === today.toDateString();
      return Number(secondIsToday) - Number(firstIsToday);
    });
  }, [tasksQuery.data, weekStart]);

  const weekHasToday = useMemo(() => {
    const today = new Date().toDateString();
    return days.some(([key]) => new Date(key).toDateString() === today);
  }, [days]);

  const shiftWeek = (delta: number) => {
    const d = new Date(weekStart);
    d.setDate(d.getDate() + delta * 7);
    setWeekStart(d);
  };

  const exportCsv = () => {
    const rows = (tasksQuery.data ?? []).map((t) => ({
      titel: t.title,
      omschrijving: t.description,
      start: new Date(t.starts_at).toLocaleString("nl-NL"),
      einde: new Date(t.ends_at).toLocaleString("nl-NL"),
      status: statusLabel[t.status],
      medewerker: t.assignee_id ? (nameById.get(t.assignee_id) ?? "") : "",
      adres: t.address ?? "",
      latitude: t.latitude ?? "",
      longitude: t.longitude ?? "",
    }));
    if (rows.length === 0) return;
    downloadCsv(`planning-${weekStart.toISOString().slice(0, 10)}.csv`, toCsv(rows));
  };

  return (
    <AppShell
      title={planner ? "Weekplanning" : "Mijn planning"}
      actions={
        <>
          <EnablePushButton />

          {planner && (
            <Button variant="outline" onClick={exportCsv}>
              <Download className="mr-2 size-4" /> Export
            </Button>
          )}
          {planner && (
            <Button onClick={() => setDialogOpen(true)}>
              <Plus className="mr-2 size-4" /> Nieuwe taak
            </Button>
          )}
        </>
      }
    >
      <div className="mb-4 flex items-center gap-2">
        <Button variant="ghost" size="icon" aria-label="Vorige week" onClick={() => shiftWeek(-1)}>
          <ChevronLeft className="size-4" />
        </Button>
        <Button variant="ghost" size="icon" aria-label="Volgende week" onClick={() => shiftWeek(1)}>
          <ChevronRight className="size-4" />
        </Button>
        <p className="text-sm text-muted-foreground">
          Week van {formatDayLabel(weekStart)}
        </p>
        <Button variant="ghost" className="ml-auto" onClick={() => setWeekStart(startOfWeek(new Date()))}>
          Vandaag
        </Button>
      </div>

      {!weekHasToday && <TodoPool />}




      {tasksQuery.isLoading ? (
        <div className="space-y-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-24 w-full rounded-xl" />
          ))}
        </div>
      ) : (
        <div className="space-y-6">
          {days.map(([key, dayTasks]) => {
            const isToday = new Date(key).toDateString() === new Date().toDateString();
            return (
            <section
              key={key}
              className={isToday ? "rounded-xl border border-primary/30 border-l-[3px] border-l-primary bg-primary/5 px-3 pb-3 pt-3" : ""}
            >
              <h2
                className={`mb-2 flex items-center gap-2 text-sm font-medium capitalize ${
                  isToday ? "font-semibold text-primary" : "text-muted-foreground"
                }`}
              >
                {formatDayLabel(new Date(key))}
                {isToday && <Badge className="bg-primary text-primary-foreground">Vandaag</Badge>}
              </h2>
              {dayTasks.length === 0 ? (
                <p className="rounded-xl border border-dashed bg-background px-4 py-5 text-sm text-muted-foreground">
                  Geen taken ingepland.
                </p>
              ) : (
                <div className="space-y-2">
                  {dayTasks.map((task) => (
                    <Link key={task.id} to="/taak/$taskId" params={{ taskId: task.id }}>
                      <Card className="transition-shadow hover:shadow-google">
                        <CardContent className="flex flex-wrap items-center gap-3 p-4">
                          <div className="w-28 shrink-0 text-sm font-medium">
                            {formatTime(task.starts_at)} – {formatTime(task.ends_at)}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-medium">{task.title}</p>
                            <p className="truncate text-sm text-muted-foreground">
                              {task.assignee_id
                                ? (nameById.get(task.assignee_id) ?? "Medewerker")
                                : "Nog niet toegewezen"}
                              {task.address ? ` · ${task.address}` : ""}
                            </p>
                          </div>
                          {task.latitude != null && (
                            <MapPin className="size-4 shrink-0 text-primary" />
                          )}
                          {planner &&
                            (task.confirmed_at ? (
                              <span className="flex items-center gap-1 text-xs text-muted-foreground">
                                <CheckCircle2 className="size-4 text-primary" /> Bevestigd
                              </span>
                             ) : (
                               <span className="flex items-center gap-2 text-xs text-muted-foreground">
                                 <Clock3 className="size-4" /> Niet bevestigd
                                 {task.assignee_id && (
                                   <span
                                     onClick={(e) => {
                                       e.preventDefault();
                                       e.stopPropagation();
                                     }}
                                   >
                                     <ReminderButton taskId={task.id} size="sm" showLast={false} />
                                   </span>
                                 )}
                               </span>
                             ))}
                          <span
                            className={`rounded-full px-3 py-1 text-xs font-medium ${statusStyle[task.status]}`}
                          >
                            {statusLabel[task.status]}
                          </span>
                        </CardContent>
                      </Card>
                    </Link>
                  ))}
                </div>
              )}
              {isToday && (
                <div className="mt-3">
                  <TodoPool embedded />
                </div>
              )}
            </section>
            );
          })}
        </div>
      )}

      <TaskFormDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        profiles={profilesQuery.data ?? []}
        onSaved={() => void tasksQuery.refetch()}
      />
    </AppShell>
  );
}
