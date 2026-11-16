import { TaskChip } from "@/components/calendar/TaskChip";
import { groupByDay, isSameDay, monthGrid, tasksOn, weekdayShort } from "@/lib/calendar";
import type { Task } from "@/lib/tasks";

export function MonthView({
  anchor,
  tasks,
  nameById,
  showAssignee,
  canCreate,
  onDayClick,
  onOpenDay,
}: {
  anchor: Date;
  tasks: Task[];
  nameById: Map<string, string>;
  showAssignee: boolean;
  canCreate: boolean;
  onDayClick: (day: Date) => void;
  onOpenDay: (day: Date) => void;
}) {
  const weeks = monthGrid(anchor);
  const byDay = groupByDay(tasks);
  const today = new Date();

  return (
    <div className="overflow-hidden rounded-xl border bg-background">
      <div className="grid grid-cols-7 border-b bg-muted/40">
        {weekdayShort.map((d) => (
          <div key={d} className="px-2 py-2 text-center text-xs font-medium text-muted-foreground uppercase">
            {d}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7">
        {weeks.flat().map((day) => {
          const dayTasks = tasksOn(byDay, day);
          const outside = day.getMonth() !== anchor.getMonth();
          const isToday = isSameDay(day, today);
          return (
            <div
              key={day.toISOString()}
              onClick={() => canCreate && onDayClick(day)}
              className={`min-h-28 border-r border-b p-1 last:border-r-0 ${
                outside ? "bg-muted/30" : "bg-background"
              } ${canCreate ? "cursor-pointer hover:bg-accent/40" : ""}`}
            >
              <div className="mb-1 flex justify-end">
                <span
                  className={`flex size-6 items-center justify-center rounded-full text-xs ${
                    isToday
                      ? "bg-primary font-medium text-primary-foreground"
                      : outside
                        ? "text-muted-foreground"
                        : ""
                  }`}
                >
                  {day.getDate()}
                </span>
              </div>
              <div className="space-y-1">
                {dayTasks.slice(0, 3).map((task) => (
                  <TaskChip
                    key={task.id}
                    task={task}
                    showAssignee={showAssignee}
                    assigneeName={task.assignee_id ? nameById.get(task.assignee_id) : undefined}
                  />
                ))}
                {dayTasks.length > 3 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenDay(day);
                    }}
                    className="px-2 text-xs text-muted-foreground hover:underline"
                  >
                    +{dayTasks.length - 3} meer
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
