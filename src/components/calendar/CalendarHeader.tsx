import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatRangeTitle, viewLabel, type CalendarView } from "@/lib/calendar";

export function CalendarHeader({
  view,
  anchor,
  onViewChange,
  onShift,
  onToday,
}: {
  view: CalendarView;
  anchor: Date;
  onViewChange: (view: CalendarView) => void;
  onShift: (delta: number) => void;
  onToday: () => void;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2">
      <Button variant="ghost" size="icon" aria-label="Vorige" onClick={() => onShift(-1)}>
        <ChevronLeft className="size-4" />
      </Button>
      <Button variant="ghost" size="icon" aria-label="Volgende" onClick={() => onShift(1)}>
        <ChevronRight className="size-4" />
      </Button>
      <Button variant="ghost" onClick={onToday}>
        Vandaag
      </Button>
      <p className="text-sm font-medium capitalize">{formatRangeTitle(view, anchor)}</p>

      <div className="ml-auto flex items-center gap-1 rounded-full bg-secondary p-1">
        {(["month", "week", "day"] as CalendarView[]).map((v) => (
          <button
            key={v}
            type="button"
            onClick={() => onViewChange(v)}
            className={`rounded-full px-3 py-1 text-sm transition-colors ${
              view === v
                ? "bg-background font-medium shadow-sm"
                : "text-muted-foreground hover:bg-background/60"
            }`}
          >
            {viewLabel[v]}
          </button>
        ))}
      </div>
    </div>
  );
}
