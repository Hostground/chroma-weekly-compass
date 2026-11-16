import { Link } from "@tanstack/react-router";
import { CheckCircle2, Clock3 } from "lucide-react";
import { formatTime, statusStyle, type Task } from "@/lib/tasks";

export function TaskChip({
  task,
  assigneeName,
  showAssignee,
  variant = "chip",
  style,
}: {
  task: Task;
  assigneeName?: string | undefined;
  showAssignee: boolean;
  variant?: "chip" | "block";
  style?: React.CSSProperties;
}) {
  const confirmed = Boolean(task.confirmed_at);

  return (
    <Link
      to="/taak/$taskId"
      params={{ taskId: task.id }}
      style={style}
      onClick={(e) => e.stopPropagation()}
      className={`${
        variant === "block" ? "absolute inset-x-1 overflow-hidden" : "block"
      } rounded-md px-2 py-1 text-xs leading-tight transition-opacity hover:opacity-90 ${statusStyle[task.status]}`}
      title={`${formatTime(task.starts_at)} ${task.title}`}
    >
      <span className="flex items-center gap-1">
        {showAssignee ? (
          confirmed ? (
            <CheckCircle2 className="size-3 shrink-0" aria-label="Bevestigd" />
          ) : (
            <Clock3 className="size-3 shrink-0" aria-label="Nog niet bevestigd" />
          )
        ) : null}
        <span className="font-medium">{formatTime(task.starts_at)}</span>
        <span className="truncate">{task.title}</span>
      </span>
      {showAssignee && (
        <span className="block truncate opacity-80">
          {assigneeName ?? "Nog niet toegewezen"}
          {confirmed ? " · bevestigd" : " · niet bevestigd"}
        </span>
      )}
    </Link>
  );
}
