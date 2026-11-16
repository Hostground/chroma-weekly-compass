import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { CalendarHeader } from "@/components/calendar/CalendarHeader";
import { DayColumns } from "@/components/calendar/DayColumns";
import { MonthView } from "@/components/calendar/MonthView";
import { TaskFormDialog } from "@/components/TaskFormDialog";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { canPlan, useAuth } from "@/lib/auth";
import {
  addDays,
  defaultSlotForDay,
  startOfDay,
  startOfMonth,
  visibleRange,
  weekDays,
  type CalendarView,
} from "@/lib/calendar";
import { fetchProfiles, fetchTasks } from "@/lib/tasks";
import { useSettings } from "@/lib/settings";

export const Route = createFileRoute("/_authenticated/kalender")({
  head: () => ({
    meta: [
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { title: "Kalender — Werkplanning" },
      {
        name: "description",
        content: "Maand-, week- en dagkalender met alle ingeplande taken en bevestigingen.",
      },
      { property: "og:title", content: "Kalender — Werkplanning" },
      {
        property: "og:description",
        content: "Maand-, week- en dagkalender met alle ingeplande taken en bevestigingen.",
      },
    ],
  }),
  component: CalendarPage,
});

function CalendarPage() {
  const { role } = useAuth();
  const planner = canPlan(role);
  const { settings } = useSettings();
  const [view, setView] = useState<CalendarView>("month");
  const [anchor, setAnchor] = useState(() => startOfDay(new Date()));
  const [dialogOpen, setDialogOpen] = useState(false);
  const [defaultStart, setDefaultStart] = useState<Date | undefined>(undefined);

  const range = useMemo(() => visibleRange(view, anchor), [view, anchor]);

  const tasksQuery = useQuery({
    queryKey: ["tasks", "calendar", range.from.toISOString(), range.to.toISOString()],
    queryFn: () => fetchTasks({ from: range.from, to: range.to }),
  });
  const profilesQuery = useQuery({ queryKey: ["profiles"], queryFn: fetchProfiles });

  const nameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of profilesQuery.data ?? []) map.set(p.id, p.full_name || p.email || "Onbekend");
    return map;
  }, [profilesQuery.data]);

  const shift = (delta: number) => {
    if (view === "month") {
      setAnchor(startOfMonth(new Date(anchor.getFullYear(), anchor.getMonth() + delta, 1)));
    } else {
      setAnchor(addDays(anchor, delta * (view === "week" ? 7 : 1)));
    }
  };

  const openNew = (moment?: Date) => {
    if (!planner) return;
    setDefaultStart(moment);
    setDialogOpen(true);
  };

  const tasks = tasksQuery.data ?? [];

  return (
    <AppShell
      title="Kalender"
      actions={
        planner ? (
          <Button onClick={() => openNew()}>
            <Plus className="mr-2 size-4" /> Nieuwe taak
          </Button>
        ) : null
      }
    >
      <CalendarHeader
        view={view}
        anchor={anchor}
        onViewChange={setView}
        onShift={shift}
        onToday={() => setAnchor(startOfDay(new Date()))}
      />

      {tasksQuery.isLoading ? (
        <Skeleton className="h-[60vh] w-full rounded-xl" />
      ) : view === "month" ? (
        <MonthView
          anchor={anchor}
          tasks={tasks}
          nameById={nameById}
          showAssignee={planner}
          canCreate={planner}
          onDayClick={(day) => openNew(defaultSlotForDay(day, settings.day_start_hour + 2))}
          onOpenDay={(day) => {
            setAnchor(startOfDay(day));
            setView("day");
          }}
        />
      ) : (
        <DayColumns
          days={view === "week" ? weekDays(anchor) : [startOfDay(anchor)]}
          tasks={tasks}
          nameById={nameById}
          showAssignee={planner}
          canCreate={planner}
          onSlotClick={(moment) => openNew(moment)}
          startHour={settings.day_start_hour}
          endHour={settings.day_end_hour}
        />
      )}

      {planner && (
        <p className="mt-4 text-xs text-muted-foreground">
          Klik op een dag of tijdvak om een nieuwe taak in te plannen. Een vinkje betekent dat de
          medewerker de taak bevestigd heeft.
        </p>
      )}

      <TaskFormDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        profiles={profilesQuery.data ?? []}
        defaultStart={defaultStart}
        onSaved={() => void tasksQuery.refetch()}
      />
    </AppShell>
  );
}
