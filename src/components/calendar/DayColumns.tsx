import { TaskChip } from "@/components/calendar/TaskChip";
import {
  HOUR_HEIGHT,
  formatHour,
  groupByDay,
  hoursBetween,
  isSameDay,
  slotFromOffset,
  taskGeometry,
  tasksOn,
} from "@/lib/calendar";
import type { Task } from "@/lib/tasks";

export function DayColumns({
  days,
  tasks,
  nameById,
  showAssignee,
  canCreate,
  onSlotClick,
  startHour = 0,
  endHour = 24,
}: {
  days: Date[];
  tasks: Task[];
  nameById: Map<string, string>;
  showAssignee: boolean;
  canCreate: boolean;
  onSlotClick: (moment: Date) => void;
  startHour?: number;
  endHour?: number;
}) {
  const byDay = groupByDay(tasks);
  const today = new Date();
  const hours = hoursBetween(startHour, endHour);

  return (
    <div className="overflow-hidden rounded-xl border bg-background">
      <div
        className="grid border-b bg-muted/40"
        style={{ gridTemplateColumns: `4rem repeat(${days.length}, minmax(0, 1fr))` }}
      >
        <div />
        {days.map((day) => (
          <div key={day.toISOString()} className="px-2 py-2 text-center">
            <p className="text-xs text-muted-foreground uppercase">
              {new Intl.DateTimeFormat("nl-NL", { weekday: "short" }).format(day)}
            </p>
            <p
              className={`mx-auto mt-1 flex size-7 items-center justify-center rounded-full text-sm ${
                isSameDay(day, today) ? "bg-primary font-medium text-primary-foreground" : ""
              }`}
            >
              {day.getDate()}
            </p>
          </div>
        ))}
      </div>

      <div className="max-h-[70vh] overflow-y-auto">
        <div
          className="grid"
          style={{ gridTemplateColumns: `4rem repeat(${days.length}, minmax(0, 1fr))` }}
        >
          <div className="border-r">
            {hours.map((h) => (
              <div
                key={h}
                style={{ height: HOUR_HEIGHT }}
                className="relative border-b text-right"
              >
                <span className="absolute -top-2 right-1 bg-background px-1 text-[11px] text-muted-foreground">
                  {formatHour(h)}
                </span>
              </div>
            ))}
          </div>

          {days.map((day) => (
            <div
              key={day.toISOString()}
              className={`relative border-r last:border-r-0 ${canCreate ? "cursor-pointer" : ""}`}
              onClick={(e) => {
                if (!canCreate) return;
                const rect = e.currentTarget.getBoundingClientRect();
                onSlotClick(slotFromOffset(day, e.clientY - rect.top, startHour));
              }}
            >
              {hours.map((h) => (
                <div key={h} style={{ height: HOUR_HEIGHT }} className="border-b hover:bg-accent/30" />
              ))}
              {tasksOn(byDay, day).map((task) => {
                const geo = taskGeometry(task, day, startHour, endHour);
                return (
                  <TaskChip
                    key={task.id}
                    task={task}
                    variant="block"
                    showAssignee={showAssignee}
                    assigneeName={task.assignee_id ? nameById.get(task.assignee_id) : undefined}
                    style={{ top: geo.top, height: geo.height }}
                  />
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
